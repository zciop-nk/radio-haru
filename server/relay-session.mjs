// Radio Haru — Conversation Relay session handler (transport-agnostic).
//
// Twilio Conversation Relay sends JSON messages over the WebSocket:
//   { type: 'setup', sessionId, from, to, customParameters }
//   { type: 'prompt', voicePrompt, last }
//   { type: 'dtmf', digit }
//   { type: 'interrupt' }
//   { type: 'error', description }
//
// Haru answers with JSON:
//   { type: 'text', token, last }        (token streaming; last: true ends the turn)
//   { type: 'play', source, interruptible, preemptible }   (song clip)
//   { type: 'end' }                      (graceful hang-up after Stage 4)
//
// Local simulator HUD (`?hud=1` only — never sent to Twilio): alongside the
// protocol messages we push `{ type: 'hud', event, snapshot }` frames so the
// web simulator can show memory, promises, language detection and the 1→2→3→4
// recovery ladder updating live as the call happens.
import {
  classifyUtterance,
  extractKeyword,
  isFailedTurn,
  tokenizeText,
} from './recovery.mjs'

export function createRelaySession({
  send,
  dj,
  config,
  sessionInfo = {},
  makeSilence,
  logger = console,
}) {
  let callerId = sessionInfo.callerId || 'demo-caller'
  const explicitSessionLang = sessionInfo.lang === 'en' || sessionInfo.lang === 'ko' ? sessionInfo.lang : null
  let lang = explicitSessionLang || 'ko'
  let langSource = explicitSessionLang ? 'explicit' : 'default'
  let lastDetection = null
  let convId = sessionInfo.sessionId || `conv_${Date.now()}_${Math.floor(Math.random() * 1e4)}`
  let callNumber = 1
  let lastHaruText = ''
  let expectingConfirm = false
  let pendingKeyword = ''
  let currentAbort = null
  let closed = false
  let queue = Promise.resolve()
  let stage = 0
  let mic = 'idle' // idle | thinking | speaking | listening | ended
  const hudEnabled = Boolean(sessionInfo.hud)
  const delays = config?.silenceDelays || [3000, 3500, 3500, 3500]
  let deadlineAt = null
  let armedDelayMs = null
  const recoveryLog = []

  function sendJson(obj) {
    try {
      send(obj)
    } catch (err) {
      logger.error?.('send_error', err?.message)
    }
  }

  function nowMs() {
    return Date.now()
  }

  function beginCountdown(atStage) {
    deadlineAt = nowMs() + delays[atStage]
    armedDelayMs = delays[atStage]
  }

  function clearCountdown() {
    deadlineAt = null
    armedDelayMs = null
  }

  function countdownInfo() {
    if (deadlineAt == null || stage >= 4 || mic === 'ended') return null
    return {
      nextStage: stage + 1,
      totalMs: armedDelayMs,
      remainingMs: Math.max(0, deadlineAt - nowMs()),
    }
  }

  function emitHud(event = 'snapshot') {
    if (!hudEnabled) return
    let data
    try {
      data = dj.getHudData(callerId)
    } catch (err) {
      logger.error?.('hud_data_error', err?.message)
      return
    }
    const lastEvent = recoveryLog.length ? recoveryLog[recoveryLog.length - 1] : null
    sendJson({
      type: 'hud',
      event,
      snapshot: {
        caller: callerId,
        callNumber,
        lang,
        langSource,
        detection: lastDetection,
        mic,
        stage,
        recovery: {
          stage,
          reason: lastEvent ? lastEvent.reason : null,
          keyword: pendingKeyword || '',
          countdown: countdownInfo(),
        },
        recoveryLog: recoveryLog.slice(-6),
        memory: data.memory,
        promises: data.promises,
        openPromise: data.openPromise,
        call: data.call,
        at: nowMs(),
      },
    })
  }

  function sendText(text) {
    if (!text) return
    for (const token of tokenizeText(text)) {
      sendJson({ type: 'text', token, last: false })
    }
    sendJson({ type: 'text', token: '', last: true })
    lastHaruText = text
  }

  function logRecovery(nextStage, reason, keyword = '') {
    recoveryLog.push({ stage: nextStage, reason: reason || 'silence', keyword: keyword || '', at: nowMs() })
    while (recoveryLog.length > 12) recoveryLog.shift()
  }

  function handleStage(nextStage, reason = 'silence') {
    if (closed) return
    stage = nextStage
    logRecovery(nextStage, reason, pendingKeyword)
    if (nextStage >= 4) {
      sendText(dj.recovery({ stage: 4, lang, keyword: pendingKeyword }))
      mic = 'listening'
      clearCountdown()
      emitHud('recovery')
      sendJson({ type: 'end' })
      mic = 'ended'
      emitHud('call_ended')
      closeSession({ fromStage4: true })
      return
    }
    const keyword = nextStage === 2 ? pendingKeyword : ''
    if (nextStage === 2 && !keyword) {
      // Nothing captured — never invent a paraphrase (persona §4).
      sendText(dj.recovery({ stage: 2, lang, keyword: '' }))
      expectingConfirm = false
    } else {
      sendText(dj.recovery({ stage: nextStage, lang, keyword }))
      expectingConfirm = nextStage === 2 && Boolean(keyword)
    }
    mic = 'listening'
    // The silence timer has already re-armed itself for delays[nextStage].
    beginCountdown(nextStage)
    emitHud('recovery')
  }

  const silence = makeSilence({
    onStage: (_id, s, reason) => handleStage(s, reason),
    delays: config?.silenceDelays,
  })

  async function handlePrompt(text) {
    const raw = String(text || '').trim()
    if (!raw) return
    const cls = classifyUtterance(raw, { expectingConfirm, lastHaruText })

    if (cls === 'confirm') {
      silence.reset(convId)
      expectingConfirm = false
      pendingKeyword = ''
      stage = 0
      mic = 'thinking'
      clearCountdown()
      sendText(dj.confirmAck(lang))
      mic = 'listening'
      silence.start(convId)
      beginCountdown(0)
      emitHud('turn_ended')
      return
    }

    if (isFailedTurn(cls)) {
      if (!pendingKeyword) pendingKeyword = extractKeyword(raw)
      mic = 'thinking'
      clearCountdown()
      emitHud('turn_started')
      // Advance from wherever the recovery clock currently sits:
      // 1st failed turn -> Stage 1, 2nd -> Stage 2, 3rd -> Stage 3, 4th -> warm close.
      silence.failedTurn(convId)
      return
    }

    // A real answer — reset recovery state.
    silence.reset(convId)
    expectingConfirm = false
    pendingKeyword = ''
    stage = 0
    mic = 'thinking'
    clearCountdown()
    emitHud('turn_started')

    const controller = new AbortController()
    currentAbort = controller

    let fullText = ''
    const plays = []
    let spoke = false
    try {
      for await (const ev of dj.stream({ callerId, text: raw, lang, signal: controller.signal })) {
        if (ev.type === 'text') {
          if (!spoke) {
            spoke = true
            mic = 'speaking'
            emitHud('haru_speaking')
          }
          fullText += ev.token
          sendJson({ type: 'text', token: ev.token, last: false })
        } else if (ev.type === 'play') {
          plays.push(ev)
        } else if (ev.type === 'language') {
          lastDetection = ev.detection
          if (ev.changed) {
            lang = ev.lang
            langSource = 'auto'
            emitHud('language')
          }
        }
      }
    } catch (err) {
      logger.error?.('dj_stream_error', err?.message)
    }
    if (controller.signal.aborted) return
    currentAbort = null

    sendJson({ type: 'text', token: '', last: true })
    if (fullText) lastHaruText = fullText
    for (const p of plays) {
      sendJson({ type: 'play', source: p.source, title: p.title, interruptible: true, preemptible: true })
    }
    mic = 'listening'
    silence.start(convId)
    beginCountdown(0)
    emitHud('turn_ended')
  }

  async function handleMessage(msg) {
    if (closed || !msg || typeof msg !== 'object') return
    const type = msg.type

    if (type === 'setup') {
      callerId =
        msg.from ||
        msg.customParameters?.caller ||
        msg.caller ||
        sessionInfo.callerId ||
        'demo-caller'
      const paramLang = msg.customParameters?.lang === 'en' || msg.customParameters?.lang === 'ko' ? msg.customParameters.lang : null
      const explicit = paramLang || explicitSessionLang
      if (explicit) {
        lang = explicit
        langSource = 'explicit'
      }
      convId = msg.sessionId || convId
      mic = 'thinking'
      const out = dj.openCall({ callerId, lang: explicit || lang })
      lang = out.lang || lang
      callNumber = out.callNumber || 1
      if (explicit && out.lang === explicit) langSource = 'explicit'
      else if (out.profileLang && out.profileLang === out.lang) langSource = 'profile'
      else if (!explicit) langSource = 'default'
      sendText(out.text)
      mic = 'listening'
      silence.start(convId)
      beginCountdown(0)
      emitHud('call_started')
      return
    }

    if (type === 'prompt') {
      if (msg.last === false) return // partial transcript; wait for the final one
      await handlePrompt(msg.voicePrompt ?? msg.text ?? '')
      return
    }

    if (type === 'dtmf') {
      silence.reset(convId)
      expectingConfirm = false
      pendingKeyword = ''
      stage = 0
      mic = 'thinking'
      clearCountdown()
      const { text } = dj.dtmf({ callerId, digit: msg.digit ?? msg.Digits ?? '', lang })
      if (text) sendText(text)
      mic = 'listening'
      silence.start(convId)
      beginCountdown(0)
      emitHud('turn_ended')
      return
    }

    if (type === 'interrupt') {
      currentAbort?.abort()
      currentAbort = null
      silence.reset(convId)
      expectingConfirm = false
      pendingKeyword = ''
      stage = 0
      mic = 'listening'
      // Haru has stopped; if the caller stays quiet for 3.0 s, Stage 1 starts.
      silence.start(convId)
      beginCountdown(0)
      emitHud('interrupted')
      return
    }

    if (type === 'error') {
      logger.error?.('conversation_relay_error', msg.description || msg.error)
      currentAbort?.abort()
      silence.reset(convId)
      stage = 3
      mic = 'thinking'
      clearCountdown()
      logRecovery(3, 'error', pendingKeyword)
      sendText(dj.recovery({ stage: 3, lang, keyword: pendingKeyword }))
      mic = 'listening'
      silence.start(convId, 3) // next timer: 3.5 s -> Stage 4 warm close
      beginCountdown(3)
      emitHud('recovery')
      return
    }
  }

  function enqueue(msg) {
    queue = queue.then(() => handleMessage(msg)).catch((err) => logger.error?.('relay_session_error', err?.message))
    return queue
  }

  function closeSession() {
    if (closed) return
    closed = true
    try {
      silence.reset(convId)
    } catch {
      /* ignore */
    }
    clearCountdown()
    currentAbort?.abort()
    mic = 'ended'
    try {
      dj.endCall(callerId)
    } catch (err) {
      logger.error?.('end_call_error', err?.message)
    }
  }

  return {
    enqueue,
    close: closeSession,
    get callerId() {
      return callerId
    },
    get lang() {
      return lang
    },
    get langSource() {
      return langSource
    },
    get conversationId() {
      return convId
    },
    get stage() {
      return stage
    },
    get mic() {
      return mic
    },
    get callNumber() {
      return callNumber
    },
  }
}

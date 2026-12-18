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
  let lang = sessionInfo.lang === 'en' ? 'en' : 'ko'
  let convId = sessionInfo.sessionId || `conv_${Date.now()}_${Math.floor(Math.random() * 1e4)}`
  let lastHaruText = ''
  let expectingConfirm = false
  let pendingKeyword = ''
  let currentAbort = null
  let closed = false
  let queue = Promise.resolve()
  let stage = 0

  function sendJson(obj) {
    try {
      send(obj)
    } catch (err) {
      logger.error?.('send_error', err?.message)
    }
  }

  function sendText(text) {
    if (!text) return
    for (const token of tokenizeText(text)) {
      sendJson({ type: 'text', token, last: false })
    }
    sendJson({ type: 'text', token: '', last: true })
    lastHaruText = text
  }

  function handleStage(nextStage) {
    if (closed) return
    stage = nextStage
    if (nextStage >= 4) {
      sendText(dj.recovery({ stage: 4, lang, keyword: pendingKeyword }))
      sendJson({ type: 'end' })
      closeSession({ fromStage4: true })
      return
    }
    const keyword = nextStage === 2 ? pendingKeyword : ''
    if (nextStage === 2 && !keyword) {
      // Nothing captured — never invent a paraphrase (persona §4).
      sendText(dj.recovery({ stage: 2, lang, keyword: '' }))
      expectingConfirm = false
      return
    }
    sendText(dj.recovery({ stage: nextStage, lang, keyword }))
    expectingConfirm = nextStage === 2 && Boolean(keyword)
  }

  const silence = makeSilence({
    onStage: (_id, s) => handleStage(s),
    delays: config?.silenceDelays,
  })

  async function handlePrompt(text) {
    const raw = String(text || '').trim()
    if (!raw) return
    silence.reset(convId)
    const cls = classifyUtterance(raw, { expectingConfirm, lastHaruText })

    if (cls === 'confirm') {
      expectingConfirm = false
      pendingKeyword = ''
      stage = 0
      sendText(dj.confirmAck(lang))
      silence.start(convId)
      return
    }

    if (isFailedTurn(cls)) {
      if (!pendingKeyword) pendingKeyword = extractKeyword(raw)
      silence.failedTurn(convId)
      return
    }

    // A real answer — reset recovery state.
    expectingConfirm = false
    pendingKeyword = ''
    stage = 0
    const controller = new AbortController()
    currentAbort = controller

    let fullText = ''
    const plays = []
    try {
      for await (const ev of dj.stream({ callerId, text: raw, lang, signal: controller.signal })) {
        if (ev.type === 'text') {
          fullText += ev.token
          sendJson({ type: 'text', token: ev.token, last: false })
        } else if (ev.type === 'play') {
          plays.push(ev)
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
    silence.start(convId)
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
      if (msg.customParameters?.lang === 'en' || sessionInfo.lang === 'en') lang = 'en'
      convId = msg.sessionId || convId
      const out = dj.openCall({ callerId, lang })
      lang = out.lang || lang
      sendText(out.text)
      silence.start(convId)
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
      const { text } = dj.dtmf({ callerId, digit: msg.digit ?? msg.Digits ?? '', lang })
      if (text) sendText(text)
      silence.start(convId)
      return
    }

    if (type === 'interrupt') {
      currentAbort?.abort()
      currentAbort = null
      silence.reset(convId)
      expectingConfirm = false
      // Haru has stopped; if the caller stays quiet for 3.0 s, Stage 1 starts.
      silence.start(convId)
      return
    }

    if (type === 'error') {
      logger.error?.('conversation_relay_error', msg.description || msg.error)
      currentAbort?.abort()
      silence.reset(convId)
      sendText(dj.recovery({ stage: 3, lang, keyword: pendingKeyword }))
      stage = 3
      silence.start(convId, 3) // next timer: 3.5 s -> Stage 4 warm close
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
    currentAbort?.abort()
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
    get conversationId() {
      return convId
    },
    get stage() {
      return stage
    },
  }
}

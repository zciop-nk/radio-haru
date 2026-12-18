// Radio Haru — CLI simulator: talks to the server over the real Conversation
// Relay WebSocket protocol (setup / prompt / dtmf / text / play / end).
//
//   npm run sim                          # interactive, caller id "cli-caller"
//   npm run sim -- --caller demo-caller  # reuse a caller id to test memory
//   npm run sim -- --lang en
//   npm run sim -- --script "금요일에 산책할게요;신나는 노래 듣고 싶어요"
import readline from 'node:readline'
import { WebSocket } from 'ws'
import { startServer } from './app.mjs'

const args = process.argv.slice(2)
function arg(name, fallback) {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}

const caller = arg('caller', 'cli-caller')
const lang = arg('lang', 'ko')
const script = arg('script', '')

const haru = await startServer({ env: { ...process.env, PORT: '0' } })
const wsUrl = `${haru.url.replace('http', 'ws')}/ws?caller=${encodeURIComponent(caller)}&lang=${lang}`
const ws = new WebSocket(wsUrl)

let currentLine = ''
function flushHaruLine() {
  if (currentLine) {
    process.stdout.write(`하루> ${currentLine}\n`)
    currentLine = ''
  }
}

ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'setup', from: caller, sessionId: 'cli-' + Date.now(), customParameters: { caller, lang } }))
})

ws.on('message', (raw) => {
  let msg
  try {
    msg = JSON.parse(raw.toString())
  } catch {
    return
  }
  if (msg.type === 'text') {
    currentLine += msg.token || ''
    if (msg.last) flushHaruLine()
  } else if (msg.type === 'play') {
    flushHaruLine()
    console.log(`♪ [재생] ${msg.title || '신청곡'} — ${msg.source}`)
  } else if (msg.type === 'end') {
    flushHaruLine()
    console.log('(하루가 전화를 마무리했습니다. 종료)')
    finish()
  }
})

ws.on('close', () => finish())
ws.on('error', (err) => {
  console.error('ws error:', err.message)
  finish(1)
})

function sendPrompt(text) {
  if (!text.trim()) return
  console.log(`나> ${text}`)
  ws.send(JSON.stringify({ type: 'prompt', voicePrompt: text, last: true }))
}

let rl = null
let finished = false
function finish(code = 0) {
  if (finished) return
  finished = true
  if (rl) rl.close()
  const data = haru.store.getMemory(caller)
  console.log('\n--- 저장된 기억 (data/) ---')
  console.log('관찰:', data.observations.slice(-4).join(' | ') || '(없음)')
  console.log('요약:', data.summaries.slice(-2).join(' / ') || '(없음)')
  const promise = haru.store.getOpenPromise(caller)
  console.log('약속:', promise ? `${promise.text} (${promise.due_on || '기한 없음'})` : '(없음)')
  haru.close().then(() => process.exit(code))
}

async function main() {
  if (script) {
    const lines = script.split(';').map((s) => s.trim()).filter(Boolean)
    let i = 0
    const sendNext = () => {
      if (i >= lines.length) {
        // let Haru's last answer finish, then close
        setTimeout(() => ws.close(), 400)
        return
      }
      const text = lines[i++]
      sendPrompt(text)
      setTimeout(sendNext, 350)
    }
    setTimeout(sendNext, 400)
    return
  }

  rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '나> ' })
  rl.prompt()
  rl.on('line', (line) => {
    const t = line.trim()
    if (t === '/quit' || t === '/exit') {
      ws.close()
      return
    }
    if (t.startsWith('/dtmf ')) {
      ws.send(JSON.stringify({ type: 'dtmf', digit: t.slice(6).trim() }))
    } else {
      sendPrompt(t)
    }
    rl.prompt()
  })
  rl.on('close', () => {
    if (!finished) ws.close()
  })
}

main()

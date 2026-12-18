// Radio Haru — entry point: `npm start` (or `npm run dev`).
import { startServer } from './app.mjs'

const haru = await startServer()

console.log('')
console.log('  Radio Haru (하루)  ·  late-night radio DJ on Twilio Conversation Relay')
console.log(`  local            → ${haru.url}`)
console.log(`  web simulator    → ${haru.url}/            (type to Haru over the real WebSocket protocol)`)
console.log(`  ON AIR page      → ${haru.url}/onair`)
console.log(`  health           → ${haru.url}/health`)
console.log(`  TwiML webhook    → POST ${haru.url}/twiml`)
console.log(`  Conversation WS  → ${haru.url.replace('http', 'ws')}/ws`)
console.log(`  reply mode       → ${haru.llm?.configured ? `openai (${haru.config.openaiModel})` : 'local rule-based DJ (no OPENAI_API_KEY)'}`)
if (!haru.config.publicDomain) {
  console.log('  tip: set TWILIO_VOICE_PUBLIC_DOMAIN (e.g. your-ngrok-host.ngrok.app) so /twiml emits wss://<domain>/ws')
}
console.log('')

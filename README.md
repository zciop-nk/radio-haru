# Radio Haru (하루) — a late-night radio DJ who remembers you

**Twilio Voice AI Hackathon 2027** · Track 2: **The Voice-First NPC**
**License:** [MIT](./LICENSE) — the license file sits at the top of this repository, as the rules require
**Twilio number (judges can call):** _+1 (555) 000-0000 — to be added after the number is purchased_ · **Demo video:** `video-script-en.md`

> Call at 2 a.m. and **Haru (하루)** picks up — a warm, unhurried late-night radio DJ. She remembers your last call,
> asks how the week went, takes one song request and plays a 20-second clip, and saves **one small promise** you make
> to yourself ("I'll take a walk on Friday"). Next time you call, she brings it up before you do.

---

## 1. Why this fits the judging criteria (5 criteria, equal weight)

| Criterion | What the judges will see |
|---|---|
| **Technological implementation** | Twilio **Agent Connect (TAC)** SDK on Node 22 + **Conversation Relay** voice + **Conversation Memory** (full Orchestrator mode, `memoryMode: 'always'`) + two custom tools (`play_song_clip`, `save_promise`) + token streaming + interrupt cancellation + a silence timer. |
| **Design** (natural for a real caller: turn-taking, voice, error handling) | §6 — a **three-stage silence & misrecognition recovery** that always sounds like Haru, never like an error dialog: soft retry → paraphrase-and-confirm → another route (DTMF or SMS) → warm close. Turn Detection is on; interruptions are handled, not punished. |
| **Potential impact** (a memorable experience people want to call back) | The whole product is the **second call**. The promise saved on call #1 is the reason to call #2 — demonstrated live in the video with the same phone number, two real calls. |
| **Innovation** (beyond a standard support bot) | Not a support bot and not an AI companion: a **ritual** — late-night radio in the Korean 심야 라디오 tradition, where the DJ knows the regulars. The "memory" is used to keep a tiny human promise, not to serve a ticket. |
| **Presentation** | A 2:40 video that opens on the real call (first 10–15 s), not on a slide deck. Script: [`video-script-en.md`](./video-script-en.md). |

**Track:** Track 2 — The Voice-First NPC (a persona/character that lives in real-time calls). The same build can be
described as a Voice AI Agent, but the persona framing is the honest one — Track 2 carries the same top prizes, and
six Honorable Mentions at $1,500 sit alongside the four main prizes across the hackathon.

---

## 2. The two-call arc (what the demo proves)

| | Call #1 (Tue 1:40 a.m.) | Call #2 (Fri 11:20 p.m.) |
|---|---|---|
| Opener | "여보세요, 하루예요. 오늘은 좀 늦으시네요." (Haru introduces herself; first-time caller) | **"여보세요… 다섯 시에 산책 간다고 하셨잖아요. 갔다 오셨어요?"** — she opens with the promise |
| Middle | Asks how the week went; caller mentions a rough Tuesday | "지난번에 화요일이 힘들었다고 하셨죠. 이번 주는 좀 나으세요?" (memory of the summary) |
| Request | Caller asks for something quiet | Caller asks for an upbeat song → `play_song_clip` |
| Promise | **"금요일에 한 번 산책해 봐요."** → `save_promise("금요일에 산책하기", due=Friday)` | "오늘은 저녁에 따뜻한 거 먹기" → saved for next call |
| Close | "다음에 또 걸어 주세요. 하루는 여기 있어요." | "그럼 다음 주에 또 봬요." |

Two things make call #2 work:

1. **Twilio Conversation Memory** (full Orchestrator mode) — after call #1 the conversation is summarised into the
   caller's profile (observations, summaries, traits). On call #2 TAC retrieves it automatically on every turn
   (`memoryMode: 'always'`) and `MemoryPromptBuilder.build(memory, session)` injects it into the system prompt.
2. **A tiny structured store for the promise** — `save_promise` writes `{ caller, text, due_on, created_at }` to a
   small table (Vercel Postgres/KV or `promises.json` for the demo). It is read at the start of the next call so
   Haru can quote the promise exactly, even if the memory summary paraphrased it. (TAC itself can only read
   profiles; the promise comes from our own tool.)

---

## 3. Architecture

```mermaid
flowchart LR
  Caller([Caller dials US number]) -->|PSTN| Num["Twilio Phone Number"]
  Num -->|"POST /twiml (TwiML ConversationRelay)"| TAC["TAC server (Node 22, Vercel)<br/>twilio-agent-connect"]
  TAC <-->|"WS /ws — Conversation Relay<br/>STT ⇄ TTS, interrupts"| Num

  subgraph TACApp["server/ — TAC (Full Orchestrator mode)"]
    CB["onMessageReady()<br/>persona prompt + MemoryPromptBuilder"] --> LLM["LLM (streaming)<br/>Claude / GPT"]
    LLM --> Tools["defineTool:<br/>play_song_clip · save_promise"]
    CB --> Silence["silence timer<br/>(3-stage recovery)"]
    CB --> Voice["voiceChannel.sendResponse(stream)"]
  end

  TAC --- CB
  TAC --> Orch["Conversation Orchestrator"]
  Orch --> Mem[("Conversation Memory<br/>profile · observations · summaries · traits")]
  TAC -->|"Retrieve memory every turn<br/>memoryMode: 'always'"| Mem
  Tools --> Store[("promises store<br/>+ clip manifest")]
  Tools -->|"Conversation Relay `play` message<br/>https clip URL (15–20 s)"| Num
  Clip["/public/clips/*.mp3<br/>(AI-generated 15–20 s clips)"] --- Num

  Web["ON AIR page<br/>(last call summary + promise)"] --- Store
```

### Components

| Piece | What it does |
|---|---|
| **Twilio phone number** (US local, bought after upgrade) | Judges dial it. Webhook → `https://<domain>/twiml`. |
| **Conversation Relay** (via TAC `VoiceChannel`) | Streams caller speech → text over WebSocket, plays Haru's text back via TTS, sends `interrupt` when the caller talks over her. TwiML is generated by TAC at `POST /twiml`; the socket is `/ws`; `POST /conversation-relay-callback` receives completion/handoff events. |
| **TAC server** (`server/app.ts`, TypeScript, Node 22.13+) | `TAC.create({ config: TACConfig.fromEnv() })` → register `VoiceChannel` with `memoryMode: 'always'` → `onMessageReady` → build system prompt (persona + `MemoryPromptBuilder.build(memory, session)`) → stream LLM tokens → `voiceChannel.sendResponse(conversationId, tokenStream)`. |
| **Conversation Memory** | Profile traits (e.g. `Preferences.language`, `Contact.phone`), observations and summaries extracted after each call, retrieved automatically on every turn. |
| **LLM** | Any provider. Streaming is required for voice latency; ~2–3 short sentences per turn, one question at a time. |
| **Custom tools** | `play_song_clip(mood)` → picks a clip from `clips/manifest.json` → returns `{ title, dj_line, clip_url }` → server sends a Conversation Relay `play` message (`{ type: 'play', source, interruptible: true, preemptible: true }`). `save_promise(text, due_on)` → writes to the promises store, returns a short confirmation line. |
| **Clips** | 15–20 s AI-generated song snippets, one per mood (quiet / hopeful / rainy / upbeat), served over HTTPS from the same deployment (`/clips/*.mp3`). |
| **ON AIR page** (`/onair`) | A single static page for the demo/video: shows the last caller's saved promise and a one-line summary from call #1 ("what Haru remembers"). It reads the promises store and a redacted memory snapshot — no personal data from other callers. |

### TAC voice routes (registered by the SDK)

| Endpoint | Method | Purpose |
|---|---|---|
| `/twiml` | POST | Incoming call → TwiML that opens Conversation Relay to `/ws` |
| `/ws` | WebSocket | Real-time Conversation Relay stream |
| `/conversation-relay-callback` | POST | Call-state changes / handoff data |

---

## 4. Twilio setup — step by step

> **Trial accounts cannot use Conversation Relay.** Upgrade the account (credit card) before building — the
> hackathon's **$25 promo code** covers the spend. Request it through the credit-request form linked from the
> hackathon's Devpost page; the form asks for your Devpost profile URL, Twilio Account SID, track and currency.

1. **Upgrade** the Twilio account (Trial → pay-as-you-go) and **buy a US local number** (Workspace → Phone numbers).
   US numbers are available to Korean accounts; Korean local numbers are not. Judges are mostly in the US — a US
   number is the safe choice.
2. **Create a Conversation Configuration with a linked memory store** in the Twilio Console (Conversation
   Orchestrator → Configuration → link a Conversation Memory store). Copy its ID →
   `TWILIO_CONVERSATION_CONFIGURATION_ID`. This is what turns on **full Orchestrator mode** (memory + intelligence).
3. **API key**: create a Standard API Key (`TWILIO_API_KEY`, `TWILIO_API_SECRET`) in the Console.
4. **Point the number** at `https://<your-domain>/twiml` (Voice → "A call comes in" → Webhook, POST).
5. **Environment variables** (Vercel project settings or `.env` locally):

```bash
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_API_KEY=SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_API_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_PHONE_NUMBER=+1XXXXXXXXXX
TWILIO_CONVERSATION_CONFIGURATION_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
TWILIO_VOICE_PUBLIC_DOMAIN=your-domain.vercel.app   # no https://
ANTHROPIC_API_KEY=...            # or OPENAI_API_KEY — whichever LLM you stream from
```

6. **Install and run**:

```bash
npm install twilio-agent-connect
npm run dev            # or: ngrok http 3000 → set TWILIO_VOICE_PUBLIC_DOMAIN to the ngrok host
```

7. **TAC bootstrap (the shape — see the official "Add TAC to your agent" guide for the full code)**:

```ts
import { TAC, TACConfig, VoiceChannel, MemoryPromptBuilder, defineTool } from 'twilio-agent-connect'

const tac = await TAC.create({ config: TACConfig.fromEnv() })
const voiceChannel = new VoiceChannel(tac, { memoryMode: 'always' })
tac.registerChannel(voiceChannel)

tac.onMessageReady(async ({ conversationId, message, memory, session }) => {
  const memoryContext = MemoryPromptBuilder.build(memory, session)   // observations · summaries · traits
  const system = HARI_PERSONA + '\n\n' + memoryContext
  const stream = await streamHaruReply({ system, history: historyOf(conversationId), message, tools })
  await voiceChannel.sendResponse(conversationId, stream)           // stream tokens for low latency
})

tac.onInterrupt(async ({ conversationId }) => { cancelPending(conversationId) })
tac.onConversationEnded(async ({ session }) => { clearSilenceTimer(session.conversationId); forgetHistory(session.conversationId) })
```

8. **TwiML settings** used for Haru (via TAC's TwiML generation or `<ConversationRelay>` attributes):

| Attribute | Value | Why |
|---|---|---|
| `language` | `ko-KR` | Korean callers; English callers can be switched per-reply with `lang` on the first text token |
| `ttsProvider` / `voice` | ElevenLabs (default) warm female voice | "라디오 DJ" timbre — pick one voice and keep it |
| `turnDetection` | `true` | semantics-aware end-of-turn: Haru doesn't jump in while the caller is thinking |
| `speechTimeout` | `1800` | slightly quicker than default 2000 ms — radio pace |
| `interruptible` | `any` | caller can always talk over the DJ (and `onInterrupt` cancels the stream) |

---

## 5. Conversation Memory — what Haru remembers

| Memory type | Examples from Radio Haru |
|---|---|
| **Traits** (factual, durable) | caller's phone (Contact), preferred language (Preferences.language = ko), favourite genre ("ballad", "old pop") |
| **Observations** | "said Tuesday was rough", "asked for quiet music", "prefers short goodnights" |
| **Summaries** | "Call #1: late-night call, tired from work, requested a quiet song, promised a Friday walk." |
| **Our own structured store** | the promise: `{ text: "금요일에 산책하기", due_on: "2027-01-16", created_at: "..." }` |

Rules we follow (and the judge can see it in the repo):

- Conversation Memory is **not** used for sensitive data (health, finance, IDs). Haru never asks for them.
- Callers can ask Haru to forget: a documented Console/API step deletes the profile & memory (link in README).
- The ON AIR page shows only the demo caller's own promise.
- Memory is used **for warmth, not for surveillance**: Haru quotes what the caller said, never what they didn't.

---

## 6. The design piece: 3-stage silence & misrecognition recovery

**Rule zero — stay in character.** Every recovery line is Haru's, in radio register ("잠깐 전파가 약한가 봐요…"),
never a system message ("Sorry, I didn't understand that."). The caller should feel a DJ losing them for a second on a
late-night frequency — and finding them again.

**When a turn counts as failed**

| Signal | How we know it | Stage triggers |
|---|---|---|
| **Silence** | Conversation Relay sends **no** `prompt` while the caller is silent (the timer only starts after speech). After `sendResponse` finishes we start our own timer per conversation. | 3.0 s → Stage 1 · 3.5 s more → Stage 2 · 3.5 s more → Stage 3 · 3.5 s more → warm close |
| **Misrecognition / non-answer** | Conversation Relay does not expose transcript confidence, so we classify the text: `backchannel` ("음", "어", "네"), `too_short` (< 2 meaningful syllables), `unclear` (filler only, or contradicts the previous turn). | Any of these → count as one failed turn → next stage |
| **Interrupt** | `onInterrupt` (caller talked over Haru) | **Not** a failure. Cancel the stream/pending timer, listen; if the caller then says nothing for 3.0 s → Stage 1 |
| **Technical error** | Conversation Relay `error` message / TTS language unavailable | Skip straight to Stage 3 (another route) |

**Stage 1 — Soft retry (침묵 3.0 s / 1차 오인식)**

> KR: "여보세요? …아직 거기 계세요? (웃음) 다시 한 번, 편하게 말씀해 주셔도 돼요."
> EN: "Hello? … Are you still there? (soft laugh) Take your time — say that again for me."

- No blame, no "I didn't understand". Ends with an **invitation**, not a question that can be answered "yes/no".
- `interruptible: true`. If the caller speaks, reset to the conversation.

**Stage 2 — Paraphrase and confirm (한 번 더 실패 / 3.5 s 후)**

> KR: "제가 잘 못 들었나 봐요. …○○라고 하신 거, 맞죠? 맞으면 '네'라고 말씀해 주세요."
> EN: "I must have lost that. …You said ○○, right? Say 'yes' and I've got it."

- Only paraphrases what was actually captured (≥ 1 keyword). If nothing was captured, do **not** invent — say
  "제가 놓쳤어요" and go to Stage 3.
- A binary confirm is the cheapest recovery: one syllable ("네") from the caller restores the turn.

**Stage 3 — Another route (2번 더 실패 / 3.5 s 후)**

> KR: "오늘은 전파가 영 안 좋네요. (pause) …말씀하시기 편한 쪽으로 해 주세요. **1번** 누르시면 신청곡,
> **2번**은 사연, **3번**은 그냥 인사 — 번호를 눌러 주셔도 돼요. 아니면 문자로 보내 주셔도 좋아요."
> EN: "The signal's not kind tonight. … Pick whichever is easier: press **1** for a song request, **2** for a
> story, **3** just to say hi — or text me instead."

- **DTMF** (Conversation Relay `dtmf` message, digits 1–3) and **SMS** (same number, SMS webhook) are the other
  routes. Both are real Twilio capabilities; SMS goes to the same TAC server's `/webhook` endpoint.
- Any DTMF press answers immediately with a concrete next step ("1번이요 — 지금 기분이 어떤가요?").

**Stage 4 — Warm close (3.5 s 후에도 응답 없음)**

> KR: "오늘은 여기까지 들을게요. 늦은 밤, 잘 쉬세요. 하루는 내일 밤에 또 여기 있을게요."
> EN: "Let's leave it there for tonight. Rest well. Haru will be right here tomorrow night."

- Then: `{ type: 'end' }` ends the relay session gracefully (no abrupt hang-up). The call is summarised normally.

**Recovery copy lives in one place** — [`prompts/haru-persona.md`](./prompts/haru-persona.md) — Korean first, with
English gloss, so it can be edited without touching code.

**Why this is "Design" points**: every stage has a reason (one failure mode, one remedy), the timing is a small,
testable table, and the caller never hears a machine say "I didn't understand".

---

## 7. Demo video (2:40 — the script is [`video-script-en.md`](./video-script-en.md))

- **0:00–0:15 — real call, not a slide:** phone ringing, Haru: "여보세요, 하루예요…"
- 0:15–0:45 — the promise from call #1 is quoted back at the start of call #2 (Conversation Memory).
- 0:45–1:25 — song request → 15–20 s clip plays → promise saved.
- 1:25–1:55 — recovery in action: a deliberate silent pause → Stage 1 → Stage 2 confirm.
- 1:55–2:15 — architecture on screen: TAC, Conversation Relay, Memory, tools.
- 2:15–2:40 — why people call back; repo URL; "하루는 여기 있어요."

Rules to respect: **under 3:00**, first 10–15 seconds are actual call footage, the participant narrates (own voice,
no AI narration), public YouTube, license file visible at the top of the repo.

---

## 8. Repo layout (this folder → the public repo)

```
twilio-radio-haru/
├── README.md                 ← this file
├── LICENSE                   ← MIT
├── video-script-en.md        ← 2:40 English video script
├── evidence/                 ← screenshots of the $25 credit-request form fields
├── prompts/
│   └── haru-persona.md       ← Haru's persona, system prompt, recovery copy (ko/en)
├── server/                   ← (build) TAC server: /twiml, /ws, /conversation-relay-callback, tools, silence timer
├── public/clips/             ← (build) 15–20 s AI-generated clips + manifest.json
├── public/onair/             ← (build) the ON AIR demo page
└── data/promises.json        ← (build, or Vercel KV/Postgres) the promise store
```

**Suggested build order (12/22 → 1/24)**

1. Upgrade Twilio, buy the US number, create the Conversation Configuration + memory store (needs the user).
2. TAC skeleton: answer a call, say "여보세요, 하루예요" with the chosen voice.
3. Persona prompt + streaming + `onInterrupt`.
4. Memory: verify call #2 opens with call #1's summary (`memoryMode: 'always'`).
5. `save_promise` tool + promises store + open-with-promise on the next call (the money demo).
6. `play_song_clip` + 4 clips + `play` message.
7. Silence timer + 3-stage recovery; test with a friend who stays silent on purpose.
8. ON AIR page → record video → submit by **2027-01-26 10:00 KST** (aim for 1/24).

---

## 9. Costs and constraints

- **Upgrade required**: Conversation Relay / Agent Connect do not run on trial accounts. Expected real spend after the
  **$25 promo code**: US local number ≈ $1.15/month + voice minutes used in testing/demo + Bedrock/LLM tokens (cents).
  Keep test calls short; watch the Twilio Console usage page.
- **Keep the number and the server alive through the judging window** (judging 2/4–2/16): a judge may call at any
  time — an unanswered call hurts Design and Presentation scores directly.
- TTS/STT costs depend on the provider chosen in Conversation Relay; ElevenLabs voice quality is the default and the
  best fit for the "radio DJ" persona.

---

## 10. License

MIT — see [`LICENSE`](./LICENSE). You may reuse the persona prompt, the recovery copy and the code with attribution.
Twilio, Conversation Relay, Agent Connect and Conversation Memory are trademarks of Twilio Inc.

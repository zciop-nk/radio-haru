# Radio Haru — demo video script (2:40, under the 3:00 limit)

**Twilio Voice AI Hackathon 2027 · Track 2: The Voice-First NPC**
**Narration:** the participant's own voice (English), recorded — no AI-generated narration.
**Hard rules this script is built to satisfy:** final cut **under 3:00** (target 2:40) · the **first 10–15 seconds are
real call footage** (not a title card) · public YouTube · repo URL and MIT license visible in the description.

Format: `TIME · PICTURE · AUDIO/VO · ON-SCREEN TEXT`

---

## 0:00 – 0:15 · COLD OPEN — the real call (no title card first)

**PICTURE** Handheld shot of a phone on a desk at night, lamp light. The screen shows an incoming call from
**+1 (415) XXX-XXXX**. A thumb answers and puts it on speaker. Haru's voice comes straight out of the phone:
*"여보세요, 하루예요. 오늘 밤은 좀 어떠세요?"* Subtitles in English: *"Hello, this is Haru. How is your night going?"*

**AUDIO** Actual call audio (no VO over the first line — let Haru speak). Then, from 0:09:

**VO** "This is Radio Haru — a late-night radio DJ you call on the phone. And yes, she remembers you."

**ON-SCREEN** `Radio Haru — 하루` (small, bottom-left) · `Twilio Voice AI Hackathon 2027 · Track 2: The Voice-First NPC`

---

## 0:15 – 0:30 · What it is

**PICTURE** Split screen: left, Haru's waveform pulsing in the Twilio Console call log; right, a dark radio-studio
mood shot (a desk lamp, a mug, a clock at 1:42 a.m.).

**VO** "Every night after midnight you can call Haru. She asks how your week went, plays you a song, and asks for
one small promise — something you'll do for yourself this week."

**ON-SCREEN** `Call a US number → talk to Haru` · `Voice-first persona · Twilio Agent Connect + Conversation Relay`

---

## 0:30 – 0:55 · Call #1 — the promise

**PICTURE** Screen-recording of the actual call transcript/subtitles from the Twilio Call log (or captions over a
recording of the call). Key beats: Haru asks about the week; the caller says Tuesday was rough; Haru asks for a
small promise; the caller says *"금요일에 한 번 산책해 볼게요"*; Haru repeats it: *"금요일에 산책하기. 제가 기억하고 있을게요."*
Cut to the ON AIR page: the promise card flips in — `금요일에 산책하기 · due Fri`.

**VO** "On Tuesday's call, the caller says the week was rough — and makes one promise: a walk on Friday. Haru
repeats it, and saves it."

**ON-SCREEN** `Call #1 · Tuesday 1:42 a.m.` · `save_promise("금요일에 산책하기")` · `→ saved for the next call`

---

## 0:55 – 1:10 · Call #2 — the memory proves itself

**PICTURE** The phone rings again on Friday night. Same number. Answer. **Haru's first line:**
*"여보세요… 다섯 시에 산책 간다고 하셨잖아요. 갔다 오셨어요?"*
Subtitles: *"Hello… you said you'd go for a walk on Friday. Did you make it?"* The caller laughs: *"갔다 왔어요!"*

**VO** "This is the whole product — the second call. Haru doesn't ask who you are. She asks about your walk."

**ON-SCREEN** `Call #2 · Friday 11:20 p.m.` · `Twilio Conversation Memory → retrieved on every turn` (small arrow chip)

---

## 1:10 – 1:35 · The radio ritual — a song and another promise

**PICTURE** Caller: *"오늘은 좀 신나는 걸 듣고 싶어요."* Haru: *"그럼 오늘 밤엔 이 노래 어때요? 신청곡입니다."*
A 15-second song clip plays out of the phone (subtitles: clip title). Then Haru: *"오늘은 저녁에 따뜻한 거 먹기.
이번 주에 꼭이에요."*

**VO** "Haru takes a song request, plays a twenty-second clip, and — before the call ends — asks for this week's
promise. Every promise is a reason to call again."

**ON-SCREEN** `play_song_clip("upbeat")` · `Conversation Relay play → 15–20 s AI-generated clip` · `save_promise(...)`

---

## 1:35 – 1:55 · Design: what happens when it goes wrong

**PICTURE** Deliberate demo: the caller stays silent after Haru finishes. On-screen timer ticks 3.0 s.
Haru: *"여보세요? …아직 거기 계세요? 다시 한 번, 편하게 말씀해 주셔도 돼요."* (Stage 1). Still silent —
3.5 s later Haru paraphrases and asks the binary confirm: *"제가 잘 못 들었나 봐요. 전화 끊으셨다고 하신 거, 맞죠?
맞으면 '네'라고 말씀해 주세요."* (Stage 2). The caller says *"네."* Haru continues without a hitch.

**VO** "A real caller goes quiet. Instead of 'I didn't understand', Haru does three things: a soft retry, a
paraphrase you only have to confirm, then another route — press a number or text me. It always sounds like Haru."

**ON-SCREEN** `Stage 1 → soft retry` · `Stage 2 → paraphrase + confirm` · `Stage 3 → DTMF / SMS` · `Stage 4 → warm close`
(small stacked checklist, not an error box)

---

## 1:55 – 2:15 · How it's built

**PICTURE** Clean architecture animation over the actual code (`server/app.ts`): 
Twilio Number → `POST /twiml` → Conversation Relay `WS /ws` → TAC `onMessageReady` → `MemoryPromptBuilder` →
streamed LLM tokens → `voiceChannel.sendResponse`. Branch to Conversation Memory (profile, observations, summaries,
traits) returning on every turn; branch to the two custom tools.

**VO** "Under the hood: Twilio Agent Connect on Node, Conversation Relay for voice, Conversation Memory for what
carries across calls — remembered on every turn — and two custom tools: play a clip, save a promise. Responses
stream token by token, and interrupts cancel the stream so Haru stops talking when you do."

**ON-SCREEN** `Twilio Agent Connect` · `Conversation Relay (STT ⇄ TTS)` · `Conversation Memory (memoryMode: always)` ·
`defineTool → play_song_clip · save_promise` · `streaming + onInterrupt`

---

## 2:15 – 2:30 · Why people call back

**PICTURE** Back to the phone, resting on the desk, call ended; the ON AIR page shows three promise cards from three
nights. The lamp is switched off.

**VO** "Support bots end with a ticket number. Haru ends with 'see you tomorrow night' — and one small promise
she'll remember. That's a reason to call back."

**ON-SCREEN** `A ritual, not a support flow` · `Memory used for warmth, never for surveillance`

---

## 2:30 – 2:40 · Close

**PICTURE** Title card: Radio Haru logo (a tiny moon + radio wave) on a dark navy card.
URL: `github.com/[handle]/twilio-radio-haru` · a phone icon with the number to call.

**VO** "Radio Haru. Call her tonight — she'll remember you tomorrow. Thank you."

**ON-SCREEN** `Radio Haru (하루) — 하루는 여기 있어요.` · `github.com/[handle]/twilio-radio-haru` · `MIT License` · `Twilio Voice AI Hackathon 2027 · Track 2`

---

## Production notes

1. **Record the call audio cleanly.** Put the phone on speaker next to the mic, or use a Twilio call recording
   (announce it if you record). Keep the real ringtone and the real Hangul speech in — the first 15 seconds must be
   visibly a real call, not acted.
2. **Subtitles in both languages** for every spoken Korean line: Korean caption + English translation (white text,
   bottom third, max 2 lines).
3. **Two real calls, same number, two different nights** — record Call #1 first (promise), wait at least a few
   minutes (or use a due date of "tomorrow") so Conversation Memory has processed it, then record Call #2. If the
   memory summary needs time, check the Twilio Console → Conversation Memory profile before Call #2.
4. **Timing check:** total must be **≤ 2:59**. Every block above is sized for 2:40; if you run long, cut from 0:15
   (what it is) and 1:55 (architecture), never from the opening call or the "she remembers" moment.
5. **YouTube:** upload as Public, title `Radio Haru — a late-night radio DJ who remembers you (Twilio Voice AI
   Hackathon 2027)`, description begins with the repo URL and license; pin a comment with the number judges can call.
6. **No AI voiceover** — your own voice, your own English (a script read is fine).

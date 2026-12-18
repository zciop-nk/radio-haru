// Generates the four 15-second synthetic song clips + manifest.json under
// public/clips/. These are original ambient tones generated from code (no
// copyrighted audio, no external assets), used for the Conversation Relay
// `play` message demo. Run: npm run clips
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'clips')
mkdirSync(outDir, { recursive: true })

const SAMPLE_RATE = 8000
const SECONDS = 15
const N = SAMPLE_RATE * SECONDS

function writeWav(file, samples) {
  const dataSize = samples.length * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24)
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2)
  }
  writeFileSync(file, buf)
}

function synth({ notes, beatSeconds, gain = 0.16, vibrato = 0, noise = 0 }) {
  const out = new Float32Array(N)
  const beat = SAMPLE_RATE * beatSeconds
  for (let i = 0; i < N; i++) {
    const t = i / SAMPLE_RATE
    const noteIdx = Math.floor(i / beat) % notes.length
    const freq = notes[noteIdx]
    const local = (i % beat) / beat
    const env = Math.min(1, local * 12) * Math.max(0, 1 - Math.max(0, local - 0.7) / 0.3)
    const vib = vibrato ? 1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t) : 1
    const fundamental = Math.sin(2 * Math.PI * freq * vib * t)
    const harmonic = 0.32 * Math.sin(2 * Math.PI * freq * 2 * vib * t)
    const bass = 0.25 * Math.sin(2 * Math.PI * (freq / 2) * t)
    const n = noise ? (Math.random() * 2 - 1) * noise : 0
    out[i] = gain * env * (fundamental + harmonic + bass + n) * Math.min(1, t / 0.6) * Math.min(1, (SECONDS - t) / 1.2)
  }
  return out
}

const clips = [
  {
    mood: 'quiet',
    title: '새벽 두 시의 창가',
    file: 'quiet-01.wav',
    dj_line_ko: '조용한 밤에 어울리는 노래를 준비했어요.',
    dj_line_en: 'Here is something quiet for the late hour.',
    notes: [220.0, 261.63, 293.66, 261.63, 196.0, 220.0, 246.94, 220.0],
    beatSeconds: 1.8,
    gain: 0.13,
    vibrato: 0.2,
  },
  {
    mood: 'hopeful',
    title: '내일의 첫 버스',
    file: 'hopeful-01.wav',
    dj_line_ko: '조금 따뜻한 마음으로 이번 주를 시작할 수 있는 노래예요.',
    dj_line_en: 'A warm little song for starting the week.',
    notes: [261.63, 329.63, 392.0, 523.25, 440.0, 392.0, 329.63, 293.66],
    beatSeconds: 1.6,
    gain: 0.14,
    vibrato: 0.1,
  },
  {
    mood: 'rainy',
    title: '빗소리 정류장',
    file: 'rainy-01.wav',
    dj_line_ko: '빗소리처럼 천천히 흘러가는 노래예요.',
    dj_line_en: 'Something that falls slowly, like rain at the bus stop.',
    notes: [196.0, 233.08, 261.63, 233.08, 174.61, 196.0, 220.0, 196.0],
    beatSeconds: 2.0,
    gain: 0.11,
    vibrato: 0.05,
    noise: 0.05,
  },
  {
    mood: 'upbeat',
    title: '금요일의 신호등',
    file: 'upbeat-01.wav',
    dj_line_ko: '오늘 밤엔 이 노래로 기분을 좀 올려 볼까요?',
    dj_line_en: "Let's lift the night with this one.",
    notes: [329.63, 392.0, 523.25, 659.25, 587.33, 523.25, 440.0, 523.25],
    beatSeconds: 1.0,
    gain: 0.15,
    vibrato: 0,
  },
]

const manifest = { generatedBy: 'scripts/make-clips.mjs', sampleRate: SAMPLE_RATE, secondsPerClip: SECONDS, clips: {} }
for (const c of clips) {
  writeWav(join(outDir, c.file), synth(c))
  manifest.clips[c.mood] = [
    { title: c.title, file: c.file, dj_line_ko: c.dj_line_ko, dj_line_en: c.dj_line_en },
  ]
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
console.log(`wrote ${clips.length} clips + manifest.json to ${outDir}`)

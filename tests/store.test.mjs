import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore, createClipStore, maskCaller } from '../server/store.mjs'

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'haru-test-'))
}

test('store persists memory and promises across instances (JSON files)', () => {
  const dir = tempDir()
  try {
    const store = createStore(dir)
    store.setTrait('+15550001111', 'language', 'ko')
    store.addObservation('+15550001111', '화요일이 힘들었다')
    store.addObservation('+15550001111', '화요일이 힘들었다') // dedupe last
    store.addObservation('+15550001111', '조용한 노래를 신청했다')
    store.addSummary('+15550001111', '통화 1 요약')

    const row = store.savePromise('+15550001111', { text: '금요일에 산책하기', due_on: '2026-12-18' })
    assert.match(row.id, /^p_/)
    assert.equal(store.getOpenPromise('+15550001111').text, '금요일에 산책하기')

    // Reload from disk with a new instance
    const store2 = createStore(dir)
    const mem = store2.getMemory('+15550001111')
    assert.equal(mem.traits.language, 'ko')
    assert.equal(mem.observations.length, 2)
    assert.equal(mem.summaries[0], '통화 1 요약')
    assert.equal(store2.getOpenPromise('+15550001111').due_on, '2026-12-18')

    // A new promise supersedes the old open one
    store2.savePromise('+15550001111', { text: '저녁에 따뜻한 거 먹기', due_on: null })
    const list = store2.listPromises({ callerId: '+15550001111' })
    assert.equal(list.length, 2)
    assert.equal(list[0].text, '저녁에 따뜻한 거 먹기')
    assert.equal(list[1].status, 'superseded')
    assert.equal(store2.getOpenPromise('+15550001111').text, '저녁에 따뜻한 거 먹기')

    store2.markPromiseAsked(list[0].id)
    assert.ok(store2.getOpenPromise('+15550001111').asked_at)

    store2.resolvePromise('+15550001111')
    assert.equal(store2.getOpenPromise('+15550001111'), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('call log and ON AIR snapshot mask caller ids', () => {
  const dir = tempDir()
  try {
    const store = createStore(dir)
    store.startCall('+15551234567')
    store.endLatestCall('+15551234567', '통화: 오늘 좀 힘들었어요')
    store.savePromise('+15551234567', { text: '금요일에 산책하기', due_on: '2026-12-18' })
    const onair = store.getOnAir()
    assert.equal(onair.promises[0].text, '금요일에 산책하기')
    assert.equal(onair.promises[0].caller, '+1***4567')
    assert.ok(!JSON.stringify(onair).includes('1234567'))
    assert.equal(onair.calls[0].summary, '통화: 오늘 좀 힘들었어요')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('maskCaller keeps only the last four digits', () => {
  assert.equal(maskCaller('+15551234567'), '+1***4567')
  assert.equal(maskCaller('demo-caller'), '***ller')
  assert.equal(maskCaller('abc'), '***')
})

test('clip store reads manifest and falls back to the first mood', () => {
  const dir = tempDir()
  try {
    mkdirSync(join(dir, 'clips'), { recursive: true })
    writeFileSync(
      join(dir, 'clips', 'manifest.json'),
      JSON.stringify({
        clips: {
          quiet: [{ title: '새벽 두 시의 창가', file: 'quiet-01.wav', dj_line_ko: '조용한 밤', dj_line_en: 'Quiet night' }],
          upbeat: [{ title: '금요일의 신호등', file: 'upbeat-01.wav', dj_line_ko: '신나요', dj_line_en: 'Upbeat' }],
        },
      }),
    )
    const clips = createClipStore(dir)
    const c = clips.pick('upbeat', 'en')
    assert.equal(c.title, '금요일의 신호등')
    assert.equal(c.dj_line, 'Upbeat')
    const fallback = clips.pick('nonexistent', 'ko')
    assert.equal(fallback.file, 'quiet-01.wav')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('real public/clips manifest has all four moods and wav files exist', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const clips = createClipStore(join(root, 'public'))
  for (const mood of ['quiet', 'hopeful', 'rainy', 'upbeat']) {
    const c = clips.pick(mood, 'ko')
    assert.equal(c.mood, mood)
    assert.ok(c.file.endsWith('.wav'))
    assert.ok(c.dj_line.length > 3)
  }
})

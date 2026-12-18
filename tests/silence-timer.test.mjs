import test from 'node:test'
import assert from 'node:assert/strict'
import { createSilenceTimer } from '../server/silence-timer.mjs'

function fakeClock() {
  let now = 0
  let seq = 1
  const tasks = new Map()
  return {
    schedule(fn, ms) {
      const id = seq++
      tasks.set(id, { fn, at: now + ms, ms })
      return id
    },
    cancel(id) {
      tasks.delete(id)
    },
    advance(ms) {
      const target = now + ms
      while (true) {
        const due = [...tasks.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)
        if (due.length === 0) break
        const [id, t] = due[0]
        tasks.delete(id)
        now = t.at
        t.fn()
      }
      now = target
    },
    pending() {
      return [...tasks.values()]
    },
  }
}

test('timing table: 3.0s -> stage 1, then 3.5s each -> stages 2, 3, 4 and close', () => {
  const clock = fakeClock()
  const stages = []
  let closed = false
  const timer = createSilenceTimer({
    schedule: clock.schedule,
    cancel: clock.cancel,
    onStage: (_id, s) => stages.push(s),
    onClose: () => {
      closed = true
    },
  })

  timer.start('c1')
  assert.deepEqual(clock.pending().map((t) => t.ms), [3000])

  clock.advance(2999)
  assert.deepEqual(stages, [])
  clock.advance(1)
  assert.deepEqual(stages, [1])
  assert.equal(closed, false)

  clock.advance(3499)
  assert.deepEqual(stages, [1])
  assert.deepEqual(clock.pending().map((t) => t.ms), [3500])

  clock.advance(1)
  assert.deepEqual(stages, [1, 2])

  clock.advance(3500)
  assert.deepEqual(stages, [1, 2, 3])

  clock.advance(3500)
  assert.deepEqual(stages, [1, 2, 3, 4])
  assert.equal(closed, true)
  assert.equal(timer.isActive('c1'), false)
})

test('caller speech resets the timer completely', () => {
  const clock = fakeClock()
  const stages = []
  const timer = createSilenceTimer({ schedule: clock.schedule, cancel: clock.cancel, onStage: (_id, s) => stages.push(s) })
  timer.start('c1')
  clock.advance(2000)
  timer.reset('c1')
  clock.advance(5000)
  assert.deepEqual(stages, [])
  timer.start('c1')
  clock.advance(3000)
  assert.deepEqual(stages, [1])
})

test('a failed turn advances to the next stage immediately and keeps timing', () => {
  const clock = fakeClock()
  const stages = []
  const timer = createSilenceTimer({ schedule: clock.schedule, cancel: clock.cancel, onStage: (_id, s) => stages.push(s) })
  timer.start('c1')
  clock.advance(1000)
  timer.failedTurn('c1')
  assert.deepEqual(stages, [1])
  assert.deepEqual(clock.pending().map((t) => t.ms), [3500])
  timer.failedTurn('c1')
  assert.deepEqual(stages, [1, 2])
  timer.failedTurn('c1')
  assert.deepEqual(stages, [1, 2, 3])
  timer.failedTurn('c1')
  assert.deepEqual(stages, [1, 2, 3, 4])
})

test('start(id, startStage) resumes after a technical error at stage 3', () => {
  const clock = fakeClock()
  const stages = []
  let closed = false
  const timer = createSilenceTimer({
    schedule: clock.schedule,
    cancel: clock.cancel,
    onStage: (_id, s) => stages.push(s),
    onClose: () => {
      closed = true
    },
  })
  timer.start('c1', 3)
  assert.deepEqual(clock.pending().map((t) => t.ms), [3500])
  clock.advance(3500)
  assert.deepEqual(stages, [4])
  assert.equal(closed, true)
})

test('conversations have independent timers', () => {
  const clock = fakeClock()
  const stages = []
  const timer = createSilenceTimer({
    schedule: clock.schedule,
    cancel: clock.cancel,
    onStage: (id, s) => stages.push(`${id}:${s}`),
  })
  timer.start('a')
  timer.start('b')
  clock.advance(1000)
  timer.reset('a')
  clock.advance(2000)
  assert.deepEqual(stages, ['b:1'])
  assert.equal(timer.isActive('a'), false)
  assert.equal(timer.stage('b'), 1)
})

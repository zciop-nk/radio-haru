// Radio Haru — per-conversation silence timer implementing the timing table in
// prompts/haru-persona.md §4:
//
//   Haru finishes speaking  -> 3.0 s -> Stage 1
//   Stage 1 line finishes   -> 3.5 s -> Stage 2
//   Stage 2 line finishes   -> 3.5 s -> Stage 3
//   Stage 3 line finishes   -> 3.5 s -> Stage 4 (+ { type: 'end' })
//
// A failed turn (misrecognition) advances to the next stage immediately.
// Timers are injectable so the table can be tested with a fake clock.

export function createSilenceTimer({
  onStage,
  onClose,
  delays = [3000, 3500, 3500, 3500],
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (handle) => clearTimeout(handle),
} = {}) {
  const sessions = new Map() // id -> { stage, handle }

  function arm(id) {
    const s = sessions.get(id)
    if (!s) return
    if (s.stage >= delays.length) return
    const delay = delays[s.stage]
    s.handle = schedule(() => {
      const cur = sessions.get(id)
      if (!cur) return
      cur.handle = null
      advance(id, 'silence')
    }, delay)
  }

  function advance(id, reason = 'silence') {
    const s = sessions.get(id)
    if (!s) return
    if (s.stage >= delays.length) return
    s.stage += 1
    const stage = s.stage
    onStage?.(id, stage, reason)
    if (stage >= delays.length) {
      sessions.delete(id)
      onClose?.(id)
    } else {
      arm(id)
    }
  }

  return {
    /** Start (or restart from stage 0) the silence clock for a conversation. */
    start(id, startStage = 0) {
      const existing = sessions.get(id)
      if (existing?.handle) cancel(existing.handle)
      sessions.set(id, { stage: startStage, handle: null })
      arm(id)
    },

    /** Caller spoke (or pressed a key) — cancel any pending recovery. */
    reset(id) {
      const s = sessions.get(id)
      if (!s) return
      if (s.handle) cancel(s.handle)
      sessions.delete(id)
    },

    /** Misrecognition: jump to the next stage right away, then keep timing. */
    failedTurn(id) {
      let s = sessions.get(id)
      if (!s) {
        s = { stage: 0, handle: null }
        sessions.set(id, s)
      }
      if (s.handle) {
        cancel(s.handle)
        s.handle = null
      }
      advance(id, 'misrecognition')
    },

    stage(id) {
      return sessions.get(id)?.stage ?? 0
    },

    isActive(id) {
      return sessions.has(id)
    },

    clearAll() {
      for (const s of sessions.values()) {
        if (s.handle) cancel(s.handle)
      }
      sessions.clear()
    },
  }
}

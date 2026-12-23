// Radio Haru — listener memory and promise store.
//
// Two small JSON files under data/:
//   memory.json   profiles keyed by caller id: language, traits, observations, summaries
//   promises.json one small promise per call ("금요일에 산책하기")
//   calls.json    recent call log shown on the ON AIR page (caller id masked)
//
// This is our own structured store (the equivalent of Twilio Conversation
// Memory's profiles / observations / summaries / traits). It is intentionally
// tiny and human-readable so the demo is inspectable, and every method is
// synchronous with atomic writes.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MAX_OBSERVATIONS = 20
const MAX_SUMMARIES = 10
const MAX_CALLS = 30

function readJson(file, fallback) {
  try {
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    /* corrupt file — use fallback */
  }
  return fallback
}

function writeJson(file, data) {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(data, null, 2))
  renameSync(tmp, file)
}

export function maskCaller(callerId) {
  const s = String(callerId || 'unknown')
  if (s.length <= 4) return '***'
  if (s.startsWith('+')) return `${s.slice(0, 2)}***${s.slice(-4)}`
  return `***${s.slice(-4)}`
}

export function createStore(dataDir) {
  mkdirSync(dataDir, { recursive: true })
  const files = {
    memory: join(dataDir, 'memory.json'),
    promises: join(dataDir, 'promises.json'),
    calls: join(dataDir, 'calls.json'),
  }

  let memoryCache = null
  let promisesCache = null
  let callsCache = null

  function loadMemory() {
    if (!memoryCache) memoryCache = readJson(files.memory, { profiles: {} })
    if (!memoryCache.profiles) memoryCache.profiles = {}
    return memoryCache
  }
  function saveMemory() {
    writeJson(files.memory, memoryCache)
  }
  function loadPromises() {
    if (!promisesCache) promisesCache = readJson(files.promises, { promises: [] })
    if (!promisesCache.promises) promisesCache.promises = []
    return promisesCache
  }
  function savePromises() {
    writeJson(files.promises, promisesCache)
  }
  function loadCalls() {
    if (!callsCache) callsCache = readJson(files.calls, { calls: [] })
    if (!callsCache.calls) callsCache.calls = []
    return callsCache
  }
  function saveCalls() {
    writeJson(files.calls, callsCache)
  }

  function ensureProfile(callerId) {
    const db = loadMemory()
    if (!db.profiles[callerId]) {
      db.profiles[callerId] = {
        callerId,
        language: 'ko',
        traits: {},
        observations: [],
        summaries: [],
        callCount: 0,
        createdAt: new Date().toISOString(),
        lastCallAt: null,
      }
    }
    return db.profiles[callerId]
  }

  return {
    dataDir,

    getMemory(callerId) {
      const p = ensureProfile(callerId)
      return JSON.parse(JSON.stringify(p))
    },

    /** Read-only lookup: returns null for an unknown caller without creating a profile. */
    peekMemory(callerId) {
      const db = loadMemory()
      const p = db.profiles[callerId]
      return p ? JSON.parse(JSON.stringify(p)) : null
    },

    setTrait(callerId, key, value) {
      const p = ensureProfile(callerId)
      p.traits[key] = value
      saveMemory()
      return p.traits
    },

    addObservation(callerId, text) {
      const clean = String(text || '').trim()
      if (!clean) return
      const p = ensureProfile(callerId)
      if (p.observations[p.observations.length - 1] === clean) return
      p.observations.push(clean)
      while (p.observations.length > MAX_OBSERVATIONS) p.observations.shift()
      saveMemory()
    },

    addSummary(callerId, text) {
      const clean = String(text || '').trim()
      if (!clean) return
      const p = ensureProfile(callerId)
      p.summaries.push(clean)
      while (p.summaries.length > MAX_SUMMARIES) p.summaries.shift()
      saveMemory()
    },

    touchCall(callerId) {
      const p = ensureProfile(callerId)
      p.lastCallAt = new Date().toISOString()
      saveMemory()
    },

    // ---- promises -------------------------------------------------------
    getOpenPromise(callerId) {
      const db = loadPromises()
      const open = db.promises.filter((p) => p.callerId === callerId && p.status === 'open')
      return open.length ? JSON.parse(JSON.stringify(open[open.length - 1])) : null
    },

    savePromise(callerId, { text, due_on = null }) {
      const clean = String(text || '').trim()
      if (!clean) return null
      const db = loadPromises()
      for (const p of db.promises) {
        if (p.callerId === callerId && p.status === 'open') p.status = 'superseded'
      }
      const row = {
        id: `p_${Date.now()}_${Math.floor(Math.random() * 1e4)}`,
        callerId,
        text: clean,
        due_on: due_on || null,
        status: 'open',
        created_at: new Date().toISOString(),
        asked_at: null,
      }
      db.promises.push(row)
      savePromises()
      return { ...row }
    },

    markPromiseAsked(id) {
      const db = loadPromises()
      const row = db.promises.find((p) => p.id === id)
      if (!row) return null
      row.asked_at = new Date().toISOString()
      savePromises()
      return { ...row }
    },

    resolvePromise(callerId) {
      const db = loadPromises()
      let changed = false
      for (const p of db.promises) {
        if (p.callerId === callerId && p.status === 'open') {
          p.status = 'done'
          changed = true
        }
      }
      if (changed) savePromises()
    },

    listPromises({ limit = 20, callerId = null } = {}) {
      const db = loadPromises()
      let rows = db.promises
      if (callerId) rows = rows.filter((p) => p.callerId === callerId)
      return rows.slice(-limit).reverse().map((p) => ({ ...p }))
    },

    // ---- calls ----------------------------------------------------------
    startCall(callerId) {
      const db = loadCalls()
      const row = {
        id: `c_${Date.now()}_${Math.floor(Math.random() * 1e4)}`,
        callerIdMasked: maskCaller(callerId),
        startedAt: new Date().toISOString(),
        endedAt: null,
        summary: '',
      }
      db.calls.push(row)
      while (db.calls.length > MAX_CALLS) db.calls.shift()
      saveCalls()
      const profile = ensureProfile(callerId)
      profile.callCount = (profile.callCount || 0) + 1
      profile.lastCallAt = new Date().toISOString()
      saveMemory()
      return { ...row, callNumber: profile.callCount }
    },

    endLatestCall(callerId, summary) {
      const db = loadCalls()
      for (let i = db.calls.length - 1; i >= 0; i--) {
        const c = db.calls[i]
        if (c.callerIdMasked === maskCaller(callerId) && !c.endedAt) {
          c.endedAt = new Date().toISOString()
          c.summary = summary || ''
          saveCalls()
          return { ...c }
        }
      }
      return null
    },

    // ---- ON AIR snapshot (demo page, redacted) --------------------------
    getOnAir({ limit = 6 } = {}) {
      const db = loadPromises()
      const calls = loadCalls()
      const promises = db.promises
        .slice(-limit)
        .reverse()
        .map((p) => ({
          text: p.text,
          due_on: p.due_on,
          status: p.status,
          created_at: p.created_at,
          asked_at: p.asked_at,
          caller: maskCaller(p.callerId),
        }))
      const recentCalls = calls.calls
        .slice(-limit)
        .reverse()
        .map((c) => ({
          caller: c.callerIdMasked,
          startedAt: c.startedAt,
          endedAt: c.endedAt,
          summary: c.summary,
        }))
      return { promises, calls: recentCalls, generatedAt: new Date().toISOString() }
    },

    _resetForTests() {
      memoryCache = null
      promisesCache = null
      callsCache = null
    },
  }
}

export function createClipStore(publicDir) {
  const manifestPath = join(publicDir, 'clips', 'manifest.json')
  let manifest = { clips: {} }
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch {
    manifest = { clips: {} }
  }
  const moods = Object.keys(manifest.clips || {})

  return {
    manifest,
    moods,
    pick(mood, lang = 'ko') {
      const key = manifest.clips?.[mood] && manifest.clips[mood].length ? mood : moods[0]
      if (!key) return null
      const list = manifest.clips[key]
      const clip = list[Math.floor(Math.random() * list.length)] || list[0]
      return {
        mood: key,
        title: clip.title,
        file: clip.file,
        dj_line: lang === 'en' ? clip.dj_line_en || clip.dj_line_ko : clip.dj_line_ko || clip.dj_line_en,
      }
    },
  }
}

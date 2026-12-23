// Radio Haru — per-utterance language detection (Korean ↔ English).
//
// Conversation Relay does not hand us an STT language tag on each prompt, so
// we read the transcript itself: count Hangul syllables/jamo against Latin
// letters (one Hangul syllable carries roughly the information of two Latin
// letters) and pick the dominant one. When an utterance carries no signal
// (numbers, punctuation, silence) we return `null` and the caller keeps the
// session's current language.
//
// This is what lets an English-speaking judge call the Korean line, say
// "Hello?", and hear Haru answer in English — and switch back the moment the
// caller speaks Korean again.

const HANGUL_SYLLABLE = /[\uac00-\ud7a3]/g
const HANGUL_JAMO = /[\u1100-\u11ff\u3130-\u318f]/g
const LATIN_LETTER = /[A-Za-z]/g

/**
 * Score how much of an utterance is Korean vs English.
 * @param {string} text
 * @returns {{
 *   lang: 'ko'|'en'|null,
 *   koScore: number, enScore: number,
 *   koShare: number, enShare: number,
 *   hangulSyllables: number, latinLetters: number
 * }}
 */
export function analyzeLanguage(text) {
  const s = String(text ?? '')
  const hangulSyllables = (s.match(HANGUL_SYLLABLE) || []).length
  const hangulJamo = (s.match(HANGUL_JAMO) || []).length
  const latinLetters = (s.match(LATIN_LETTER) || []).length

  const koScore = Math.round((hangulSyllables + hangulJamo * 0.5) * 100) / 100
  const enScore = Math.round((latinLetters / 2) * 100) / 100
  const total = koScore + enScore

  if (total < 1) {
    return { lang: null, koScore, enScore, koShare: 0, enShare: 0, hangulSyllables, latinLetters }
  }

  const koShare = koScore / total
  const enShare = enScore / total
  return {
    lang: koScore >= enScore ? 'ko' : 'en',
    koScore,
    enScore,
    koShare,
    enShare,
    hangulSyllables,
    latinLetters,
  }
}

/**
 * @param {string} text
 * @param {'ko'|'en'|null} [fallback]
 * @returns {'ko'|'en'|null}
 */
export function detectLanguage(text, fallback = null) {
  const a = analyzeLanguage(text)
  return a.lang || fallback
}

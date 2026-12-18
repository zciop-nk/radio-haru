// Radio Haru — silence & misrecognition classification and recovery copy.
// Rules mirror prompts/haru-persona.md §4 ("filler / backchannel detection").
import { RECOVERY, DTMF_ANSWERS } from './persona.mjs'

const FILLERS = new Set([
  '어', '음', '네', '응', '그', '뭐', '아', '저기', '있잖아',
  'uh', 'um', 'umm', 'mm', 'hmm', 'hm', 'er', 'ah', 'oh', 'ok', 'okay',
])

const CONFIRM_WORDS = new Set(['네', '예', '응', '맞아', '맞아요', '맞습니다', 'yes', 'yeah', 'yep', 'right'])

const VERB_ENDINGS = /(해요|어요|아요|여요|해여|입니다|습니다|ㅂ니다|다|요|까|죠|네요|군요|는데요|을게요|ㄹ게요|할게|갈게|볼게|먹을게)$/

export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\p{Emoji_Presentation}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function hangulSyllableCount(text) {
  return (text.match(/[\uac00-\ud7a3]/g) || []).length
}

/**
 * Classify a caller utterance.
 * @param {string} text
 * @param {{ expectingConfirm?: boolean, lastHaruText?: string }} [opts]
 * @returns {'empty'|'backchannel'|'too_short'|'unclear'|'confirm'|'ok'}
 */
export function classifyUtterance(text, opts = {}) {
  const n = normalize(text)
  if (!n) return 'empty'

  if (opts.expectingConfirm && CONFIRM_WORDS.has(n)) return 'confirm'

  if (FILLERS.has(n)) return 'backchannel'

  const latinWords = n.match(/[a-z]{2,}/g) || []
  const syllables = hangulSyllableCount(n)
  if (syllables < 2 && latinWords.every((w) => w.length < 3)) {
    return 'too_short'
  }
  if (syllables >= 1 && syllables < 2 && !VERB_ENDINGS.test(n) && latinWords.length === 0) {
    return 'too_short'
  }

  // Everything else is a real answer — however short.
  if (opts.lastHaruText) {
    const lastWords = normalize(opts.lastHaruText).split(' ')
    const lastWord = lastWords[lastWords.length - 1]
    if (lastWord && lastWord.length > 1 && n === lastWord) return 'unclear'
  }
  return 'ok'
}

export function isFailedTurn(classification) {
  return ['empty', 'backchannel', 'too_short', 'unclear'].includes(classification)
}

/**
 * Pick a keyword from what was partially captured (or the caller's last
 * utterance) for the Stage-2 paraphrase-and-confirm line.
 */
export function extractKeyword(text) {
  const n = normalize(text)
  if (!n) return ''
  // Drop fillers / discourse markers and take the longest meaningful word.
  const words = n
    .split(' ')
    .map((w) => w.replace(/^(어|음|그|저기|아|뭐|네|um|uh|so|like)$/i, ''))
    .filter(Boolean)
  if (words.length === 0) return ''
  const pick = words.reduce((a, b) => (b.length > a.length ? b : a), words[0])
  return pick.length >= 2 ? pick : ''
}

/**
 * @param {1|2|3|4} stage
 * @param {{ lang?: 'ko'|'en', keyword?: string, noKeyword?: boolean }} [opts]
 */
export function recoveryLine(stage, opts = {}) {
  const lang = opts.lang === 'en' ? 'en' : 'ko'
  const table = RECOVERY[lang]
  if (stage === 2) {
    if (!opts.keyword) return table[2.5]
    return table[2].replace('{keyword}', opts.keyword)
  }
  return table[stage] ?? table[1]
}

export function dtmfAnswer(digit, lang = 'ko') {
  const table = DTMF_ANSWERS[lang === 'en' ? 'en' : 'ko']
  return table[String(digit)] ?? ''
}

export function tokenizeText(text) {
  if (!text) return []
  // Keep whitespace attached so the Concatenated tokens reproduce the sentence.
  return String(text).match(/\S+\s*|\s+/g) || [String(text)]
}

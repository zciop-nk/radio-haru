import test from 'node:test'
import assert from 'node:assert/strict'
import {
  classifyUtterance,
  extractKeyword,
  isFailedTurn,
  recoveryLine,
  dtmfAnswer,
  tokenizeText,
} from '../server/recovery.mjs'
import { RECOVERY, DTMF_ANSWERS, HARU_SYSTEM_PROMPT, buildSystemPrompt } from '../server/persona.mjs'

test('filler / backchannel utterances are classified as failed turns', () => {
  for (const u of ['음', '어', '네', '그', '뭐', '저기', '있잖아', 'um', 'uh']) {
    assert.equal(classifyUtterance(u), 'backchannel', `expected backchannel for ${u}`)
  }
  assert.equal(isFailedTurn('backchannel'), true)
})

test('empty input and too-short fragments fail', () => {
  assert.equal(classifyUtterance(''), 'empty')
  assert.equal(classifyUtterance('   ...  '), 'empty')
  assert.equal(classifyUtterance('아'), 'backchannel')
  assert.equal(classifyUtterance('응'), 'backchannel')
  assert.equal(isFailedTurn('too_short'), true)
})

test('real answers pass, however short', () => {
  assert.equal(classifyUtterance('신나는 노래 틀어줘'), 'ok')
  assert.equal(classifyUtterance('금요일에 산책할게요'), 'ok')
  assert.equal(classifyUtterance('play something quiet'), 'ok')
})

test('"네" is a confirm when Haru is in Stage 2 paraphrase-and-confirm', () => {
  assert.equal(classifyUtterance('네', { expectingConfirm: true }), 'confirm')
  assert.equal(classifyUtterance('맞아요', { expectingConfirm: true }), 'confirm')
  assert.equal(classifyUtterance('네', { expectingConfirm: false }), 'backchannel')
})

test('verbatim repeat of Haru last word is unclear', () => {
  assert.equal(classifyUtterance('노래', { lastHaruText: '오늘은 어떤 노래' }), 'unclear')
})

test('extractKeyword drops fillers and returns longest meaningful word', () => {
  assert.equal(extractKeyword('음 산책'), '산책')
  assert.equal(extractKeyword('어... 그 저기'), '')
  assert.equal(extractKeyword(''), '')
  assert.equal(extractKeyword('금요일 산책'), '금요일')
})

test('recovery copy has all four stages in Korean and English', () => {
  for (const stage of [1, 3, 4]) {
    assert.ok(recoveryLine(stage, { lang: 'ko' }).length > 5)
    assert.ok(recoveryLine(stage, { lang: 'en' }).length > 5)
  }
  const st2 = recoveryLine(2, { lang: 'ko', keyword: '산책' })
  assert.match(st2, /산책/)
  assert.match(st2, /맞죠/)
  // Nothing captured -> never invent a keyword, say the short "놓쳤어요" line
  const st2b = recoveryLine(2, { lang: 'ko', keyword: '' })
  assert.equal(st2b, RECOVERY.ko[2.5])
  assert.match(st2b, /놓쳤어요/)
})

test('DTMF answers 1-3 exist and unknown digits give empty string', () => {
  for (const d of ['1', '2', '3']) {
    assert.ok(dtmfAnswer(d, 'ko').startsWith(`${d}번`))
    assert.ok(dtmfAnswer(d, 'en').length > 5)
  }
  assert.equal(dtmfAnswer('9', 'ko'), '')
  assert.equal(DTMF_ANSWERS.ko['1'], dtmfAnswer('1', 'ko'))
})

test('tokenizeText keeps whitespace so tokens rebuild the sentence', () => {
  const text = '여보세요, 하루예요. 오늘 밤은 좀 어떠세요?'
  const tokens = tokenizeText(text)
  assert.ok(tokens.length > 1)
  assert.equal(tokens.join(''), text)
})

test('system prompt fills memory, traits and saved promise', () => {
  assert.match(HARU_SYSTEM_PROMPT, /\{memory_context\}/)
  const built = buildSystemPrompt({
    memoryContext: 'Summary: Tuesday was rough',
    profileTraits: '{"language":"ko"}',
    savedPromise: '{"text":"금요일에 산책하기"}',
  })
  assert.match(built, /Tuesday was rough/)
  assert.match(built, /금요일에 산책하기/)
  assert.ok(!built.includes('{memory_context}'))
})

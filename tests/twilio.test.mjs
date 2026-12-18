import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeTwilioSignature,
  validateTwilioSignature,
  buildConversationRelayTwiml,
  buildSmsTwiml,
  parseFormBody,
} from '../server/twilio.mjs'

test('Twilio signature: valid signature passes, tampered params/url fail', () => {
  const token = 'test_auth_token_123'
  const url = 'https://haru.ngrok.app/twiml'
  const params = { From: '+15551234567', To: '+15557654321', CallSid: 'CA123' }
  const sig = computeTwilioSignature(token, url, params)

  assert.equal(validateTwilioSignature({ authToken: token, signature: sig, url, params }), true)
  assert.equal(validateTwilioSignature({ authToken: token, signature: sig, url, params: { ...params, From: '+15550000000' } }), false)
  assert.equal(validateTwilioSignature({ authToken: token, signature: sig, url: url + '?x=1', params }), false)
  assert.equal(validateTwilioSignature({ authToken: 'other', signature: sig, url, params }), false)
  assert.equal(validateTwilioSignature({ authToken: token, signature: '', url, params }), false)
  assert.equal(validateTwilioSignature({ authToken: '', signature: sig, url, params }), false)
})

test('TwiML opens Conversation Relay to the wss url with Haru settings', () => {
  const xml = buildConversationRelayTwiml({
    wsUrl: 'wss://haru.ngrok.app/ws',
    caller: '+15551234567',
    lang: 'ko',
    ttsProvider: 'ElevenLabs',
    voice: 'voice123',
    language: 'ko-KR',
    speechTimeout: '1800',
  })
  assert.match(xml, /<ConversationRelay url="wss:\/\/haru\.ngrok\.app\/ws"/)
  assert.match(xml, /language="ko-KR"/)
  assert.match(xml, /ttsProvider="ElevenLabs"/)
  assert.match(xml, /voice="voice123"/)
  assert.match(xml, /turnDetection="true"/)
  assert.match(xml, /speechTimeout="1800"/)
  assert.match(xml, /interruptible="any"/)
  assert.match(xml, /<Parameter name="caller" value="\+15551234567" \/>/)
  assert.match(xml, /<Parameter name="lang" value="ko" \/>/)
})

test('TwiML escapes XML-unsafe characters', () => {
  const xml = buildConversationRelayTwiml({ wsUrl: 'wss://x/ws?a=1&b=2', caller: '"><script>' })
  assert.ok(!xml.includes('<script>'))
  assert.match(xml, /&amp;b=2/)
  const sms = buildSmsTwiml('a & b < c')
  assert.match(sms, /a &amp; b &lt; c/)
})

test('parseFormBody turns Twilio urlencoded bodies into a plain object', () => {
  const params = parseFormBody('From=%2B15551234567&Body=hello+there&To=%2B15550000000')
  assert.equal(params.From, '+15551234567')
  assert.equal(params.Body, 'hello there')
})

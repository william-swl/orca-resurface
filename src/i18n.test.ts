import { assert, test } from 'orca/testing'
import { ago, MESSAGES, t } from './i18n'

test('English and Chinese define exactly the same keys', () => {
  assert.deepEqual(Object.keys(MESSAGES.zh).sort(), Object.keys(MESSAGES.en).sort())
})

test('placeholders match between languages', () => {
  const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort()
  for (const key of Object.keys(MESSAGES.en) as Array<keyof typeof MESSAGES.en>) {
    assert.deepEqual(names(MESSAGES.zh[key]), names(MESSAGES.en[key]), key)
  }
})

test('t fills params and picks singular or plural', () => {
  assert.equal(t('en', 'branchedFrom', { title: 'Fix', n: 3 }), 'Branched from “Fix” at round 3')
  assert.equal(t('zh', 'branchedFrom', { title: 'Fix', n: 3 }), '从「Fix」第 3 轮分出')
  assert.equal(t('en', 'sessionMeta', { count: 1, rounds: 1 }), '1 round')
  assert.equal(t('en', 'sessionMeta', { count: 6, rounds: 6 }), '6 rounds')
  assert.equal(t('zh', 'sessionMeta', { count: 6, rounds: 6 }), '共 6 轮')
})

test('ago rounds down to just now, minutes, hours, then days', () => {
  const now = Date.UTC(2026, 11, 22, 12)
  const before = (ms: number) => now - ms
  assert.equal(ago('en', before(59_999), now), 'just now')
  assert.equal(ago('en', before(60_000), now), '1 min ago')
  assert.equal(ago('en', before(59 * 60_000 + 59_999), now), '59 min ago')
  assert.equal(ago('en', before(3_600_000), now), '1 hr ago')
  assert.equal(ago('en', before(86_400_000), now), '1 day ago')
  assert.equal(ago('en', before(3 * 86_400_000), now), '3 days ago')
  assert.equal(ago('zh', before(22 * 60_000), now), '22 分钟前')
  assert.equal(ago('zh', before(86_400_000), now), '1 天前')
  // A clock that moved backwards never shows a negative time.
  assert.equal(ago('en', now + 5000, now), 'just now')
})

import { assert, test } from 'orca/testing'
import { MESSAGES, t } from './i18n'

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
  assert.equal(t('en', 'round', { n: 3 }), 'Round 3')
  assert.equal(t('zh', 'round', { n: 3 }), '第 3 轮')
  assert.equal(t('en', 'sessionMeta', { count: 1, rounds: 1, threads: 1 }), '1 round · 1 thread')
  assert.equal(t('en', 'sessionMeta', { count: 6, rounds: 6, threads: 2 }), '6 rounds · 2 threads')
  assert.equal(t('zh', 'envGit', { count: 2, branch: 'fix/notes' }), 'fix/notes · 2 个文件未提交')
})

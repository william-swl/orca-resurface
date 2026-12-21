import { assert, test } from 'orca/testing'
import { buildRoundPrompt, parseRoundJson, summarizeFold, summarizeRound } from './summarizer'
import type { ResurfaceSettings } from './types'

const OFF: ResurfaceSettings = {
  summarizerMode: 'off',
  cliTool: 'auto',
  apiBaseUrl: '',
  apiModel: 'gpt-4o-mini',
  minDurationSec: 10,
  language: 'en'
}

test('parses a round answer, clips fields and keeps the parent for later validation', () => {
  const parsed = parseRoundJson(
    'noise {"topic":"Fix notes","title":"Found the guard bug","ask":"why twice?","result":"no guard","parent":2} tail',
    'old topic'
  )
  assert.deepEqual(parsed, {
    topic: 'Fix notes',
    draft: { title: 'Found the guard bug', ask: 'why twice?', result: 'no guard', parent: 2 }
  })
  const long = parseRoundJson(JSON.stringify({ title: 'x'.repeat(100) }), 'keep')
  assert.equal(long?.draft.title.length, 40)
  assert.equal(long?.topic, 'keep')
})

test('rejects answers without a usable title', () => {
  assert.equal(parseRoundJson('not json', ''), null)
  assert.equal(parseRoundJson('{"title":"   "}', ''), null)
  assert.equal(parseRoundJson('[1,2]', ''), null)
})

test('the prompt lists earlier rounds by number so the AI can pick a parent', () => {
  const prompt = buildRoundPrompt({
    envKind: 'folder',
    workspaceName: 'deck',
    gitSnapshot: null,
    topic: 'Q3 deck',
    previous: [
      { n: 1, title: 'Clean the sheet' },
      { n: 2, title: 'Draft charts' }
    ],
    foldedSummary: null,
    terminalLines: ['> why did Q2 change?', 'because of the new definition'],
    settings: OFF
  })
  assert.match(prompt, /第 1 轮：Clean the sheet/)
  assert.match(prompt, /第 2 轮：Draft charts/)
  assert.match(prompt, /上一轮（2）/)
  assert.match(prompt, /why did Q2 change/)
})

test('mode off records a local round from the last terminal line; nothing else is called', async () => {
  const result = await summarizeRound({
    envKind: 'folder',
    workspaceName: 'deck',
    gitSnapshot: null,
    topic: '',
    previous: [],
    foldedSummary: null,
    terminalLines: ['', 'Running payment retry tests...', '32 passed'],
    settings: OFF
  })
  assert.equal(result?.provider, 'local')
  assert.equal(result?.draft.title, '32 passed')
  assert.equal(result?.topic, 'deck')
})

test('fold summary falls back to first and last titles when no AI answers', async () => {
  assert.equal(await summarizeFold(['A', 'B', 'C'], OFF, null), 'A … C')
  assert.equal(await summarizeFold(['Only'], OFF, null), 'Only')
})

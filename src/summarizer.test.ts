import { assert, test } from 'orca/testing'
import {
  briefly,
  buildCliInvocation,
  buildRoundPrompt,
  describeCliFailure,
  parseRoundJson,
  summarizeFold,
  summarizeRound
} from './summarizer'
import type { ResurfaceSettings } from './types'

const OFF: ResurfaceSettings = {
  summarizerMode: 'off',
  cliTool: 'auto',
  cliModel: '',
  cliEffort: 'default',
  proxyUrl: '',
  apiBaseUrl: '',
  apiModel: 'gpt-4o-mini',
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
    turn: { ask: 'why did Q2 change?', reply: 'because of the new definition' },
    settings: OFF
  })
  assert.match(prompt, /第 1 轮：Clean the sheet/)
  assert.match(prompt, /第 2 轮：Draft charts/)
  assert.match(prompt, /上一轮（2）/)
  assert.match(prompt, /why did Q2 change/)
  assert.match(prompt, /because of the new definition/)
})

test('mode off records the turn itself as a round; nothing else is called', async () => {
  const result = await summarizeRound({
    envKind: 'folder',
    workspaceName: 'deck',
    gitSnapshot: null,
    topic: '',
    previous: [],
    foldedSummary: null,
    turn: { ask: 'run the payment\n retry tests', reply: '32 passed' },
    settings: OFF
  })
  assert.equal(result.ok, true)
  assert.equal(result.ok && result.provider, 'local')
  assert.equal(result.ok && result.draft.title, 'run the payment retry tests')
  assert.equal(result.ok && result.draft.result, '32 passed')
  assert.equal(result.ok && result.topic, 'deck')
})

test('fold summary falls back to first and last titles when no AI answers', async () => {
  assert.equal(await summarizeFold(['A', 'B', 'C'], OFF, null), 'A … C')
  assert.equal(await summarizeFold(['Only'], OFF, null), 'Only')
})

test('CLI failures are described by what happened, not just "unavailable"', () => {
  assert.equal(describeCliFailure('claude', Object.assign(new Error('x'), { code: 'ENOENT' })), 'claude: command not found')
  assert.equal(
    describeCliFailure('claude', Object.assign(new Error('x'), { killed: true })),
    'claude: timed out after 35s'
  )
  // claude -p prints its API error on stdout and exits 1.
  const blocked = Object.assign(new Error('Command failed'), {
    code: 1,
    stdout: "API Error: Request blocked before it reached Anthropic's API (HTTP 403)\n\nsupported regions: https://anthropic.com\nextra line"
  })
  assert.equal(
    describeCliFailure('claude', blocked),
    "claude: API Error: Request blocked before it reached Anthropic's API (HTTP 403) supported regions: https://anthropic.com"
  )
  assert.equal(describeCliFailure('codex', new Error('')), 'codex: failed without output')
})

test('briefly keeps two lines and at most 200 characters', () => {
  assert.equal(briefly('\n a \n\n b \n c'), 'a b')
  assert.equal(briefly('x'.repeat(500)), `${'x'.repeat(199)}…`)
  assert.equal(briefly('x'.repeat(200)), 'x'.repeat(200))
})

test('an API-only mode without configuration says so instead of trying a CLI', async () => {
  const result = await summarizeRound({
    envKind: 'folder',
    workspaceName: 'deck',
    gitSnapshot: null,
    topic: '',
    previous: [],
    foldedSummary: null,
    turn: { ask: 'hello there', reply: '' },
    settings: { ...OFF, summarizerMode: 'api' }
  })
  assert.deepEqual(result, { ok: false, error: 'api: not configured (set the API base URL and key)' })
})

test('claude and codex get model, effort and no-persistence flags; gemini only the model', () => {
  const set = { ...OFF, cliModel: 'haiku', cliEffort: 'low' as const }
  const claude = buildCliInvocation('claude', 'P', set)
  assert.deepEqual(claude.args, ['-p', 'P', '--output-format', 'text', '--no-session-persistence', '--model', 'haiku', '--effort', 'low'])
  const codex = buildCliInvocation('codex', 'P', set)
  assert.deepEqual(codex.args, ['exec', '--ephemeral', '--skip-git-repo-check', '-m', 'haiku', '-c', 'model_reasoning_effort="low"', 'P'])
  assert.deepEqual(buildCliInvocation('gemini', 'P', set).args, ['-p', 'P', '-m', 'haiku'])
})

test('empty model and default effort pass nothing extra; no proxy leaves the env clean', () => {
  const claude = buildCliInvocation('claude', 'P', OFF)
  assert.deepEqual(claude.args, ['-p', 'P', '--output-format', 'text', '--no-session-persistence'])
  assert.deepEqual(claude.env, { NO_COLOR: '1' })
})

test('proxy URL is exported in both cases for the child process', () => {
  const env = buildCliInvocation('claude', 'P', { ...OFF, proxyUrl: 'http://127.0.0.1:7890' }).env
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) {
    assert.equal(env[key], 'http://127.0.0.1:7890')
  }
})

test('rejects option-like model names and malformed proxy URLs', () => {
  assert.throws(() => buildCliInvocation('claude', 'P', { ...OFF, cliModel: '--dangerous' }))
  assert.throws(() => buildCliInvocation('claude', 'P', { ...OFF, proxyUrl: 'not a url' }))
})

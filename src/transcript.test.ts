import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { orcaDataDir } from './orca-focus'
import {
  claudeTurnOfMessage,
  parseAntigravityTranscript,
  parseClaudeTranscript,
  parseCodexTranscript,
  readTurns,
  turnOfMessage
} from './transcript'

const j = (...entries: unknown[]) => entries.map((e) => JSON.stringify(e)).join('\n')

const CLAUDE = j(
  { type: 'user', message: { content: [{ type: 'text', text: 'why is Q2 down?' }] } },
  { type: 'assistant', message: { content: [{ type: 'text', text: 'checking' }] } },
  { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', content: 'rows' }] } },
  { type: 'assistant', message: { content: [{ type: 'text', text: 'The definition changed.' }] } },
  { type: 'user', isMeta: true, message: { content: 'skill preamble' } },
  { type: 'user', isSidechain: true, message: { content: 'subagent prompt' } },
  { type: 'user', isCompactSummary: true, message: { content: 'This session is being continued' } },
  { type: 'user', message: { content: '<system-reminder>noise</system-reminder>now chart it' } },
  { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } },
  'not json {'
)

test('claude: one turn per human prompt, reply is the last assistant text, noise is ignored', () => {
  assert.deepEqual(parseClaudeTranscript(CLAUDE), [
    { ask: 'why is Q2 down?', reply: 'The definition changed.' },
    { ask: 'now chart it', reply: 'Done.' }
  ])
})

test('claude: a prompt still being answered has an empty reply', () => {
  const text = j({ type: 'user', message: { content: 'hello' } })
  assert.deepEqual(parseClaudeTranscript(text), [{ ask: 'hello', reply: '' }])
})

test('codex: context wrappers are skipped; user and assistant messages pair up', () => {
  const text = j(
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n<cwd>/x</cwd>\n</environment_context>' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'init git' }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'shell' } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Initialized.' }] } }
  )
  assert.deepEqual(parseCodexTranscript(text), [{ ask: 'init git', reply: 'Initialized.' }])
})

test('readTurns finds the claude file by session id under any project folder', async () => {
  const home = await mkdtemp(join(tmpdir(), 'resurface-'))
  await mkdir(join(home, '.claude', 'projects', '-some-project'), { recursive: true })
  await writeFile(join(home, '.claude', 'projects', '-some-project', 'abc.jsonl'), CLAUDE)
  const found = await readTurns('claude', 'abc', home)
  assert.ok(found.ok && found.turns.length === 2)
  const missing = await readTurns('claude', 'zzz', home)
  assert.ok(!missing.ok && missing.error.includes('not found'))
})

test('readTurns explains unsupported agents and missing session ids', async () => {
  const none = await readTurns('claude', null)
  assert.ok(!none.ok)
  const other = await readTurns('gemini', 'abc')
  assert.ok(!other.ok && other.error.includes('not supported'))
})

test('readTurns finds a codex rollout by session id', async () => {
  const home = await mkdtemp(join(tmpdir(), 'resurface-'))
  const dir = join(home, '.codex', 'sessions', '2026', '12', '20')
  await mkdir(dir, { recursive: true })
  await writeFile(
    join(dir, 'rollout-2026-12-20T23-16-02-sess1.jsonl'),
    j({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] } })
  )
  const found = await readTurns('codex', 'sess1', home)
  assert.ok(found.ok && found.turns[0].ask === 'hi')
})

// Shaped like Orca 1.4.316's antigravity transcript_full.jsonl (fields trimmed).
const ANTIGRAVITY = j(
  { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\nwhich PDF tool?\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nlocal time\n</ADDITIONAL_METADATA>' },
  { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'run_command' }] },
  { step_index: 2, source: 'MODEL', type: 'GENERIC', content: 'Command output: ...' },
  { step_index: 3, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'Its own pipeline on pdfjs-dist.' },
  { step_index: 4, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', content: 'system note' },
  { step_index: 5, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\nany better one?\n</USER_REQUEST>' }
)

test('antigravity: the request text is the question, the last planner text the reply; tool output is ignored', () => {
  assert.deepEqual(parseAntigravityTranscript(ANTIGRAVITY), [
    { ask: 'which PDF tool?', reply: 'Its own pipeline on pdfjs-dist.' },
    { ask: 'any better one?', reply: '' }
  ])
})

test('readTurns finds an antigravity chat in Orca\'s folder, preferring the untruncated log', async () => {
  const home = await mkdtemp(join(tmpdir(), 'resurface-'))
  const logs = join(orcaDataDir(home), 'agy-sessions', 'acct', 'brain', 'agy-1', '.system_generated', 'logs')
  await mkdir(logs, { recursive: true })
  await writeFile(join(logs, 'transcript.jsonl'), j({ source: 'USER_EXPLICIT', type: 'USER_INPUT', content: 'truncated' }))
  await writeFile(join(logs, 'transcript_full.jsonl'), ANTIGRAVITY)
  const found = await readTurns('antigravity', 'agy-1', home)
  assert.ok(found.ok && found.turns[0].ask === 'which PDF tool?')
  const missing = await readTurns('antigravity', 'zzz', home)
  assert.ok(!missing.ok && missing.error.includes('not found'))
})

test('an unclosed injected tag in a huge prompt is handled quickly and keeps the text', () => {
  const huge = `real question <system-reminder>${'x'.repeat(2_000_000)}`
  const started = Date.now()
  const turns = parseClaudeTranscript(j({ type: 'user', message: { content: huge } }))
  assert.ok(Date.now() - started < 1000)
  assert.ok(turns[0].ask.startsWith('real question'))
})

const WITH_IDS = j(
  { type: 'user', message: { content: 'first' } },
  { type: 'assistant', message: { id: 'msg_a', content: [{ type: 'text', text: 'one' }] } },
  { type: 'user', message: { content: 'second' } },
  { type: 'assistant', message: { id: 'msg_b', content: [{ type: 'tool_use', name: 'Bash' }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', content: 'rows' }] } },
  { type: 'assistant', message: { id: 'msg_c', content: [{ type: 'text', text: 'two' }] } },
  { type: 'assistant', isSidechain: true, message: { id: 'msg_side', content: [{ type: 'text', text: 'x' }] } }
)

test('claude: a reply message id tells which turn (0-based) it answers', () => {
  assert.equal(claudeTurnOfMessage(WITH_IDS, 'msg_a'), 0)
  assert.equal(claudeTurnOfMessage(WITH_IDS, 'msg_b'), 1)
  assert.equal(claudeTurnOfMessage(WITH_IDS, 'msg_c'), 1)
  assert.equal(claudeTurnOfMessage(WITH_IDS, 'msg_side'), null)
  assert.equal(claudeTurnOfMessage(WITH_IDS, 'msg_none'), null)
})

test('turnOfMessage reads the claude file, and knows no other agent yet', async () => {
  const home = await mkdtemp(join(tmpdir(), 'resurface-tx-'))
  await mkdir(join(home, '.claude', 'projects', '-p'), { recursive: true })
  await writeFile(join(home, '.claude', 'projects', '-p', 'kid.jsonl'), WITH_IDS)
  assert.equal(await turnOfMessage('claude', 'kid', 'msg_c', home), 1)
  assert.equal(await turnOfMessage('claude', 'nobody', 'msg_c', home), null)
  assert.equal(await turnOfMessage('codex', 'kid', 'msg_c', home), null)
})

// Reads one agent session's own transcript file and splits it into turns (your prompt + the reply).
// Pure parsers plus a small file finder; the worker feeds the turns to the summarizer.
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { orcaDataDir } from './orca-focus'

export type Turn = { ask: string; reply: string }

const MAX_ASK = 1500
const MAX_REPLY = 3000

function clipText(text: string, max: number): string {
  const t = text.trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

const INJECTED_TAGS = ['system-reminder', 'pasted_content']

/** Drops injected harness blocks such as <system-reminder>…</system-reminder> (linear scan, no regex backtracking). */
function stripInjected(text: string): string {
  let out = text
  for (const tag of INJECTED_TAGS) {
    const open = `<${tag}`
    const close = `</${tag}`
    let from = 0
    for (;;) {
      const start = out.indexOf(open, from)
      if (start < 0) break
      const end = out.indexOf(close, start)
      if (end < 0) {
        from = start + open.length
        continue
      }
      const after = out.indexOf('>', end)
      out = out.slice(0, start) + (after < 0 ? '' : out.slice(after + 1))
      from = start
    }
  }
  return out.trim()
}

function parseJsonl(text: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const value = JSON.parse(line) as unknown
      if (value && typeof value === 'object') out.push(value as Record<string, unknown>)
    } catch {
      // A half-written last line is normal while the agent is writing.
    }
  }
  return out
}

function textOf(blocks: unknown, textType: string): string {
  if (typeof blocks === 'string') return blocks
  if (!Array.isArray(blocks)) return ''
  return blocks
    .map((b) => {
      const block = b as { type?: string; text?: string }
      return block && block.type === textType && typeof block.text === 'string' ? block.text : ''
    })
    .filter(Boolean)
    .join('\n')
}

/** Claude Code turns with the ids of the assistant messages answering each. A human prompt is a
 *  non-meta, non-sidechain `user` entry with text. */
function claudeTurns(text: string): Array<Turn & { ids: string[] }> {
  const turns: Array<Turn & { ids: string[] }> = []
  for (const entry of parseJsonl(text)) {
    const message = entry.message as { id?: unknown; content?: unknown } | undefined
    if (entry.type === 'user') {
      if (entry.isMeta || entry.isSidechain || entry.isCompactSummary) continue
      const ask = stripInjected(textOf(message?.content, 'text'))
      if (ask) turns.push({ ask: clipText(ask, MAX_ASK), reply: '', ids: [] })
    } else if (entry.type === 'assistant' && !entry.isSidechain && turns.length > 0) {
      const turn = turns[turns.length - 1]
      if (typeof message?.id === 'string') turn.ids.push(message.id)
      const reply = textOf(message?.content, 'text').trim()
      if (reply) turn.reply = clipText(reply, MAX_REPLY)
    }
  }
  return turns
}

export function parseClaudeTranscript(text: string): Turn[] {
  return claudeTurns(text).map(({ ask, reply }) => ({ ask, reply }))
}

/** Which turn (0-based) the assistant message `messageId` answers, or null when it is not there. */
export function claudeTurnOfMessage(text: string, messageId: string): number | null {
  const index = claudeTurns(text).findIndex((t) => t.ids.includes(messageId))
  return index >= 0 ? index : null
}

/** A Codex rollout: user/assistant `message` response items; context wrappers start with a tag. */
export function parseCodexTranscript(text: string): Turn[] {
  const turns: Turn[] = []
  for (const entry of parseJsonl(text)) {
    const payload = entry.payload as { type?: string; role?: string; content?: unknown } | undefined
    if (entry.type !== 'response_item' || payload?.type !== 'message') continue
    if (payload.role === 'user') {
      const ask = stripInjected(textOf(payload.content, 'input_text'))
      if (ask && !/^<[a-z_]+>/.test(ask)) turns.push({ ask: clipText(ask, MAX_ASK), reply: '' })
    } else if (payload.role === 'assistant' && turns.length > 0) {
      const reply = textOf(payload.content, 'output_text').trim()
      if (reply) turns[turns.length - 1].reply = clipText(reply, MAX_REPLY)
    }
  }
  return turns
}

/** An Antigravity log (Orca chat): `USER_INPUT` steps the person typed, the text inside <USER_REQUEST>;
 *  `PLANNER_RESPONSE` steps with text are the replies, the last one answering the turn. */
export function parseAntigravityTranscript(text: string): Turn[] {
  const turns: Turn[] = []
  for (const entry of parseJsonl(text)) {
    const content = typeof entry.content === 'string' ? entry.content : ''
    if (entry.type === 'USER_INPUT' && entry.source === 'USER_EXPLICIT') {
      const open = content.indexOf('<USER_REQUEST>')
      const close = content.indexOf('</USER_REQUEST>')
      const request = open >= 0 && close > open ? content.slice(open + '<USER_REQUEST>'.length, close) : content
      const ask = stripInjected(request)
      if (ask) turns.push({ ask: clipText(ask, MAX_ASK), reply: '' })
    } else if (entry.type === 'PLANNER_RESPONSE' && content.trim() && turns.length > 0) {
      turns[turns.length - 1].reply = clipText(content, MAX_REPLY)
    }
  }
  return turns
}

async function findClaudeFile(sessionId: string, home: string): Promise<string | null> {
  const root = join(home, '.claude', 'projects')
  for (const dir of await readdir(root).catch(() => [] as string[])) {
    const file = join(root, dir, `${sessionId}.jsonl`)
    const found = await readFile(file, 'utf8').then(() => true, () => false)
    if (found) return file
  }
  return null
}

async function findCodexFile(sessionId: string, home: string): Promise<string | null> {
  const walk = async (dir: string, depth: number): Promise<string | null> => {
    for (const name of (await readdir(dir).catch(() => [] as string[])).sort().reverse()) {
      const path = join(dir, name)
      if (depth === 3) {
        if (name.endsWith('.jsonl') && name.includes(sessionId)) return path
      } else {
        const hit = await walk(path, depth + 1)
        if (hit) return hit
      }
    }
    return null
  }
  return walk(join(home, '.codex', 'sessions'), 0)
}

/** Orca keeps each Antigravity chat under `agy-sessions/<account>/brain/<session>/`; the full log has untruncated text. */
async function findAntigravityFile(sessionId: string, home: string): Promise<string | null> {
  const root = join(orcaDataDir(home), 'agy-sessions')
  for (const account of await readdir(root).catch(() => [] as string[])) {
    const logs = join(root, account, 'brain', sessionId, '.system_generated', 'logs')
    for (const name of ['transcript_full.jsonl', 'transcript.jsonl']) {
      const file = join(logs, name)
      if (await readFile(file, 'utf8').then(() => true, () => false)) return file
    }
  }
  return null
}

const READERS: Record<string, { find: (id: string, home: string) => Promise<string | null>; parse: (text: string) => Turn[] }> = {
  claude: { find: findClaudeFile, parse: parseClaudeTranscript },
  codex: { find: findCodexFile, parse: parseCodexTranscript },
  antigravity: { find: findAntigravityFile, parse: parseAntigravityTranscript }
}

/** Turns of one session, or why they cannot be read. `home` is injectable for tests. */
export async function readTurns(
  agent: string | null,
  sessionId: string | null,
  home: string = homedir()
): Promise<{ ok: true; turns: Turn[] } | { ok: false; error: string }> {
  if (!sessionId) return { ok: false, error: 'no session id for this agent yet' }
  const reader = agent ? READERS[agent] : undefined
  if (!agent || !reader) {
    return { ok: false, error: `reading ${agent ?? 'this agent'}'s transcript is not supported` }
  }
  const file = await reader.find(sessionId, home)
  if (!file) return { ok: false, error: `${agent} transcript for session ${sessionId} not found` }
  return { ok: true, turns: reader.parse(await readFile(file, 'utf8')) }
}

/** Which turn of a session the reply message `messageId` belongs to. Only Claude transcripts carry
 *  message ids Orca refers to; anything else, or a message not found, is null. */
export async function turnOfMessage(
  agent: string | null,
  sessionId: string,
  messageId: string,
  home: string = homedir()
): Promise<number | null> {
  if (agent !== 'claude') return null
  const file = await findClaudeFile(sessionId, home)
  return file ? claudeTurnOfMessage(await readFile(file, 'utf8'), messageId) : null
}

// Reads one agent session's own transcript file and splits it into turns (your prompt + the reply).
// Pure parsers plus a small file finder; the worker feeds the turns to the summarizer.
import { readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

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

/** A Claude Code transcript: a human prompt is a non-meta, non-sidechain `user` entry with text. */
export function parseClaudeTranscript(text: string): Turn[] {
  const turns: Turn[] = []
  for (const entry of parseJsonl(text)) {
    const message = entry.message as { content?: unknown } | undefined
    if (entry.type === 'user') {
      if (entry.isMeta || entry.isSidechain || entry.isCompactSummary) continue
      const ask = stripInjected(textOf(message?.content, 'text'))
      if (ask) turns.push({ ask: clipText(ask, MAX_ASK), reply: '' })
    } else if (entry.type === 'assistant' && !entry.isSidechain && turns.length > 0) {
      const reply = textOf(message?.content, 'text').trim()
      if (reply) turns[turns.length - 1].reply = clipText(reply, MAX_REPLY)
    }
  }
  return turns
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

/** Turns of one session, or why they cannot be read. `home` is injectable for tests. */
export async function readTurns(
  agent: string | null,
  sessionId: string | null,
  home: string = homedir()
): Promise<{ ok: true; turns: Turn[] } | { ok: false; error: string }> {
  if (!sessionId) return { ok: false, error: 'no session id for this agent yet' }
  if (agent !== 'claude' && agent !== 'codex') {
    return { ok: false, error: `reading ${agent ?? 'this agent'}'s transcript is not supported` }
  }
  const file =
    agent === 'claude' ? await findClaudeFile(sessionId, home) : await findCodexFile(sessionId, home)
  if (!file) return { ok: false, error: `${agent} transcript for session ${sessionId} not found` }
  const text = await readFile(file, 'utf8')
  return { ok: true, turns: agent === 'claude' ? parseClaudeTranscript(text) : parseCodexTranscript(text) }
}

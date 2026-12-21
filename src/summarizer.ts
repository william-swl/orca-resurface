import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stripAnsi } from './context-probe'
import type { RoundDraft } from './timeline'
import type { CliToolChoice, EnvKind, GitSnapshot, ResurfaceSettings } from './types'

const execFileAsync = promisify(execFile)

export type RoundInput = {
  envKind: EnvKind
  workspaceName: string
  gitSnapshot: GitSnapshot | null
  topic: string
  /** Visible earlier rounds, oldest first. The AI picks the parent from these numbers. */
  previous: Array<{ n: number; title: string }>
  foldedSummary: string | null
  terminalLines: string[]
  durationSec?: number
  settings: ResurfaceSettings
  apiKey?: string | null
}

export type RoundResult = {
  draft: RoundDraft
  topic: string
  provider: string
}

const MAX_TITLE = 40
const MAX_ASK = 120
const MAX_RESULT = 160
const MAX_TOPIC = 60

function clip(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function buildRoundPrompt(input: RoundInput): string {
  const tail = stripAnsi(input.terminalLines.slice(-200).join('\n')).slice(-8000)
  const env =
    input.envKind === 'git'
      ? `环境：Git 仓库，当前快照 ${JSON.stringify(input.gitSnapshot)}`
      : '环境：日常任务文件夹'
  const earlier = [
    input.foldedSummary ? `（更早的轮次已折叠：${input.foldedSummary}）` : '',
    ...input.previous.map((r) => `第 ${r.n} 轮：${r.title}`)
  ]
    .filter(Boolean)
    .join('\n')
  const last = input.previous.at(-1)?.n

  return [
    '你是 Orca 插件 Resurface 的后台记录器。用户同时开着多个 Agent 会话，隔一段时间回来，需要靠你的记录想起这个会话一路做了什么。',
    '你要记录的是用户的心智：这一轮问了什么、得到什么，以及它是接着哪一轮在聊。极度克制，说人话；语言跟随对话（中文对话用中文）。',
    '',
    `工作区：${input.workspaceName}`,
    env,
    typeof input.durationSec === 'number' ? `本轮耗时约 ${input.durationSec} 秒。` : '',
    input.topic ? `当前会话主题：${input.topic}` : '这是该会话第一次记录。',
    '',
    '此前各轮的一句话记录：',
    earlier || '（无）',
    '',
    '终端最近内容（最后一轮在末尾；用户的提问通常是以提示符开头的行）：',
    '```',
    tail || '(暂无终端输出)',
    '```',
    '',
    '只输出一个 JSON 对象，不要任何解释：',
    '{',
    '  "topic": "整个会话在做什么，1 句话（不超过30字）；方向没变就保持原样",',
    '  "title": "这一轮的一句话标题（不超过20字），像时间线上的路标",',
    '  "ask": "用户这一轮问了什么，转述其意图（不超过50字）",',
    '  "result": "这一轮得出什么结论或做了什么（不超过70字）",',
    last === undefined
      ? '  "parent": null'
      : `  "parent": 本轮接着哪一轮的编号（整数）。绝大多数情况是上一轮（${last}）；只有用户明显回头追问更早的某一轮的问题时，才填那一轮的编号`,
    '}'
  ]
    .filter((line) => line !== '')
    .join('\n')
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const tryParse = (text: string): Record<string, unknown> | null => {
    try {
      const value = JSON.parse(text) as unknown
      return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }
  const direct = tryParse(trimmed)
  if (direct) return direct
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  return start >= 0 && end > start ? tryParse(trimmed.slice(start, end + 1)) : null
}

/** Parses the model's answer. Returns null unless it has a usable title. */
export function parseRoundJson(
  text: string,
  fallbackTopic: string
): { draft: RoundDraft; topic: string } | null {
  const obj = extractJsonObject(text)
  if (!obj) return null
  const title = clip(obj.title, MAX_TITLE)
  if (!title) return null
  return {
    topic: clip(obj.topic, MAX_TOPIC) || fallbackTopic,
    draft: {
      title,
      ask: clip(obj.ask, MAX_ASK),
      result: clip(obj.result, MAX_RESULT),
      parent: obj.parent
    }
  }
}

export type ModelAnswer = { text: string; provider: string }
/** Either an answer, or why there was none (shown to the person, so keep it short and real). */
export type ModelResult = ({ ok: true } & ModelAnswer) | { ok: false; error: string }

const CLI_TIMEOUT_MS = 35000

/** First two non-empty lines, one line of at most 200 characters. */
export function briefly(text: string): string {
  const line = stripAnsi(text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ')
  return line.length > 200 ? `${line.slice(0, 199)}…` : line
}

type ExecError = Error & { code?: string | number; killed?: boolean; stdout?: string; stderr?: string }

/** Turns a failed CLI run into a message that says what actually went wrong. */
export function describeCliFailure(cli: string, err: unknown): string {
  const e = err as ExecError
  if (e?.code === 'ENOENT') return `${cli}: command not found`
  if (e?.killed) return `${cli}: timed out after ${CLI_TIMEOUT_MS / 1000}s`
  const detail = briefly(String(e?.stdout || e?.stderr || e?.message || ''))
  return `${cli}: ${detail || 'failed without output'}`
}

async function callOpenAiCompatible(
  prompt: string,
  baseUrl: string,
  model: string,
  apiKey: string
): Promise<ModelResult> {
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model || 'gpt-4o-mini',
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: 'Return strictly valid JSON with no markdown fences or commentary.'
          },
          { role: 'user', content: prompt }
        ]
      }),
      signal: controller.signal
    })
    if (!res.ok) return { ok: false, error: `api: HTTP ${res.status}` }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const content = data.choices?.[0]?.message?.content
    if (!content) return { ok: false, error: 'api: empty answer' }
    return { ok: true, text: content, provider: `api:${model || 'custom'}` }
  } catch (err) {
    return { ok: false, error: `api: ${briefly(err instanceof Error ? err.message : String(err))}` }
  } finally {
    clearTimeout(timer)
  }
}

type CliName = Exclude<CliToolChoice, 'auto'>

const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/

/** Command line and environment for one headless summarizer run. Pure, so it is unit-tested. */
export function buildCliInvocation(
  cli: CliName,
  prompt: string,
  settings: Pick<ResurfaceSettings, 'cliModel' | 'cliEffort' | 'proxyUrl'>
): { bin: string; args: string[]; env: Record<string, string> } {
  const model = settings.cliModel.trim()
  if (model && !MODEL_NAME.test(model)) throw new Error(`invalid model name "${model}"`)
  const effort = settings.cliEffort === 'default' ? null : settings.cliEffort
  const env: Record<string, string> = { NO_COLOR: '1' }
  const proxy = settings.proxyUrl.trim()
  if (proxy) {
    try {
      new URL(proxy)
    } catch {
      throw new Error(`invalid proxy URL "${proxy}"`)
    }
    for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) {
      env[key] = proxy
    }
  }
  const args: string[] = []
  if (cli === 'claude') {
    args.push('-p', prompt, '--output-format', 'text', '--no-session-persistence')
    if (model) args.push('--model', model)
    if (effort) args.push('--effort', effort)
  } else if (cli === 'codex') {
    args.push('exec', '--ephemeral', '--skip-git-repo-check')
    if (model) args.push('-m', model)
    if (effort) args.push('-c', `model_reasoning_effort="${effort}"`)
    args.push(prompt)
  } else {
    args.push('-p', prompt)
    if (model) args.push('-m', model)
  }
  return { bin: cli, args, env }
}

async function runLocalCli(
  cli: CliName,
  prompt: string,
  settings: ResurfaceSettings
): Promise<ModelResult> {
  try {
    const spec = buildCliInvocation(cli, prompt, settings)
    const pending = execFileAsync(spec.bin, spec.args, {
      timeout: CLI_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, ...spec.env }
    })
    // An open stdin makes codex wait for more input and claude stall for 3s.
    pending.child.stdin?.end()
    const { stdout } = await pending
    const out = stdout.trim()
    if (!out) return { ok: false, error: `${cli}: empty answer` }
    return { ok: true, text: out, provider: `cli:${cli}` }
  } catch (err) {
    return { ok: false, error: describeCliFailure(cli, err) }
  }
}

async function callCliCascade(prompt: string, settings: ResurfaceSettings): Promise<ModelResult> {
  const choice = settings.cliTool
  const order: CliName[] = choice === 'auto' ? ['claude', 'gemini', 'codex'] : [choice]
  const failures: string[] = []
  for (const cli of order) {
    const result = await runLocalCli(cli, prompt, settings)
    if (result.ok) return result
    failures.push(result.error)
  }
  // A tool that is not installed says little; prefer the first one that actually ran and failed.
  const real = failures.find((f) => !f.endsWith('command not found'))
  return {
    ok: false,
    error: real ?? `no CLI found (tried ${order.join(', ')})`
  }
}

/** Tries the configured API, then the local CLIs. */
export async function callModel(
  prompt: string,
  settings: ResurfaceSettings,
  apiKey: string | null | undefined
): Promise<ModelResult> {
  const mode = settings.summarizerMode
  if (mode === 'off') return { ok: false, error: 'summarizer is off' }
  const errors: string[] = []
  const hasApi = Boolean(settings.apiBaseUrl.trim() && apiKey)
  if (mode === 'api' || (mode === 'auto' && hasApi)) {
    if (!hasApi) {
      errors.push('api: not configured (set the API base URL and key)')
    } else {
      const result = await callOpenAiCompatible(prompt, settings.apiBaseUrl, settings.apiModel, apiKey as string)
      if (result.ok) return result
      errors.push(result.error)
    }
  }
  if (mode === 'cli' || mode === 'auto') {
    const result = await callCliCascade(prompt, settings)
    if (result.ok) return result
    errors.push(result.error)
  }
  return { ok: false, error: errors.join('; ') }
}

/** Last readable terminal line, used when no AI summarizer is wanted (mode `off`). */
function localRound(input: RoundInput): RoundResult {
  const lines = stripAnsi(input.terminalLines.slice(-30).join('\n'))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 4)
  const last = lines.at(-1) ?? input.workspaceName
  return {
    topic: input.topic || input.workspaceName,
    provider: 'local',
    draft: { title: last.slice(0, MAX_TITLE), ask: '', result: last.slice(0, MAX_RESULT) }
  }
}

/**
 * Summarizes the turn that just finished into a round.
 * When the AI was wanted but failed, returns why, so the caller can keep the turn pending and show
 * the reason; mode `off` always yields a local round.
 */
export async function summarizeRound(
  input: RoundInput
): Promise<({ ok: true } & RoundResult) | { ok: false; error: string }> {
  if (input.settings.summarizerMode === 'off') return { ok: true, ...localRound(input) }
  const answer = await callModel(buildRoundPrompt(input), input.settings, input.apiKey)
  if (!answer.ok) return answer
  const parsed = parseRoundJson(answer.text, input.topic)
  if (!parsed) {
    return { ok: false, error: `${answer.provider}: unreadable answer: ${briefly(answer.text)}` }
  }
  return { ok: true, ...parsed, provider: answer.provider }
}

/** One line for rounds that just got folded; falls back to the first and last titles. */
export async function summarizeFold(
  titles: string[],
  settings: ResurfaceSettings,
  apiKey: string | null | undefined
): Promise<string> {
  const fallback =
    titles.length <= 1 ? (titles[0] ?? '') : `${titles[0]} … ${titles[titles.length - 1]}`
  const prompt = [
    '下面是一个 Agent 会话中较早几轮的一句话记录。请用一句话（不超过30字）概括这一段做了什么，语言与记录一致。',
    '只输出这句话本身，不要引号和解释。',
    ...titles.map((t, i) => `${i + 1}. ${t}`)
  ].join('\n')
  const answer = await callModel(prompt, settings, apiKey)
  const line = answer.ok ? clip(answer.text.split('\n')[0], MAX_TITLE + 20) : ''
  return line || fallback
}

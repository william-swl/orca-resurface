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

async function callOpenAiCompatible(
  prompt: string,
  baseUrl: string,
  model: string,
  apiKey: string
): Promise<{ text: string; provider: string } | null> {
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
    if (!res.ok) return null
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const content = data.choices?.[0]?.message?.content
    if (!content) return null
    return { text: content, provider: `api:${model || 'custom'}` }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function runLocalCli(
  cli: Exclude<CliToolChoice, 'auto'>,
  prompt: string
): Promise<{ text: string; provider: string } | null> {
  const commands: Record<Exclude<CliToolChoice, 'auto'>, { bin: string; args: string[] }> = {
    claude: { bin: 'claude', args: ['-p', prompt, '--output-format', 'text'] },
    gemini: { bin: 'gemini', args: ['-p', prompt] },
    codex: { bin: 'codex', args: ['exec', prompt] }
  }
  const spec = commands[cli]
  try {
    const { stdout } = await execFileAsync(spec.bin, spec.args, {
      timeout: 35000,
      maxBuffer: 1024 * 1024,
      env: { ...process.env, NO_COLOR: '1' }
    })
    const out = stdout.trim()
    if (!out) return null
    return { text: out, provider: `cli:${cli}` }
  } catch {
    return null
  }
}

async function callCliCascade(
  choice: CliToolChoice,
  prompt: string
): Promise<{ text: string; provider: string } | null> {
  const order: Array<Exclude<CliToolChoice, 'auto'>> =
    choice === 'auto' ? ['claude', 'gemini', 'codex'] : [choice]
  for (const cli of order) {
    const result = await runLocalCli(cli, prompt)
    if (result) return result
  }
  return null
}

export type ModelAnswer = { text: string; provider: string }

/** Tries the configured API, then the local CLIs. Null when summarizing is off or nothing answered. */
export async function callModel(
  prompt: string,
  settings: ResurfaceSettings,
  apiKey: string | null | undefined
): Promise<ModelAnswer | null> {
  const mode = settings.summarizerMode
  if (mode === 'off') return null
  let answer: ModelAnswer | null = null
  const hasApi = Boolean(settings.apiBaseUrl.trim() && apiKey)
  if (hasApi && (mode === 'api' || mode === 'auto')) {
    answer = await callOpenAiCompatible(prompt, settings.apiBaseUrl, settings.apiModel, apiKey as string)
  }
  if (!answer && (mode === 'cli' || mode === 'auto')) {
    answer = await callCliCascade(settings.cliTool, prompt)
  }
  return answer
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
 * Returns null when the AI was wanted but unavailable or unparseable, so the caller can keep the
 * turn pending and let the person retry; mode `off` always yields a local round.
 */
export async function summarizeRound(input: RoundInput): Promise<RoundResult | null> {
  if (input.settings.summarizerMode === 'off') return localRound(input)
  const answer = await callModel(buildRoundPrompt(input), input.settings, input.apiKey)
  if (!answer) return null
  const parsed = parseRoundJson(answer.text, input.topic)
  if (!parsed) return null
  return { ...parsed, provider: answer.provider }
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
  const line = answer ? clip(answer.text.split('\n')[0], MAX_TITLE + 20) : ''
  return line || fallback
}

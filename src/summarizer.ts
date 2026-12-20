import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stripAnsi } from './context-probe'
import type {
  AiBrief,
  ArtifactItem,
  CliToolChoice,
  EnvKind,
  GitSnapshot,
  NextStep,
  ResurfaceSettings
} from './types'

const execFileAsync = promisify(execFile)

export type SummarizeInput = {
  envKind: EnvKind
  workspaceName: string
  previousBrief: AiBrief | null
  terminalLines: string[]
  gitSnapshot: GitSnapshot | null
  recentFiles: ArtifactItem[]
  durationSec?: number
  settings: ResurfaceSettings
  apiKey?: string | null
}

type RawSummaryJson = {
  goal?: string
  lastProgress?: string
  gitNote?: string
  artifacts?: Array<{ path?: string; name?: string; role?: 'input' | 'output'; kind?: string }>
  nextSteps?: Array<{ label?: string; prompt?: string }>
  milestoneSummary?: string
}

function buildPrompt(input: SummarizeInput): string {
  const cleanedTail = stripAnsi(input.terminalLines.slice(-160).join('\n')).slice(-7000)

  const envContext =
    input.envKind === 'git'
      ? `环境类型：Git 代码仓（重点关注版本、分支、未提交改动、commit/push、测试与 PR 状态）。\n当前 Git 快照：${JSON.stringify(input.gitSnapshot)}`
      : `环境类型：日常任务文件夹（重点关注输入材料、生成的图片/PPT/代码/交付报告及其路径）。\n最近变动文件：${JSON.stringify(input.recentFiles.map((f) => ({ path: f.path, kind: f.kind })))}`

  const prevContext = input.previousBrief
    ? `上一次的速览状态（请在其基础上做增量更新，保持 goal 稳定，除非任务方向发生明显变化）：\n${JSON.stringify({
        goal: input.previousBrief.goal,
        lastProgress: input.previousBrief.lastProgress,
        roundCount: input.previousBrief.roundCount
      })}`
    : '这是该会话的首次速览总结。'

  const durationHint =
    typeof input.durationSec === 'number' && input.durationSec > 0
      ? `本轮任务耗时约 ${input.durationSec} 秒。`
      : ''

  return [
    '你是 Orca 插件 Resurface 的后台速览生成器。',
    '你的目标是让一个完全忘记当前会话的人，切回这个标签页时能在 2 秒内看懂现状并知道下一步该干什么。',
    '要求：极度克制、高层抽象、说人话、不要写长文或堆砌细节。使用简洁中文（除非对话全是英文）。',
    '',
    `工作区：${input.workspaceName}`,
    envContext,
    durationHint,
    prevContext,
    '',
    '最近终端对话片段：',
    '```',
    cleanedTail || '(暂无终端输出)',
    '```',
    '',
    '请严格只输出一个 JSON 对象，不要包含任何解释或多余文字，字段如下：',
    '{',
    '  "goal": "1句话概括整个会话的目标（不超过35字）",',
    '  "lastProgress": "1~2句话说明上一轮干了什么、停在哪里或得出什么结论（不超过70字）",',
    input.envKind === 'git'
      ? '  "gitNote": "1句话补充版本/提交/测试/推送状态（不超过45字）",'
      : '  "artifacts": [{"path": "相对路径或文件名", "name": "显示名", "role": "input 或 output", "kind": "PPT/图片/报告/脚本/原始材料"}],',
    '  "nextSteps": [',
    '    {"label": "简短的下一步动作（不超过25字）", "prompt": "可直接发给当前 Agent 的具体指令"}',
    '  ],',
    '  "milestoneSummary": "1句极短的本轮里程碑记录（不超过30字）"',
    '}',
    '注意：nextSteps 只给 1 到 2 条最具体可执行的建议。'
  ]
    .filter(Boolean)
    .join('\n')
}

function extractJsonObject(raw: string): RawSummaryJson | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed) as RawSummaryJson
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as RawSummaryJson
      } catch {
        return null
      }
    }
    return null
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

function buildFallbackBrief(input: SummarizeInput, provider = 'local-fallback'): AiBrief {
  const prev = input.previousBrief
  const now = Date.now()
  const roundCount = (prev?.roundCount ?? 0) + 1

  const tailLines = stripAnsi(input.terminalLines.slice(-20).join('\n'))
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 4)
  const lastMeaningful = tailLines.at(-1)?.slice(0, 80)

  const goal =
    prev?.goal ||
    (input.envKind === 'git'
      ? `在 ${input.workspaceName}（${input.gitSnapshot?.branch || '当前分支'}）推进开发任务`
      : `在 ${input.workspaceName} 处理日常任务与交付物`)

  const lastProgress =
    lastMeaningful ||
    (input.envKind === 'git' && input.gitSnapshot
      ? `当前分支 ${input.gitSnapshot.branch}，有 ${input.gitSnapshot.dirtyCount} 个未提交改动。`
      : `已扫描到 ${input.recentFiles.length} 个近期变动文件。`)

  const nextSteps: NextStep[] =
    input.envKind === 'git'
      ? [
          {
            label: '查看当前未提交改动并整理 commit',
            prompt: '请总结当前工作区的 git diff，确认无误后帮我准备 commit message。'
          }
        ]
      : [
          {
            label: '核对最新产出物并确认下一步',
            prompt: '请帮我总结目前已经产出的文件清单，并列出还缺哪些内容需要补充。'
          }
        ]

  const milestones = [
    {
      round: roundCount,
      summary: lastProgress.slice(0, 40),
      at: now,
      ...(typeof input.durationSec === 'number' ? { durationSec: input.durationSec } : {})
    },
    ...(prev?.milestones ?? [])
  ].slice(0, 8)

  return {
    goal,
    lastProgress,
    ...(input.envKind === 'git' && input.gitSnapshot
      ? { gitNote: `最近提交：${input.gitSnapshot.lastCommit}` }
      : {}),
    artifacts: input.recentFiles,
    nextSteps,
    milestones,
    roundCount,
    ...(typeof input.durationSec === 'number' ? { lastDurationSec: input.durationSec } : {}),
    updatedAt: now,
    provider
  }
}

export async function generateRollingBrief(input: SummarizeInput): Promise<AiBrief> {
  const mode = input.settings.summarizerMode
  if (mode === 'off') {
    return buildFallbackBrief(input, 'local-only')
  }

  const prompt = buildPrompt(input)
  let rawResult: { text: string; provider: string } | null = null

  const hasApiConfig = Boolean(input.settings.apiBaseUrl.trim() && input.apiKey)

  if (mode === 'api' || (mode === 'auto' && hasApiConfig)) {
    if (hasApiConfig) {
      rawResult = await callOpenAiCompatible(
        prompt,
        input.settings.apiBaseUrl,
        input.settings.apiModel,
        input.apiKey!
      )
    }
  }

  if (!rawResult && (mode === 'cli' || mode === 'auto')) {
    rawResult = await callCliCascade(input.settings.cliTool, prompt)
  }

  if (!rawResult) {
    return buildFallbackBrief(input, 'local-fallback')
  }

  const parsed = extractJsonObject(rawResult.text)
  if (!parsed || (!parsed.goal && !parsed.lastProgress)) {
    return buildFallbackBrief(input, `${rawResult.provider}:fallback`)
  }

  const prev = input.previousBrief
  const now = Date.now()
  const roundCount = (prev?.roundCount ?? 0) + 1

  const nextSteps: NextStep[] = Array.isArray(parsed.nextSteps)
    ? parsed.nextSteps
        .filter((s): s is { label: string; prompt: string } =>
          Boolean(s && typeof s.label === 'string' && typeof s.prompt === 'string')
        )
        .slice(0, 3)
    : prev?.nextSteps ?? []

  const aiArtifacts: ArtifactItem[] = Array.isArray(parsed.artifacts)
    ? parsed.artifacts
        .filter((a) => Boolean(a && (a.path || a.name)))
        .slice(0, 6)
        .map((a) => ({
          path: a.path || a.name || '',
          name: a.name || a.path || '',
          role: a.role === 'input' ? 'input' : 'output',
          kind: a.kind || '文件'
        }))
    : []

  const milestones = [
    {
      round: roundCount,
      summary: (parsed.milestoneSummary || parsed.lastProgress || '').slice(0, 50),
      at: now,
      ...(typeof input.durationSec === 'number' ? { durationSec: input.durationSec } : {})
    },
    ...(prev?.milestones ?? [])
  ].slice(0, 8)

  const gitNote = parsed.gitNote?.trim() || prev?.gitNote
  return {
    goal: (parsed.goal || prev?.goal || '').trim(),
    lastProgress: (parsed.lastProgress || prev?.lastProgress || '').trim(),
    ...(gitNote ? { gitNote } : {}),
    artifacts: aiArtifacts.length > 0 ? aiArtifacts : input.recentFiles,
    nextSteps,
    milestones,
    roundCount,
    ...(typeof input.durationSec === 'number' ? { lastDurationSec: input.durationSec } : {}),
    updatedAt: now,
    provider: rawResult.provider
  }
}

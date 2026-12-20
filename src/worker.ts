import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import { collectGitSnapshot, collectRecentFiles, detectEnvKind } from './context-probe'
import { generateRollingBrief } from './summarizer'
import type {
  ResurfaceSettings,
  ResurfaceStatePayload,
  SessionRecord,
  SessionStatus,
  SessionSummaryItem
} from './types'
import './protocol'

const INDEX_KEY = 'sessions:index'

const DEFAULT_SETTINGS: ResurfaceSettings = {
  summarizerMode: 'auto',
  cliTool: 'auto',
  apiBaseUrl: '',
  apiModel: 'gpt-4o-mini',
  minDurationSec: 10
}

function storageKeyFor(sessionKey: string): string {
  return `session:${sessionKey}`
}

function makeSessionKey(ids: {
  sessionId?: string | null
  terminalId?: string | null
  workspaceId?: string | null
}): string | null {
  if (ids.sessionId) return `s:${ids.sessionId}`
  if (ids.terminalId) return `t:${ids.terminalId}`
  if (ids.workspaceId) return `w:${ids.workspaceId}`
  return null
}

async function readSettings(orca: OrcaWorkerApi): Promise<ResurfaceSettings> {
  try {
    const raw = await orca.settings.get()
    return {
      summarizerMode:
        raw.summarizerMode === 'cli' ||
        raw.summarizerMode === 'api' ||
        raw.summarizerMode === 'off'
          ? raw.summarizerMode
          : 'auto',
      cliTool:
        raw.cliTool === 'claude' || raw.cliTool === 'gemini' || raw.cliTool === 'codex'
          ? raw.cliTool
          : 'auto',
      apiBaseUrl: typeof raw.apiBaseUrl === 'string' ? raw.apiBaseUrl : '',
      apiModel:
        typeof raw.apiModel === 'string' && raw.apiModel.trim()
          ? raw.apiModel.trim()
          : DEFAULT_SETTINGS.apiModel,
      minDurationSec:
        typeof raw.minDurationSec === 'number' && raw.minDurationSec >= 0
          ? raw.minDurationSec
          : DEFAULT_SETTINGS.minDurationSec
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

async function readIndex(orca: OrcaWorkerApi): Promise<string[]> {
  const raw = await orca.storage.get(INDEX_KEY)
  if (!Array.isArray(raw)) return []
  return raw.filter((v): v is string => typeof v === 'string')
}

async function ensureIndexed(orca: OrcaWorkerApi, key: string): Promise<void> {
  const keys = await readIndex(orca)
  if (!keys.includes(key)) {
    const next = [key, ...keys].slice(0, 100)
    await orca.storage.set(INDEX_KEY, next)
  }
}

async function loadRecord(orca: OrcaWorkerApi, key: string): Promise<SessionRecord | null> {
  const raw = await orca.storage.get(storageKeyFor(key))
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return raw as unknown as SessionRecord
}

async function saveRecord(orca: OrcaWorkerApi, record: SessionRecord): Promise<void> {
  record.updatedAt = Date.now()
  const clean = JSON.parse(JSON.stringify(record)) as JsonValue
  await orca.storage.set(storageKeyFor(record.key), clean)
  await ensureIndexed(orca, record.key)
}

export default function activate(orca: OrcaWorkerApi): void {
  const workingStartedAt = new Map<string, number>()
  const inFlightSummaries = new Set<string>()
  let lastSelectedKey: string | null = null

  async function resolveWorkspacePath(workspaceId: string | null): Promise<{
    path: string | null
    kind: 'worktree' | 'folder' | null
    name: string | null
  }> {
    if (!workspaceId) return { path: null, kind: null, name: null }
    try {
      const { workspaces } = await orca.host.call('workspace.list')
      const match = workspaces.find((w) => w.id === workspaceId)
      if (!match) return { path: null, kind: null, name: null }
      return { path: match.path, kind: match.kind, name: match.name }
    } catch {
      return { path: null, kind: null, name: null }
    }
  }

  async function resolveActiveContext(): Promise<{
    key: string | null
    workspaceId: string | null
    workspaceName: string
    workspacePath: string | null
    terminalId: string | null
    terminalTitle: string | null
    sessionId: string | null
    agent: string | null
    agentState: 'working' | 'blocked' | 'waiting' | 'done' | null
  }> {
    let ctx: {
      workspaceId?: string
      branch: string
      displayName: string
      terminals: { id: string; title?: string }[]
    } | null = null

    try {
      ctx = await orca.host.call('workspace.readContext')
    } catch {
      ctx = null
    }

    if (!ctx) {
      return {
        key: null,
        workspaceId: null,
        workspaceName: '未选中工作区',
        workspacePath: null,
        terminalId: null,
        terminalTitle: null,
        sessionId: null,
        agent: null,
        agentState: null
      }
    }

    const workspaceId = ctx.workspaceId ?? null
    const wsInfo = await resolveWorkspacePath(workspaceId)

    let agents: Array<{
      terminalId: string | null
      title: string | null
      agent: string | null
      state: 'working' | 'blocked' | 'waiting' | 'done'
      stateStartedAt: number
      sessionId?: string | null
    }> = []

    try {
      const res = await orca.host.call('agents.list', workspaceId ? { workspaceId } : undefined)
      agents = res.agents
    } catch {
      agents = []
    }

    // Prefer the most recently active agent in this workspace, else first terminal.
    const sortedAgents = [...agents].sort((a, b) => b.stateStartedAt - a.stateStartedAt)
    const primaryAgent = sortedAgents[0] ?? null
    const primaryTerminal = ctx.terminals[0] ?? null

    const terminalId = primaryAgent?.terminalId ?? primaryTerminal?.id ?? null
    const terminalTitle = primaryAgent?.title ?? primaryTerminal?.title ?? null
    const sessionId = primaryAgent?.sessionId ?? null
    const agent = primaryAgent?.agent ?? null

    const key = makeSessionKey({ sessionId, terminalId, workspaceId })

    return {
      key,
      workspaceId,
      workspaceName: ctx.displayName || wsInfo.name || '当前工作区',
      workspacePath: wsInfo.path,
      terminalId,
      terminalTitle,
      sessionId,
      agent,
      agentState: primaryAgent?.state ?? null
    }
  }

  async function ensureRecord(
    key: string,
    seed?: Partial<SessionRecord>
  ): Promise<SessionRecord> {
    const existing = await loadRecord(orca, key)
    if (existing) {
      let changed = false
      if (seed?.workspaceId && existing.workspaceId !== seed.workspaceId) {
        existing.workspaceId = seed.workspaceId
        changed = true
      }
      if (seed?.workspaceName && existing.workspaceName !== seed.workspaceName) {
        existing.workspaceName = seed.workspaceName
        changed = true
      }
      if (seed?.workspacePath && existing.workspacePath !== seed.workspacePath) {
        existing.workspacePath = seed.workspacePath
        changed = true
      }
      if (seed?.terminalId && existing.terminalId !== seed.terminalId) {
        existing.terminalId = seed.terminalId
        changed = true
      }
      if (seed?.terminalTitle && existing.terminalTitle !== seed.terminalTitle) {
        existing.terminalTitle = seed.terminalTitle
        changed = true
      }
      if (seed?.sessionId && existing.sessionId !== seed.sessionId) {
        existing.sessionId = seed.sessionId
        changed = true
      }
      if (seed?.agent && existing.agent !== seed.agent) {
        existing.agent = seed.agent
        changed = true
      }
      if (changed) {
        await saveRecord(orca, existing)
      }
      return existing
    }

    const envKind = await detectEnvKind(seed?.workspacePath ?? null)
    const fresh: SessionRecord = {
      key,
      workspaceId: seed?.workspaceId ?? null,
      workspaceName: seed?.workspaceName ?? '当前工作区',
      workspacePath: seed?.workspacePath ?? null,
      terminalId: seed?.terminalId ?? null,
      terminalTitle: seed?.terminalTitle ?? null,
      sessionId: seed?.sessionId ?? null,
      agent: seed?.agent ?? null,
      envKind,
      status: 'ready',
      statusManual: false,
      humanNotes: [],
      aiBrief: null,
      gitSnapshot: null,
      recentFiles: [],
      summarizing: false,
      lastError: null,
      updatedAt: Date.now()
    }
    await saveRecord(orca, fresh)
    return fresh
  }

  async function listWorkspaceSessions(workspaceId: string | null): Promise<SessionSummaryItem[]> {
    const keys = await readIndex(orca)
    const items: SessionSummaryItem[] = []
    for (const key of keys) {
      const rec = await loadRecord(orca, key)
      if (!rec) continue
      if (workspaceId && rec.workspaceId && rec.workspaceId !== workspaceId) continue
      items.push({
        key: rec.key,
        label: rec.terminalTitle || rec.agent || rec.workspaceName,
        status: rec.status,
        noteCount: rec.humanNotes.filter((n) => !n.done).length,
        hasGoal: Boolean(rec.aiBrief?.goal),
        updatedAt: rec.updatedAt
      })
    }
    items.sort((a, b) => b.updatedAt - a.updatedAt)
    return items.slice(0, 15)
  }

  async function buildStatePayload(selectedKey?: string | null): Promise<ResurfaceStatePayload> {
    const settings = await readSettings(orca)
    const active = await resolveActiveContext()
    const targetKey = selectedKey ?? lastSelectedKey ?? active.key

    let record: SessionRecord | null = null
    if (targetKey) {
      record = await loadRecord(orca, targetKey)
      if (!record && targetKey === active.key) {
        record = await ensureRecord(targetKey, {
          workspaceId: active.workspaceId,
          workspaceName: active.workspaceName,
          workspacePath: active.workspacePath,
          terminalId: active.terminalId,
          terminalTitle: active.terminalTitle,
          sessionId: active.sessionId,
          agent: active.agent
        })
        await refreshDeterministicProbe(record)
      }
    }

    const workspaceSessions = await listWorkspaceSessions(
      record?.workspaceId ?? active.workspaceId
    )

    return {
      activeKey: record?.key ?? active.key,
      record,
      workspaceSessions,
      settings
    }
  }

  async function broadcastState(selectedKey?: string | null): Promise<void> {
    const payload = await buildStatePayload(selectedKey)
    orca.panels.post('resurface.updated', payload)
  }

  async function refreshDeterministicProbe(record: SessionRecord): Promise<void> {
    const envKind = await detectEnvKind(record.workspacePath)
    record.envKind = envKind
    if (envKind === 'git') {
      record.gitSnapshot = await collectGitSnapshot(record.workspacePath)
      record.recentFiles = []
    } else {
      record.gitSnapshot = null
      record.recentFiles = await collectRecentFiles(record.workspacePath, 6)
    }
    await saveRecord(orca, record)
  }

  async function runSummary(
    key: string,
    options: { forceAi?: boolean; durationSec?: number } = {}
  ): Promise<SessionRecord> {
    const record = await ensureRecord(key)
    await refreshDeterministicProbe(record)

    const settings = await readSettings(orca)
    const shouldRunAi =
      options.forceAi ||
      !record.aiBrief ||
      typeof options.durationSec !== 'number' ||
      options.durationSec >= settings.minDurationSec

    if (!shouldRunAi || inFlightSummaries.has(key)) {
      await broadcastState(key)
      return record
    }

    inFlightSummaries.add(key)
    record.summarizing = true
    record.lastError = null
    await saveRecord(orca, record)
    await broadcastState(key)

    try {
      let terminalLines: string[] = []
      if (record.terminalId) {
        try {
          const readRes = await orca.host.call('terminal.read', {
            terminalId: record.terminalId,
            maxLines: 200
          })
          terminalLines = readRes.lines
        } catch {
          terminalLines = []
        }
      }

      let apiKey: string | null = null
      try {
        apiKey = await orca.secrets.get('apiKey')
      } catch {
        apiKey = null
      }

      const brief = await generateRollingBrief({
        envKind: record.envKind,
        workspaceName: record.workspaceName,
        previousBrief: record.aiBrief,
        terminalLines,
        gitSnapshot: record.gitSnapshot,
        recentFiles: record.recentFiles,
        durationSec: options.durationSec,
        settings,
        apiKey
      })

      // Re-load latest record right before saving so we NEVER clobber concurrent humanNotes edits!
      const latest = (await loadRecord(orca, key)) ?? record
      latest.aiBrief = brief
      latest.gitSnapshot = record.gitSnapshot
      latest.recentFiles = record.recentFiles
      latest.envKind = record.envKind
      latest.summarizing = false
      latest.lastError = null
      await saveRecord(orca, latest)
      await broadcastState(key)
      return latest
    } catch (err) {
      const latest = (await loadRecord(orca, key)) ?? record
      latest.summarizing = false
      latest.lastError = err instanceof Error ? err.message : 'Summary failed'
      await saveRecord(orca, latest)
      await broadcastState(key)
      return latest
    } finally {
      inFlightSummaries.delete(key)
    }
  }

  // --- Orca Events ---

  orca.events.on('workspace.changed', async () => {
    lastSelectedKey = null
    await broadcastState(null)
  })

  orca.events.on('agent.status.changed', async (event) => {
    const workspaceId = event.workspaceListId ?? event.workspaceId ?? null
    const key = makeSessionKey({
      sessionId: event.sessionId ?? null,
      terminalId: event.terminalId ?? null,
      workspaceId
    })
    if (!key) return

    const wsInfo = await resolveWorkspacePath(workspaceId)
    const record = await ensureRecord(key, {
      workspaceId,
      workspaceName: wsInfo.name ?? event.title ?? '当前工作区',
      workspacePath: wsInfo.path,
      terminalId: event.terminalId ?? null,
      terminalTitle: event.title ?? null,
      sessionId: event.sessionId ?? null
    })

    if (event.state === 'working') {
      if (!workingStartedAt.has(key)) {
        workingStartedAt.set(key, event.receivedAt || Date.now())
      }
      record.status = 'working'
      record.statusManual = false
      await saveRecord(orca, record)
      await broadcastState(key)
      return
    }

    // Transitioned to waiting / blocked / done: a turn just finished!
    const started = workingStartedAt.get(key)
    workingStartedAt.delete(key)
    const durationSec = started
      ? Math.max(0, Math.round(((event.receivedAt || Date.now()) - started) / 1000))
      : undefined

    if (!record.statusManual) {
      record.status = event.state === 'done' ? 'ready' : 'ready'
      await saveRecord(orca, record)
    }

    orca.log(`Turn finished for ${key} (duration=${durationSec ?? 'unknown'}s), updating brief.`)
    void runSummary(key, { durationSec })
  })

  // --- Panel Requests ---

  orca.panels.handle('resurface.getState', async (input) => {
    if (input?.selectedKey) {
      lastSelectedKey = input.selectedKey
    }
    return buildStatePayload(input?.selectedKey ?? null)
  })

  orca.panels.handle('resurface.addNote', async ({ key, text }) => {
    const cleaned = text.trim()
    const record = await ensureRecord(key)
    if (cleaned) {
      record.humanNotes = [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text: cleaned,
          done: false,
          createdAt: Date.now()
        },
        ...record.humanNotes
      ]
      await saveRecord(orca, record)
      await broadcastState(key)
    }
    return { record }
  })

  orca.panels.handle('resurface.toggleNote', async ({ key, noteId }) => {
    const record = await ensureRecord(key)
    record.humanNotes = record.humanNotes.map((n) =>
      n.id === noteId ? { ...n, done: !n.done } : n
    )
    await saveRecord(orca, record)
    await broadcastState(key)
    return { record }
  })

  orca.panels.handle('resurface.deleteNote', async ({ key, noteId }) => {
    const record = await ensureRecord(key)
    record.humanNotes = record.humanNotes.filter((n) => n.id !== noteId)
    await saveRecord(orca, record)
    await broadcastState(key)
    return { record }
  })

  orca.panels.handle('resurface.setStatus', async ({ key, status }) => {
    const record = await ensureRecord(key)
    record.status = status
    record.statusManual = status === 'paused' || status === 'done'
    await saveRecord(orca, record)
    await broadcastState(key)
    return { record }
  })

  orca.panels.handle('resurface.refresh', async ({ key, forceAi }) => {
    const record = await runSummary(key, { forceAi: forceAi ?? true })
    return { record }
  })

  orca.panels.handle('resurface.fillPrompt', async ({ key, prompt }) => {
    const record = await loadRecord(orca, key)
    let terminalId = record?.terminalId ?? null
    if (!terminalId) {
      const active = await resolveActiveContext()
      terminalId = active.terminalId
    }
    if (!terminalId) {
      return { sent: false, message: '未找到可填入的终端会话' }
    }
    try {
      const res = await orca.host.call('terminal.sendText', {
        terminalId,
        text: prompt,
        enter: false
      })
      return {
        sent: res.accepted,
        message: res.accepted ? '已填入当前会话输入框' : '终端未接收文本'
      }
    } catch {
      return { sent: false, message: '无法发送到终端（请确认已授权 terminal:send）' }
    }
  })

  orca.panels.handle('resurface.openArtifact', async ({ key, path }) => {
    const record = await loadRecord(orca, key)
    const workspaceId = record?.workspaceId ?? (await resolveActiveContext()).workspaceId
    if (!workspaceId || !path) return { opened: false }
    try {
      const res = await orca.host.call('editor.open', { workspaceId, path })
      return { opened: res.opened }
    } catch {
      return { opened: false }
    }
  })
}

import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import { collectGitSnapshot, collectRecentFiles, detectEnvKind } from './context-probe'
import { summarizeFold, summarizeRound } from './summarizer'
import { appendRound, foldCandidate, reparent, setRoundNote } from './timeline'
import type { CliEffort, ResurfaceSettings, ResurfaceStatePayload, SessionRecord } from './types'
import './protocol'

const DEFAULT_SETTINGS: ResurfaceSettings = {
  summarizerMode: 'auto',
  cliTool: 'auto',
  cliModel: '',
  cliEffort: 'default',
  proxyUrl: '',
  apiBaseUrl: '',
  apiModel: 'gpt-4o-mini',
  minDurationSec: 10,
  language: 'en'
}

const EFFORTS: CliEffort[] = ['default', 'low', 'medium', 'high', 'xhigh', 'max']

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
      cliModel: typeof raw.cliModel === 'string' ? raw.cliModel.trim() : '',
      cliEffort: EFFORTS.includes(raw.cliEffort as CliEffort) ? (raw.cliEffort as CliEffort) : 'default',
      proxyUrl: typeof raw.proxyUrl === 'string' ? raw.proxyUrl.trim() : '',
      apiBaseUrl: typeof raw.apiBaseUrl === 'string' ? raw.apiBaseUrl : '',
      apiModel:
        typeof raw.apiModel === 'string' && raw.apiModel.trim()
          ? raw.apiModel.trim()
          : DEFAULT_SETTINGS.apiModel,
      minDurationSec:
        typeof raw.minDurationSec === 'number' && raw.minDurationSec >= 0
          ? raw.minDurationSec
          : DEFAULT_SETTINGS.minDurationSec,
      language: raw.language === 'zh' ? 'zh' : 'en'
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

async function loadRecord(orca: OrcaWorkerApi, key: string): Promise<SessionRecord | null> {
  const raw = await orca.storage.get(storageKeyFor(key))
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  // Anything not shaped like a timeline record (an older layout) counts as no record.
  if (!Array.isArray((raw as { rounds?: unknown }).rounds)) return null
  return raw as unknown as SessionRecord
}

async function saveRecord(orca: OrcaWorkerApi, record: SessionRecord): Promise<void> {
  record.updatedAt = Date.now()
  const clean = JSON.parse(JSON.stringify(record)) as JsonValue
  await orca.storage.set(storageKeyFor(record.key), clean)
}

export default function activate(orca: OrcaWorkerApi): void {
  const workingStartedAt = new Map<string, number>()
  const inFlight = new Map<string, Promise<SessionRecord>>()
  const queues = new Map<string, Promise<unknown>>()

  /** Runs `fn` after every earlier write for this session, so read-modify-write never interleaves. */
  function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const result = (queues.get(key) ?? Promise.resolve()).then(fn, fn)
    queues.set(
      key,
      result.catch(() => undefined)
    )
    return result
  }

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

  async function ensureRecordNow(key: string, seed?: Partial<SessionRecord>): Promise<SessionRecord> {
    const existing = await loadRecord(orca, key)
    if (existing) {
      let changed = false
      const sync = <K extends keyof SessionRecord>(field: K, value: SessionRecord[K] | undefined) => {
        if (value && existing[field] !== value) {
          existing[field] = value
          changed = true
        }
      }
      sync('workspaceId', seed?.workspaceId)
      sync('workspaceName', seed?.workspaceName)
      sync('workspacePath', seed?.workspacePath)
      sync('terminalId', seed?.terminalId)
      sync('terminalTitle', seed?.terminalTitle)
      sync('sessionId', seed?.sessionId)
      sync('agent', seed?.agent)
      if (changed) await saveRecord(orca, existing)
      return existing
    }

    const fresh: SessionRecord = {
      key,
      workspaceId: seed?.workspaceId ?? null,
      workspaceName: seed?.workspaceName ?? 'Workspace',
      workspacePath: seed?.workspacePath ?? null,
      terminalId: seed?.terminalId ?? null,
      terminalTitle: seed?.terminalTitle ?? null,
      sessionId: seed?.sessionId ?? null,
      agent: seed?.agent ?? null,
      envKind: await detectEnvKind(seed?.workspacePath ?? null),
      working: false,
      mark: null,
      pendingRound: false,
      turnSeq: 0,
      topic: '',
      rounds: [],
      folded: null,
      humanNotes: [],
      gitSnapshot: null,
      recentFiles: [],
      summarizing: false,
      lastError: null,
      updatedAt: Date.now()
    }
    await saveRecord(orca, fresh)
    return fresh
  }

  function ensureRecord(key: string, seed?: Partial<SessionRecord>): Promise<SessionRecord> {
    return serialized(key, () => ensureRecordNow(key, seed))
  }

  /** Loads the latest record, applies `change`, saves. Always re-reads so human edits are never lost. */
  async function mutate(
    key: string,
    change: (record: SessionRecord) => void | Promise<void>
  ): Promise<SessionRecord> {
    const record = await serialized(key, async () => {
      const latest = await ensureRecordNow(key)
      await change(latest)
      await saveRecord(orca, latest)
      return latest
    })
    await broadcastState()
    return record
  }

  async function buildStatePayload(): Promise<ResurfaceStatePayload> {
    const settings = await readSettings(orca)
    const active = await resolveActiveContext()
    let record: SessionRecord | null = null
    if (active.key) {
      const activeKey = active.key
      record = await serialized(activeKey, async () => {
        const existing = await loadRecord(orca, activeKey)
        if (existing) {
          // A worker restart can leave the flag set with nothing recording.
          if (existing.summarizing && !inFlight.has(activeKey)) {
            existing.summarizing = false
            await saveRecord(orca, existing)
          }
          return existing
        }
        const created = await ensureRecordNow(activeKey, {
          workspaceId: active.workspaceId,
          workspaceName: active.workspaceName,
          workspacePath: active.workspacePath,
          terminalId: active.terminalId,
          terminalTitle: active.terminalTitle,
          sessionId: active.sessionId,
          agent: active.agent
        })
        await refreshEnvironment(created)
        await saveRecord(orca, created)
        return created
      })
    }
    return { activeKey: active.key, record, settings }
  }

  async function broadcastState(): Promise<void> {
    orca.panels.post('resurface.updated', await buildStatePayload())
  }

  async function refreshEnvironment(record: SessionRecord): Promise<void> {
    record.envKind = await detectEnvKind(record.workspacePath)
    if (record.envKind === 'git') {
      record.gitSnapshot = await collectGitSnapshot(record.workspacePath)
      record.recentFiles = []
    } else {
      record.gitSnapshot = null
      record.recentFiles = await collectRecentFiles(record.workspacePath, 6)
    }
  }

  /** Records the pending turn as a round. A first round can also be requested by hand. */
  function recordRound(key: string): Promise<SessionRecord> {
    // One recording per session at a time; a second caller waits for the same result.
    const running = inFlight.get(key)
    if (running) return running
    const task = (async () => {
      let record = await doRecordRound(key)
      // Turns that ended while recording stay pending: record them too (bounded).
      for (let i = 0; i < 5 && record.pendingRound && !record.lastError; i += 1) {
        record = await doRecordRound(key)
      }
      return record
    })().finally(() => inFlight.delete(key))
    inFlight.set(key, task)
    return task
  }

  async function doRecordRound(key: string): Promise<SessionRecord> {
    const record = await ensureRecord(key)
    if (!record.pendingRound && record.rounds.length > 0) {
      await mutate(key, refreshEnvironment)
      return (await loadRecord(orca, key)) ?? record
    }

    await mutate(key, (r) => {
      r.summarizing = true
      r.lastError = null
    })
    try {
      const settings = await readSettings(orca)
      const seqAtRead = ((await loadRecord(orca, key)) ?? record).turnSeq
      let terminalLines: string[] = []
      if (record.terminalId) {
        try {
          terminalLines = (
            await orca.host.call('terminal.read', { terminalId: record.terminalId, maxLines: 200 })
          ).lines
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

      const before = (await loadRecord(orca, key)) ?? record
      const result = await summarizeRound({
        envKind: before.envKind,
        workspaceName: before.workspaceName,
        gitSnapshot: before.gitSnapshot,
        topic: before.topic,
        previous: before.rounds.map((r) => ({ n: r.n, title: r.title })),
        foldedSummary: before.folded?.summary ?? null,
        terminalLines,
        durationSec: before.pendingDurationSec,
        settings,
        apiKey
      })

      if (!result.ok) {
        await mutate(key, (r) => {
          r.summarizing = false
          r.lastError = result.error
        })
        return (await loadRecord(orca, key)) ?? record
      }

      const latest = await mutate(key, async (r) => {
        await refreshEnvironment(r)
        r.rounds = appendRound(
          r.rounds,
          { ...result.draft, durationSec: r.pendingDurationSec },
          Date.now()
        )
        r.topic = result.topic
        r.pendingRound = r.turnSeq !== seqAtRead
        if (!r.pendingRound) r.pendingDurationSec = undefined
        r.summarizing = false
        r.lastError = null
      })

      // Rounds stay stored in full; folding only adds a display summary for the old prefix.
      const upTo = foldCandidate(latest.rounds, latest.folded)
      if (upTo !== null) {
        const titles = latest.rounds.filter((x) => x.n <= upTo).map((x) => x.title)
        const summary = await summarizeFold(titles, settings, apiKey)
        await mutate(key, (r) => {
          r.folded = { upTo, summary }
        })
      }
      return (await loadRecord(orca, key)) ?? latest
    } catch (err) {
      await mutate(key, (r) => {
        r.summarizing = false
        r.lastError = err instanceof Error ? err.message : 'Recording failed'
      })
      return (await loadRecord(orca, key)) ?? record
    }
  }

  // --- Orca Events ---

  orca.events.on('workspace.changed', async () => {
    await broadcastState()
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
    await ensureRecord(key, {
      workspaceId,
      workspaceName: wsInfo.name ?? event.title ?? 'Workspace',
      workspacePath: wsInfo.path,
      terminalId: event.terminalId ?? null,
      terminalTitle: event.title ?? null,
      sessionId: event.sessionId ?? null
    })

    if (event.state === 'working') {
      if (!workingStartedAt.has(key)) workingStartedAt.set(key, event.receivedAt || Date.now())
      // A new turn starts: manual marks no longer apply.
      await mutate(key, (r) => {
        r.working = true
        r.mark = null
      })
      return
    }

    // waiting / blocked / done: a turn just finished.
    const started = workingStartedAt.get(key)
    workingStartedAt.delete(key)
    const durationSec = started
      ? Math.max(0, Math.round(((event.receivedAt || Date.now()) - started) / 1000))
      : undefined
    const settings = await readSettings(orca)
    const trivial =
      typeof durationSec === 'number' && durationSec < settings.minDurationSec
    const current = await ensureRecord(key)
    // waiting -> done and the like are the same turn: only a working -> idle change ends one.
    const turnEnded = started !== undefined || current.working
    const skip = (trivial || !turnEnded) && current.rounds.length > 0

    await mutate(key, (r) => {
      r.working = false
      if (!skip) {
        r.pendingRound = true
        r.turnSeq += 1
        r.pendingDurationSec = durationSec
      }
    })
    if (skip) return
    orca.log(`Turn finished for ${key} (duration=${durationSec ?? 'unknown'}s), recording round.`)
    void recordRound(key)
  })

  // --- Panel Requests ---

  orca.panels.handle('resurface.getState', async () => buildStatePayload())

  orca.panels.handle('resurface.addNote', async ({ key, text }) => {
    const cleaned = text.trim()
    const record = await mutate(key, (r) => {
      if (!cleaned) return
      r.humanNotes = [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text: cleaned,
          done: false,
          createdAt: Date.now()
        },
        ...r.humanNotes
      ]
    })
    return { record }
  })

  orca.panels.handle('resurface.toggleNote', async ({ key, noteId }) => {
    const record = await mutate(key, (r) => {
      r.humanNotes = r.humanNotes.map((n) => (n.id === noteId ? { ...n, done: !n.done } : n))
    })
    return { record }
  })

  orca.panels.handle('resurface.deleteNote', async ({ key, noteId }) => {
    const record = await mutate(key, (r) => {
      r.humanNotes = r.humanNotes.filter((n) => n.id !== noteId)
    })
    return { record }
  })

  orca.panels.handle('resurface.setMark', async ({ key, mark }) => {
    const record = await mutate(key, (r) => {
      r.mark = mark
    })
    return { record }
  })

  orca.panels.handle('resurface.setRoundNote', async ({ key, n, note }) => {
    const record = await mutate(key, (r) => {
      r.rounds = setRoundNote(r.rounds, n, note)
    })
    return { record }
  })

  orca.panels.handle('resurface.setParent', async ({ key, n, parent }) => {
    const record = await mutate(key, (r) => {
      r.rounds = reparent(r.rounds, n, parent) ?? r.rounds
    })
    return { record }
  })

  // Returns at once: recording can take longer than a panel request may wait. Progress and the
  // result reach the panel through `resurface.updated`.
  orca.panels.handle('resurface.record', async ({ key }) => {
    const record = await ensureRecord(key)
    void recordRound(key).catch((err) => orca.log(`Recording failed for ${key}: ${String(err)}`))
    return { record }
  })
}

import type { JsonValue, OrcaWorkerApi } from 'orca/worker'
import { collectGitSnapshot, collectRecentFiles, detectEnvKind } from './context-probe'
import { orcaDataDir, readForkOrigin, watchFocus } from './orca-focus'
import { summarizeFold, summarizeRound } from './summarizer'
import { readTurns, turnOfMessage } from './transcript'
import { appendRound, branchFrom, foldCandidate, toggleReaction } from './timeline'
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
      language: raw.language === 'zh' ? 'zh' : 'en'
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

async function loadRecord(orca: OrcaWorkerApi, key: string): Promise<SessionRecord | null> {
  const raw = await orca.storage.get(storageKeyFor(key))
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  // Anything not shaped like a linear timeline record (an older layout) counts as no record.
  const shaped = raw as { rounds?: unknown; turnsSeen?: unknown }
  if (!Array.isArray(shaped.rounds) || typeof shaped.turnsSeen !== 'number') return null
  if (!shaped.rounds.every((r) => Array.isArray((r as { reactions?: unknown })?.reactions))) return null
  return raw as unknown as SessionRecord
}

async function saveRecord(orca: OrcaWorkerApi, record: SessionRecord): Promise<void> {
  record.updatedAt = Date.now()
  const clean = JSON.parse(JSON.stringify(record)) as JsonValue
  await orca.storage.set(storageKeyFor(record.key), clean)
}

/** A session met for the first time with more turns than this only gets its latest ones recorded. */
const CATCH_UP_MAX = 12

let stopFocusWatch: (() => void) | null = null

export function deactivate(): void {
  stopFocusWatch?.()
  stopFocusWatch = null
}

export default function activate(orca: OrcaWorkerApi): void {
  // Orca sends no event when the person switches tabs; its own state file changes instead.
  const focus = watchFocus(orcaDataDir(), () => void broadcastState().catch(() => undefined))
  stopFocusWatch = focus.dispose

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
      return { path: match.path, kind: match.kind, name: match.project || match.name }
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

    const noSession = {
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
    if (!ctx) return noSession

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

    // What Orca shows in front decides, when it belongs to this workspace (same folder, or its agent is listed here).
    const front = focus.read()
    const frontHere =
      front &&
      ((front.worktreePath !== null && front.worktreePath === wsInfo.path) ||
        (front.kind === 'agent' && agents.some((a) => a.sessionId === front.sessionId)))
        ? front
        : null
    const workspaceName = wsInfo.name || ctx.displayName || '当前工作区'
    // A terminal, browser or file tab, or a chat whose agent has not started: no session to show.
    if (frontHere?.kind === 'none') {
      return { ...noSession, workspaceId, workspaceName, workspacePath: wsInfo.path }
    }
    const focusedHere = frontHere?.kind === 'agent' ? frontHere : null

    // Otherwise the focused terminal's agent; otherwise the most recently active agent in this workspace.
    const primaryTerminal = focusedHere ? null : (ctx.terminals[0] ?? null)
    const sortedAgents = [...agents].sort((a, b) => b.stateStartedAt - a.stateStartedAt)
    const primaryAgent = focusedHere
      ? (agents.find((a) => a.sessionId === focusedHere.sessionId) ?? null)
      : (sortedAgents.find((a) => a.terminalId && a.terminalId === primaryTerminal?.id) ??
        sortedAgents[0] ??
        null)

    const terminalId = primaryAgent?.terminalId ?? primaryTerminal?.id ?? null
    const terminalTitle = primaryAgent?.title ?? primaryTerminal?.title ?? null
    const sessionId = focusedHere?.sessionId ?? primaryAgent?.sessionId ?? null
    const agent = focusedHere?.agent ?? primaryAgent?.agent ?? null

    const key = makeSessionKey({ sessionId, terminalId, workspaceId })

    return {
      key,
      workspaceId,
      workspaceName,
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
      // A git record made without a snapshot (e.g. by an agent event) learns its branch here.
      if (existing.envKind === 'git' && !existing.gitSnapshot) {
        await refreshEnvironment(existing)
        changed = true
      }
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
      turnsSeen: 0,
      topic: '',
      rounds: [],
      folded: null,
      humanNotes: [],
      forkedFrom: null,
      gitSnapshot: null,
      recentFiles: [],
      summarizing: false,
      lastError: null,
      updatedAt: Date.now()
    }
    await copyBranchOrigin(fresh)
    await refreshEnvironment(fresh)
    await saveRecord(orca, fresh)
    return fresh
  }

  /**
   * A session branched off another in Orca starts with the parent's rounds up to the branch point
   * and its pinned notes, then records on its own. Anything not found (no parent record, a branch
   * point not understood) leaves the new record empty, recorded from the transcript as usual.
   */
  async function copyBranchOrigin(record: SessionRecord): Promise<void> {
    if (!record.sessionId) return
    const origin = readForkOrigin(orcaDataDir(), record.sessionId)
    if (!origin) return
    const parent = await loadRecord(orca, `s:${origin.parentSessionId}`)
    const turn = parent ? await turnOfMessage(origin.agent, record.sessionId, origin.messageId) : null
    if (!parent || turn === null) return
    Object.assign(record, branchFrom(parent, turn))
    record.topic = parent.topic
    record.humanNotes = parent.humanNotes.map((note) => ({ ...note }))
    // The branch's transcript starts with a copy of the parent's turns up to the branch point.
    record.turnsSeen = turn + 1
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

  /** Records every finished turn the transcript has that is not a round yet. Also runs by hand. */
  function recordRound(key: string): Promise<SessionRecord> {
    // One recording per session at a time; a second caller waits for the same result.
    const running = inFlight.get(key)
    if (running) return running
    const task = doRecordRounds(key).finally(() => inFlight.delete(key))
    inFlight.set(key, task)
    return task
  }

  async function doRecordRounds(key: string): Promise<SessionRecord> {
    const record = await ensureRecord(key)
    await mutate(key, (r) => {
      r.summarizing = true
      r.lastError = null
    })
    const fail = async (error: string): Promise<SessionRecord> => {
      await mutate(key, (r) => {
        r.summarizing = false
        r.lastError = error
      })
      return (await loadRecord(orca, key)) ?? record
    }
    try {
      const settings = await readSettings(orca)
      let apiKey: string | null = null
      try {
        apiKey = await orca.secrets.get('apiKey')
      } catch {
        apiKey = null
      }

      // Each pass records one turn; the transcript is re-read so turns that finish meanwhile are caught.
      for (let pass = 0; pass < CATCH_UP_MAX + 5; pass += 1) {
        const before = (await loadRecord(orca, key)) ?? record
        const read = await readTurns(before.agent, before.sessionId)
        if (!read.ok) return await fail(read.error)
        // The turn the agent is still answering is not a round yet.
        const complete = before.working ? read.turns.length - 1 : read.turns.length
        const missing = complete - before.turnsSeen
        if (missing <= 0) break
        // A long session met for the first time: only its latest turns become rounds.
        const index = before.turnsSeen + Math.max(0, missing - CATCH_UP_MAX)
        const result = await summarizeRound({
          envKind: before.envKind,
          workspaceName: before.workspaceName,
          gitSnapshot: before.gitSnapshot,
          topic: before.topic,
          previous: before.rounds.map((r) => ({ n: r.n, title: r.title })),
          foldedSummary: before.folded?.summary ?? null,
          turn: read.turns[index],
          settings,
          apiKey
        })
        if (!result.ok) return await fail(result.error)
        await mutate(key, async (r) => {
          await refreshEnvironment(r)
          r.rounds = appendRound(r.rounds, result.draft, index, Date.now())
          r.topic = result.topic
          r.turnsSeen = index + 1
        })
      }

      const latest = await mutate(key, (r) => {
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
      return await fail(err instanceof Error ? err.message : 'Recording failed')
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
    // The event does not name the agent kind; the transcript reader needs it.
    let agent: string | null = null
    try {
      const { agents } = await orca.host.call('agents.list', workspaceId ? { workspaceId } : undefined)
      agent =
        agents.find((a) => (event.sessionId && a.sessionId === event.sessionId) || (event.terminalId && a.terminalId === event.terminalId))
          ?.agent ?? null
    } catch {
      agent = null
    }
    await ensureRecord(key, {
      workspaceId,
      agent,
      // The terminal title (often the branch) is not a project name; keep the known one instead.
      workspaceName: wsInfo.name || undefined,
      workspacePath: wsInfo.path,
      terminalId: event.terminalId ?? null,
      terminalTitle: event.title ?? null,
      sessionId: event.sessionId ?? null
    })

    // The pane stays `working` while background commands run; the main agent's own state ends the turn.
    const state = event.mainAgent?.state ?? event.state
    if (state === 'working') {
      await mutate(key, (r) => {
        r.working = true
      })
      return
    }
    // Needs a person in the middle of a turn: the turn is not over.
    if (state === 'blocked') return

    // waiting / done: only a turn that was working ends here (Orca also reports idle sessions at startup).
    const wasWorking = (await ensureRecord(key)).working
    await mutate(key, (r) => {
      r.working = false
    })
    if (!wasWorking) return
    orca.log(`Turn finished for ${key}, recording.`)
    void recordRound(key).catch((err) => orca.log(`Recording failed for ${key}: ${String(err)}`))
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

  orca.panels.handle('resurface.toggleReaction', async ({ key, n, reaction }) => {
    const record = await mutate(key, (r) => {
      r.rounds = toggleReaction(r.rounds, n, reaction)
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

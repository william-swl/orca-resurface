// Which Orca native agent session tab the person is looking at. The plugin API has no tab focus,
// so this reads Orca's own state files read-only and watches them for writes (no polling).
// Layout verified against Orca 1.4.316; anything unexpected reads as "no focused session".
import { readFileSync, watch, type FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type FocusedSession = {
  /** The agent's own session id (what its transcript file is named after). */
  sessionId: string
  /** Agent kind, e.g. `claude`. */
  agent: string
  /** Workspace folder the tab belongs to, when Orca's id carries one. */
  worktreePath: string | null
}

/** Electron's userData folder for Orca. */
export function orcaDataDir(): string {
  const home = homedir()
  if (process.platform === 'darwin') return join(home, 'Library', 'Application Support', 'orca')
  if (process.platform === 'win32') return join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'orca')
  return join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'orca')
}

function profileDir(dataDir: string): string {
  let id = 'local-default'
  try {
    const index = JSON.parse(readFileSync(join(dataDir, 'orca-profile-index.json'), 'utf8')) as { activeProfileId?: unknown }
    if (typeof index.activeProfileId === 'string' && index.activeProfileId) id = index.activeProfileId
  } catch {
    // No index: Orca's default profile.
  }
  return join(dataDir, 'profiles', id)
}

function withDb<T>(path: string, fn: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return fn(db)
  } finally {
    db.close()
  }
}

/** The focused workspace's active tab when it is a native agent session; null otherwise. Throws when a file cannot be read. */
export function readFocusedSession(dataDir: string): FocusedSession | null {
  const tab = withDb(join(profileDir(dataDir), 'profile-state.db'), (db) => {
    const part = (...key: string[]): unknown => {
      const row = db
        .prepare("SELECT payload FROM profile_state_document_parts WHERE domain = 'workspaceSession' AND part_key = ?")
        .get(JSON.stringify(key)) as { payload: string } | undefined
      return row ? JSON.parse(row.payload) : null
    }
    const worktree = part('activeWorktreeId')
    if (typeof worktree !== 'string') return null
    const groupId = part('activeGroupIdByWorktree', worktree)
    const groups = part('tabGroups', worktree)
    const tabs = part('unifiedTabs', worktree)
    if (!Array.isArray(groups) || !Array.isArray(tabs)) return null
    const group = groups.find((g) => g?.id === groupId)
    const active = tabs.find((t) => t?.id === group?.activeTabId)
    if (active?.contentType !== 'agent-session' || typeof active.entityId !== 'string') return null
    return { worktree, entityId: active.entityId as string, agent: active.agentSessionAgent as unknown }
  })
  if (!tab) return null

  const record = withDb(join(dataDir, 'agent-session-domain.db'), (db) =>
    db
      .prepare("SELECT adopted_native_id AS id, json_extract(record_json, '$.provider') AS provider FROM agent_session_records WHERE session_id = ?")
      .get(tab.entityId) as { id: string | null; provider: string | null } | undefined
  )
  const agent = record?.provider ?? (typeof tab.agent === 'string' ? tab.agent : null)
  // A brand-new chat has no agent session id until the agent starts.
  if (!record?.id || !agent) return null
  const sep = tab.worktree.indexOf('::')
  return { sessionId: record.id, agent, worktreePath: sep >= 0 ? tab.worktree.slice(sep + 2) : null }
}

/**
 * Calls `onChange` with the focused native session whenever Orca writes its state and the answer
 * differs from the last one. A failed read (Orca mid-checkpoint) keeps the last answer.
 */
export function watchFocusedSession(
  dataDir: string,
  onChange: (focus: FocusedSession | null) => void,
  // One SQLite write fires several events at once; a zero delay merges them without waiting.
  delayMs = 0
): { current: () => FocusedSession | null; dispose: () => void } {
  let focus: FocusedSession | null = null
  let last = 'null'
  const refresh = (notify: boolean) => {
    try {
      const next = readFocusedSession(dataDir)
      const text = JSON.stringify(next)
      if (text === last) return
      focus = next
      last = text
      if (notify) onChange(next)
    } catch {
      // Keep the last answer; the next write tries again.
    }
  }
  refresh(false)

  let timer: ReturnType<typeof setTimeout> | null = null
  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      refresh(true)
    }, delayMs)
  }

  // Tab switches are appended to the -wal file. A folder watch misses those writes on macOS
  // (FSEvents), so the -wal file is watched itself; the folder watch only sees it come and go.
  const dir = profileDir(dataDir)
  let walWatcher: FSWatcher | null = null
  const watchWal = () => {
    walWatcher?.close()
    walWatcher = null
    try {
      walWatcher = watch(join(dir, 'profile-state.db-wal'), schedule)
      walWatcher.on('error', () => undefined)
    } catch {
      // Not there right now; the folder watch re-attaches when Orca creates it.
    }
  }
  let dirWatcher: FSWatcher | null = null
  try {
    dirWatcher = watch(dir, (event, file) => {
      // Never react to -shm: reading touches it, which would feed back into another read.
      if (file === 'profile-state.db-wal') {
        if (event === 'rename') watchWal()
        schedule()
      } else if (file === 'profile-state.db') {
        schedule()
      }
    })
    dirWatcher.on('error', () => undefined)
  } catch {
    // No Orca state folder (another host layout): nothing to follow.
  }
  watchWal()
  // Watches register on the next loop turn; one more read covers a write made before that.
  schedule()
  return {
    current: () => focus,
    dispose: () => {
      if (timer) clearTimeout(timer)
      walWatcher?.close()
      dirWatcher?.close()
    }
  }
}

// What the person has in front in Orca: a native agent session tab or something else. The plugin
// API has no tab focus, so this reads Orca's own state files read-only and watches them for writes
// (no polling). Layout verified against Orca 1.4.316; anything unexpected reads as "cannot tell".
import { readFileSync, watch, type FSWatcher } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** What the focused workspace shows in front: a native agent session, or anything else. */
export type Focus =
  | {
      kind: 'agent'
      /** The agent's own session id (what its transcript file is named after). */
      sessionId: string
      /** Agent kind, e.g. `claude`. */
      agent: string
      /** Folder of the workspace the tab belongs to. */
      worktreePath: string | null
    }
  /** A terminal, browser or file tab, no tab, or a new chat whose agent has not started. */
  | { kind: 'none'; worktreePath: string | null }

/** Electron's userData folder for Orca. */
export function orcaDataDir(home = homedir()): string {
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

/** What is in front of the focused workspace; null when Orca's state does not say. Throws when a file cannot be read. */
export function readFocus(dataDir: string): Focus | null {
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
    return {
      worktreePath: worktreePathOf(db, worktree),
      entityId: active?.contentType === 'agent-session' && typeof active.entityId === 'string' ? (active.entityId as string) : null,
      agent: active?.agentSessionAgent as unknown
    }
  })
  if (!tab) return null
  const none: Focus = { kind: 'none', worktreePath: tab.worktreePath }
  if (!tab.entityId) return none

  const record = withDb(join(dataDir, 'agent-session-domain.db'), (db) =>
    db
      .prepare("SELECT adopted_native_id AS id, json_extract(record_json, '$.provider') AS provider FROM agent_session_records WHERE session_id = ?")
      .get(tab.entityId) as { id: string | null; provider: string | null } | undefined
  )
  const agent = record?.provider ?? (typeof tab.agent === 'string' ? tab.agent : null)
  // A brand-new chat has no agent session id until the agent starts.
  if (!record?.id || !agent) return none
  return { kind: 'agent', sessionId: record.id, agent, worktreePath: tab.worktreePath }
}

/** The Claude message id in an Orca branch point such as `claude:<session>:block%3A<message>%3A0`;
 *  null for any other form (other agents' branch points have not been seen yet). */
export function parseForkItem(itemId: string): string | null {
  const [provider, , part] = itemId.split(':')
  if (provider !== 'claude' || !part) return null
  const [kind, messageId] = decodeURIComponent(part).split(':')
  return kind === 'block' && messageId ? messageId : null
}

/** Where the agent session `nativeId` was branched off in Orca ("branch from this reply"): the
 *  agent kind, the parent's agent session id and the reply message. Null for a session that was not branched, or
 *  when Orca's records cannot be read. */
export function readForkOrigin(
  dataDir: string,
  nativeId: string
): { agent: string; parentSessionId: string; messageId: string } | null {
  try {
    return withDb(join(dataDir, 'agent-session-domain.db'), (db) => {
      const row = db
        .prepare("SELECT json_extract(record_json, '$.forkedFrom') AS fork FROM agent_session_records WHERE adopted_native_id = ?")
        .get(nativeId) as { fork: string | null } | undefined
      const fork = row?.fork ? (JSON.parse(row.fork) as { sessionId?: unknown; itemId?: unknown }) : null
      if (typeof fork?.sessionId !== 'string' || typeof fork.itemId !== 'string') return null
      const messageId = parseForkItem(fork.itemId)
      const parent = db
        .prepare('SELECT adopted_native_id AS id FROM agent_session_records WHERE session_id = ?')
        .get(fork.sessionId) as { id: string | null } | undefined
      return messageId && parent?.id ? { agent: 'claude', parentSessionId: parent.id, messageId } : null
    })
  } catch {
    return null
  }
}

/** Git worktree ids end in `::<path>`; folder workspaces (`folder:<id>`) keep their path in `folderWorkspaces`. */
function worktreePathOf(db: DatabaseSync, worktree: string): string | null {
  const sep = worktree.indexOf('::')
  if (sep >= 0) return worktree.slice(sep + 2)
  if (!worktree.startsWith('folder:')) return null
  const row = db.prepare("SELECT payload FROM profile_state_documents WHERE domain = 'folderWorkspaces'").get() as
    | { payload: string }
    | undefined
  const folders = row ? (JSON.parse(row.payload) as unknown) : null
  const match = Array.isArray(folders) ? folders.find((f) => f?.id === worktree.slice('folder:'.length)) : null
  return typeof match?.folderPath === 'string' ? match.folderPath : null
}

/**
 * Calls `onChange` with the focus whenever Orca writes its state and the answer differs from the
 * last one. A failed read (Orca mid-checkpoint) keeps the last answer. `read()` reads again now:
 * a new chat's agent session id lands in another file, so callers ask when an agent reports.
 */
export function watchFocus(
  dataDir: string,
  onChange: (focus: Focus | null) => void,
  // One SQLite write fires several events at once; a zero delay merges them without waiting.
  delayMs = 0
): { read: () => Focus | null; dispose: () => void } {
  let focus: Focus | null = null
  let last = 'null'
  const refresh = (notify: boolean) => {
    try {
      const next = readFocus(dataDir)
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
    read: () => {
      refresh(false)
      return focus
    },
    dispose: () => {
      if (timer) clearTimeout(timer)
      walWatcher?.close()
      dirWatcher?.close()
    }
  }
}

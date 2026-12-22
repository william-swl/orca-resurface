// Test fixture: an Orca data folder laid out like Orca 1.4.316 keeps it (see orca-focus.ts).
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type FakeOrca = {
  dir: string
  focus: (tabId: string) => void
  /** The new chat's agent starts and Orca records its agent session id. */
  startNewChat: (nativeId: string) => void
  /** Orca's "branch from this reply": a new session `childNative` branched off `orca-a` after Claude
   *  message `messageId`, recorded the way Orca 1.4.316 does. */
  branch: (childNative: string, messageId: string) => void
}

/** An Orca data folder with the tables Orca keeps: a terminal tab, native agent tabs `tab-a` (session
 *  `native-a`) and `tab-b` (`native-b`), and `tab-new`, a chat whose agent has not started. `tab-a` is in front.
 *  `folder` makes it a folder workspace, whose path Orca keeps apart from its id. */
export async function fakeOrca(
  worktreePath = '/work/sinter',
  at?: string,
  folder = false
): Promise<FakeOrca> {
  const dir = at ?? (await mkdtemp(join(tmpdir(), 'resurface-orca-')))
  const WT = folder ? 'folder:f-1' : `repo-1::${worktreePath}`
  await mkdir(join(dir, 'profiles', 'p1'), { recursive: true })
  await writeFile(join(dir, 'orca-profile-index.json'), JSON.stringify({ activeProfileId: 'p1' }))

  // Like Orca: WAL mode with the connection kept open, so tab switches land in the -wal file.
  const state = new DatabaseSync(join(dir, 'profiles', 'p1', 'profile-state.db'))
  state.exec('PRAGMA journal_mode = WAL')
  state.exec(
    'CREATE TABLE profile_state_document_parts (domain TEXT NOT NULL, part_key TEXT NOT NULL, ordinal INTEGER NOT NULL, payload TEXT NOT NULL, content_hash TEXT NOT NULL, PRIMARY KEY (domain, part_key))'
  )
  state.exec(
    'CREATE TABLE profile_state_documents (domain TEXT PRIMARY KEY NOT NULL, payload TEXT NOT NULL, domain_version INTEGER NOT NULL, revision INTEGER NOT NULL, updated_at INTEGER NOT NULL, content_hash TEXT NOT NULL)'
  )
  state
    .prepare("INSERT INTO profile_state_documents VALUES ('folderWorkspaces', ?, 1, 1, 0, '')")
    .run(JSON.stringify(folder ? [{ id: 'f-1', name: 'notes', folderPath: worktreePath }] : []))
  const put = (key: unknown[], value: unknown) =>
    state
      .prepare("INSERT OR REPLACE INTO profile_state_document_parts VALUES ('workspaceSession', ?, 0, ?, '')")
      .run(JSON.stringify(key), JSON.stringify(value))
  put(['activeWorktreeId'], WT)
  put(['activeGroupIdByWorktree', WT], 'g1')
  put(['unifiedTabs', WT], [
    { id: 'tab-term', entityId: 'tab-term', groupId: 'g1', contentType: 'terminal' },
    { id: 'tab-a', entityId: 'orca-a', groupId: 'g1', contentType: 'agent-session', agentSessionAgent: 'claude' },
    { id: 'tab-b', entityId: 'orca-b', groupId: 'g1', contentType: 'agent-session', agentSessionAgent: 'claude' },
    { id: 'tab-new', entityId: 'orca-new', groupId: 'g1', contentType: 'agent-session', agentSessionAgent: 'claude' }
  ])
  const focus = (tabId: string) => put(['tabGroups', WT], [{ id: 'g1', worktreeId: WT, activeTabId: tabId }])
  focus('tab-a')

  const sessions = new DatabaseSync(join(dir, 'agent-session-domain.db'))
  sessions.exec(
    "CREATE TABLE agent_session_records (session_id TEXT PRIMARY KEY, record_json TEXT NOT NULL, adopted_native_id TEXT GENERATED ALWAYS AS (json_extract(record_json, '$.providerHandleChain[#-1].handle.sessionId')) VIRTUAL)"
  )
  const record = (orcaId: string, native: string | null, extra: object = {}) =>
    sessions.prepare('INSERT INTO agent_session_records (session_id, record_json) VALUES (?, ?)').run(
      orcaId,
      JSON.stringify({
        provider: 'claude',
        providerHandleChain: native ? [{ handle: { provider: 'claude', sessionId: native } }] : [],
        ...extra
      })
    )
  record('orca-a', 'native-a')
  record('orca-b', 'native-b')
  record('orca-new', null)

  return {
    dir,
    focus,
    startNewChat: (nativeId) =>
      sessions
        .prepare('UPDATE agent_session_records SET record_json = ? WHERE session_id = ?')
        .run(JSON.stringify({ provider: 'claude', providerHandleChain: [{ handle: { provider: 'claude', sessionId: nativeId } }] }), 'orca-new'),
    branch: (childNative, messageId) => {
      const itemId = `claude:native-a:block%3A${messageId}%3A0`
      record(`orca-${childNative}`, childNative, {
        forkedFrom: { sessionId: 'orca-a', itemId, childBoundary: { kind: 'item', itemId }, plainName: true }
      })
    }
  }
}

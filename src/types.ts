export type EnvKind = 'git' | 'folder'

export type Language = 'en' | 'zh'

export type SummarizerMode = 'auto' | 'cli' | 'api' | 'off'

export type CliToolChoice = 'auto' | 'claude' | 'gemini' | 'codex'

/** `default` passes nothing and keeps the CLI's own effort. */
export type CliEffort = 'default' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export type ResurfaceSettings = {
  summarizerMode: SummarizerMode
  cliTool: CliToolChoice
  /** Passed to the chosen CLI as its model; empty keeps the CLI's default. */
  cliModel: string
  cliEffort: CliEffort
  /** HTTP(S) proxy for the summarizer CLIs; empty leaves the environment untouched. */
  proxyUrl: string
  apiBaseUrl: string
  apiModel: string
  language: Language
}

/** Session-level pinned note. Strictly human-owned: AI never writes to it. */
export type HumanNote = {
  id: string
  text: string
  done: boolean
  createdAt: number
}

export type GitSnapshot = {
  branch: string
  dirtyCount: number
  dirtyFiles: string[]
  ahead: number
  behind: number
  hasUpstream: boolean
  lastCommit: string
  capturedAt: number
}

export type ArtifactItem = {
  path: string
  name: string
  role: 'input' | 'output'
  kind: string
  modifiedAt?: number
}

/** One finished turn. `parent` is the round it continues; a parent other than `n - 1` is a fork. */
export type Round = {
  n: number
  title: string
  ask: string
  result: string
  parent: number | null
  /** Set when a person re-parented this round; the AI never overrides it. */
  parentManual: boolean
  /** Human-owned note on this round. Empty string when none. */
  note: string
  at: number
}

/** Rounds 1..upTo merged into one line once the session gets long. */
export type FoldedSegment = {
  upTo: number
  summary: string
}

export type SessionRecord = {
  key: string
  workspaceId: string | null
  workspaceName: string
  workspacePath: string | null
  terminalId: string | null
  terminalTitle: string | null
  sessionId: string | null
  agent: string | null
  envKind: EnvKind
  working: boolean
  /** How many of the transcript's turns are already recorded (or too old to be worth recording). */
  turnsSeen: number
  topic: string
  rounds: Round[]
  folded: FoldedSegment | null
  humanNotes: HumanNote[]
  gitSnapshot: GitSnapshot | null
  recentFiles: ArtifactItem[]
  summarizing: boolean
  /** Why the last recording failed, in the summarizer's own words (shortened). */
  lastError: string | null
  updatedAt: number
}

export type ResurfaceStatePayload = {
  activeKey: string | null
  record: SessionRecord | null
  settings: ResurfaceSettings
}

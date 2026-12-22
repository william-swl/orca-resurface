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

/** The emoji a person can put on a round, in the order their badges show. */
export const REACTIONS = ['question', 'important', 'done', 'rejected', 'love', 'celebrate', 'star'] as const

export type Reaction = (typeof REACTIONS)[number]

/** One finished turn. Rounds form a straight line: each continues the one before it. */
export type Round = {
  n: number
  title: string
  ask: string
  result: string
  /** Human-owned emoji on this round, in `REACTIONS` order. */
  reactions: Reaction[]
  /** Which of the transcript's turns (0-based) this round records; a branch copies rounds up to its turn. */
  turn: number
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
  /** Set on a session branched off another in Orca: the parent's topic and the round it branched after. */
  forkedFrom: { title: string; round: number } | null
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

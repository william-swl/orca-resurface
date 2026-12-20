export type SessionStatus = 'ready' | 'paused' | 'working' | 'done'

export type EnvKind = 'git' | 'folder'

export type SummarizerMode = 'auto' | 'cli' | 'api' | 'off'

export type CliToolChoice = 'auto' | 'claude' | 'gemini' | 'codex'

export type ResurfaceSettings = {
  summarizerMode: SummarizerMode
  cliTool: CliToolChoice
  apiBaseUrl: string
  apiModel: string
  minDurationSec: number
}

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

export type NextStep = {
  label: string
  prompt: string
}

export type Milestone = {
  round: number
  summary: string
  at: number
  durationSec?: number
}

export type AiBrief = {
  goal: string
  lastProgress: string
  gitNote?: string
  artifacts: ArtifactItem[]
  nextSteps: NextStep[]
  milestones: Milestone[]
  roundCount: number
  lastDurationSec?: number
  updatedAt: number
  provider: string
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
  status: SessionStatus
  statusManual: boolean
  /** Strictly human-owned notes. AI summarization must NEVER modify or overwrite this array. */
  humanNotes: HumanNote[]
  aiBrief: AiBrief | null
  gitSnapshot: GitSnapshot | null
  recentFiles: ArtifactItem[]
  summarizing: boolean
  lastError: string | null
  updatedAt: number
}

export type SessionSummaryItem = {
  key: string
  label: string
  status: SessionStatus
  noteCount: number
  hasGoal: boolean
  updatedAt: number
}

export type ResurfaceStatePayload = {
  activeKey: string | null
  record: SessionRecord | null
  workspaceSessions: SessionSummaryItem[]
  settings: ResurfaceSettings
}

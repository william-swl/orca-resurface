// Shared fixture for panel tests and `orca plugin check` scenarios: the prototype's example session.
// Times are relative to when it is built, so "how long ago" reads the same on every run.
import type { ResurfaceSettings, Round, SessionRecord } from './types'

export const SAMPLE_SETTINGS: ResurfaceSettings = {
  summarizerMode: 'auto',
  cliTool: 'auto',
  cliModel: '',
  cliEffort: 'default',
  proxyUrl: '',
  apiBaseUrl: '',
  apiModel: 'gpt-4o-mini',
  language: 'en'
}

/** How many minutes before now each example round finished, as in the prototype. */
const MINUTES_AGO = [38, 31, 22, 14, 9, 2]

function round(n: number, title: string, extra: Partial<Round> = {}): Round {
  return {
    n,
    title,
    ask: '',
    result: '',
    reactions: [],
    turn: n - 1,
    at: Date.now() - MINUTES_AGO[n - 1] * 60_000,
    ...extra
  }
}

export function sampleRecord(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    key: 's:demo-1',
    workspaceId: 'ws-1',
    workspaceName: 'orca-resurface',
    workspacePath: '/tmp/orca-resurface',
    terminalId: 'term-1',
    terminalTitle: 'claude',
    sessionId: 'demo-1',
    agent: 'claude',
    envKind: 'git',
    working: false,
    turnsSeen: 6,
    topic: 'Fix duplicate notes',
    rounds: [
      round(1, 'Repro: rapid Save makes two notes'),
      round(2, 'Found: Save has no re-entry guard'),
      round(3, 'Fix: add guard, 12 tests pass', { reactions: ['done', 'celebrate'] }),
      round(4, 'Old-data migration hits ID clash'),
      round(5, 'Back to: why was the edit flow missed?', {
        reactions: ['question', 'star'],
        ask: 'Why did round 2 miss duplicate submits in the edit flow?',
        result: 'Edit uses a separate save path; only create was tested.'
      }),
      round(6, 'Added the guard to the edit flow')
    ],
    folded: null,
    humanNotes: [{ id: 'n1', text: 'Keep both notes if their IDs differ.', done: false, createdAt: 1000 }],
    forkedFrom: null,
    gitSnapshot: {
      branch: 'fix/notes',
      dirtyCount: 2,
      dirtyFiles: ['src/panel.tsx'],
      ahead: 0,
      behind: 0,
      hasUpstream: false,
      lastCommit: 'abc1234 init',
      capturedAt: 2000
    },
    recentFiles: [],
    summarizing: false,
    lastError: null,
    updatedAt: 2000,
    ...overrides
  }
}

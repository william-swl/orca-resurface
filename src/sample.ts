// Shared fixture for panel tests and `orca plugin check` scenarios: the prototype's example session.
import type { ResurfaceSettings, Round, SessionRecord } from './types'

export const SAMPLE_SETTINGS: ResurfaceSettings = {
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

function round(n: number, parent: number | null, title: string, extra: Partial<Round> = {}): Round {
  return {
    n,
    title,
    ask: '',
    result: '',
    parent,
    parentManual: false,
    note: '',
    at: Date.UTC(2026, 11, 20, 10, n * 5),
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
    mark: null,
    pendingRound: false,
    turnSeq: 6,
    topic: 'Fix duplicate notes',
    rounds: [
      round(1, null, 'Repro: rapid Save makes two notes'),
      round(2, 1, 'Found: Save has no re-entry guard'),
      round(3, 2, 'Fix: add guard, 12 tests pass', { note: 'recheck after merge' }),
      round(4, 3, 'Old-data migration hits ID clash'),
      round(5, 2, 'Back to: why was the edit flow missed?', {
        ask: 'Why did round 2 miss duplicate submits in the edit flow?',
        result: 'Edit uses a separate save path; only create was tested.'
      }),
      round(6, 5, 'Added the guard to the edit flow')
    ],
    folded: null,
    humanNotes: [{ id: 'n1', text: 'Keep both notes if their IDs differ.', done: false, createdAt: 1000 }],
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

import { defineCheck } from 'orca/testing'

const sampleGitRecord = {
  key: 's:git-demo',
  workspaceId: 'ws-git',
  workspaceName: 'payments',
  workspacePath: '/tmp/payments',
  terminalId: 'term-1',
  terminalTitle: 'claude',
  sessionId: 'git-demo',
  agent: 'claude',
  envKind: 'git',
  status: 'ready',
  statusManual: false,
  humanNotes: [{ id: 'n1', text: '合并前再核对一下灰度 Redis TTL', done: false, createdAt: 1000 }],
  aiBrief: {
    goal: '重构订单支付回调的重试机制，消除重复扣款竞态',
    lastProgress: '全量 32 个集成测试已通过，改动尚未 commit。',
    gitNote: '最近提交：refactor: extract lock guard；测试已全绿。',
    artifacts: [],
    nextSteps: [
      { label: 'Review diff 并生成 commit message', prompt: '请先总结当前 git diff' }
    ],
    milestones: [{ round: 8, summary: '修复锁续期竞态，测试 32/32 通过', at: 2000 }],
    roundCount: 8,
    lastDurationSec: 372,
    updatedAt: 2000,
    provider: 'cli:claude'
  },
  gitSnapshot: {
    branch: 'feat/pay-idempotency',
    dirtyCount: 4,
    dirtyFiles: ['src/pay.ts'],
    ahead: 1,
    behind: 0,
    hasUpstream: true,
    lastCommit: 'abc1234 refactor: extract lock guard',
    capturedAt: 2000
  },
  recentFiles: [],
  summarizing: false,
  lastError: null,
  updatedAt: 2000
}

export default defineCheck({
  empty: {},
  gitSession: {
    storage: {
      'sessions:index': ['s:git-demo'],
      'session:s:git-demo': sampleGitRecord
    },
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-git',
        branch: 'feat/pay-idempotency',
        displayName: 'payments',
        terminals: [{ id: 'term-1', title: 'claude' }]
      },
      'agents.list': {
        agents: [
          {
            terminalId: 'term-1',
            title: 'claude',
            agent: 'claude',
            state: 'waiting',
            stateStartedAt: 1000,
            sessionId: 'git-demo'
          }
        ]
      }
    }
  }
})

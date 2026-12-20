import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { ResurfaceStatePayload, SessionRecord } from './types'

function makeSampleRecord(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    key: 's:demo-1',
    workspaceId: 'ws-1',
    workspaceName: 'orca-resurface',
    workspacePath: '/Users/william/projects/orca-resurface',
    terminalId: 'term-1',
    terminalTitle: 'claude',
    sessionId: 'demo-1',
    agent: 'claude',
    envKind: 'git',
    status: 'ready',
    statusManual: false,
    humanNotes: [{ id: 'n1', text: '留着核对灰度配置', done: false, createdAt: 1000 }],
    aiBrief: {
      goal: '重构支付回调重试逻辑，消除竞态',
      lastProgress: '全量 32 个集成测试已通过，改动尚未提交。',
      gitNote: '最近提交：refactor: extract lock guard',
      artifacts: [],
      nextSteps: [{ label: '查看 diff 并提交', prompt: '请先总结当前 git diff' }],
      milestones: [{ round: 1, summary: '测试全绿', at: 2000 }],
      roundCount: 1,
      lastDurationSec: 45,
      updatedAt: 2000,
      provider: 'cli:claude'
    },
    gitSnapshot: {
      branch: 'feat/pay-retry',
      dirtyCount: 3,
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
    updatedAt: 2000,
    ...overrides
  }
}

test('renders brief, adds human note, and fills next step prompt', async () => {
  let record = makeSampleRecord()
  const filledPrompts: string[] = []

  const payload = (): ResurfaceStatePayload => ({
    activeKey: record.key,
    record,
    workspaceSessions: [
      {
        key: record.key,
        label: 'claude',
        status: record.status,
        noteCount: record.humanNotes.filter((n) => !n.done).length,
        hasGoal: true,
        updatedAt: record.updatedAt
      }
    ],
    settings: {
      summarizerMode: 'auto',
      cliTool: 'auto',
      apiBaseUrl: '',
      apiModel: 'gpt-4o-mini',
      minDurationSec: 10
    }
  })

  const host = mockHost({
    requests: {
      'resurface.getState': () => payload(),
      'resurface.addNote': ({ text }) => {
        record = {
          ...record,
          humanNotes: [
            { id: 'n2', text, done: false, createdAt: 3000 },
            ...record.humanNotes
          ]
        }
        return { record }
      },
      'resurface.fillPrompt': ({ prompt }) => {
        filledPrompts.push(prompt)
        return { sent: true, message: '已填入当前会话输入框' }
      }
    }
  })

  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /重构支付回调重试逻辑/ }))
  assert.ok(view.find({ text: /feat\/pay-retry/ }))
  assert.ok(view.find({ label: '留着核对灰度配置' }))

  await view.type({ label: '添加备注' }, '周三前发 PR', { submit: true })
  assert.ok(view.find({ label: '周三前发 PR' }))

  await view.press({ text: '填入' })
  assert.deepEqual(filledPrompts, ['请先总结当前 git diff'])
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

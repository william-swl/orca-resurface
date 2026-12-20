import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

test('adds, toggles, and preserves human notes across AI refresh', async () => {
  const host = mockHost({
    settings: { summarizerMode: 'off' },
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'feat/pay-retry',
        displayName: 'payments',
        terminals: [{ id: 'term-1', title: 'claude' }]
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-1',
            kind: 'worktree',
            name: 'payments',
            path: '/tmp/nonexistent-resurface-test',
            branch: 'feat/pay-retry',
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'agents.list': {
        agents: [
          {
            terminalId: 'term-1',
            title: 'claude',
            agent: 'claude',
            state: 'waiting',
            stateStartedAt: 1000,
            sessionId: 'sess-1'
          }
        ]
      },
      'terminal.read': {
        lines: ['Running payment retry tests...', '32 passed'],
        truncated: false
      }
    }
  })

  const worker = await mountWorker(main, { host })

  const initial = await worker.request('resurface.getState')
  assert.equal(initial.activeKey, 's:sess-1')
  assert.ok(initial.record)

  // Add a human note
  const added = await worker.request('resurface.addNote', {
    key: 's:sess-1',
    text: '合并前核对灰度 Redis TTL'
  })
  assert.equal(added.record.humanNotes.length, 1)
  assert.equal(added.record.humanNotes[0].text, '合并前核对灰度 Redis TTL')
  assert.equal(added.record.humanNotes[0].done, false)

  // Trigger refresh (AI brief update) and verify human notes are untouched
  const refreshed = await worker.request('resurface.refresh', {
    key: 's:sess-1',
    forceAi: true
  })
  assert.ok(refreshed.record.aiBrief)
  assert.equal(refreshed.record.humanNotes.length, 1)
  assert.equal(refreshed.record.humanNotes[0].text, '合并前核对灰度 Redis TTL')

  // Toggle note done
  const toggled = await worker.request('resurface.toggleNote', {
    key: 's:sess-1',
    noteId: added.record.humanNotes[0].id
  })
  assert.equal(toggled.record.humanNotes[0].done, true)

  // Update status manually
  const paused = await worker.request('resurface.setStatus', {
    key: 's:sess-1',
    status: 'paused'
  })
  assert.equal(paused.record.status, 'paused')
  assert.equal(paused.record.statusManual, true)

  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('fills suggested prompt into terminal without pressing enter', async () => {
  const host = mockHost({
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'demo',
        terminals: [{ id: 'term-9', title: 'codex' }]
      },
      'terminal.sendText': { accepted: true }
    }
  })

  const worker = await mountWorker(main, { host })
  const res = await worker.request('resurface.fillPrompt', {
    key: 't:term-9',
    prompt: '请帮我总结当前 diff'
  })
  assert.equal(res.sent, true)
  assert.deepEqual(host.callsOf('terminal.sendText'), [
    { terminalId: 'term-9', text: '请帮我总结当前 diff', enter: false }
  ])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

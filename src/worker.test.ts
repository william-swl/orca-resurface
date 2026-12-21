import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const KEY = 's:sess-1'

function makeHost(overrides: { terminalLines?: string[]; settings?: Record<string, string | number> } = {}) {
  return mockHost({
    settings: { summarizerMode: 'off', minDurationSec: 0, ...overrides.settings },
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
        lines: overrides.terminalLines ?? ['Running payment retry tests...', '32 passed'],
        truncated: false
      }
    }
  })
}

/** `resurface.record` returns at once; wait for the recording it started (or any running one). */
async function recorded(worker: Awaited<ReturnType<typeof mountWorker>>, rounds: number) {
  await worker.request('resurface.record', { key: KEY })
  for (let i = 0; i < 200; i += 1) {
    const { record } = await worker.request('resurface.getState')
    if (record && !record.summarizing && (record.lastError || (record.rounds.length >= rounds && !record.pendingRound))) {
      return { record }
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  throw new Error('recording did not settle')
}

const turn = (state: 'working' | 'waiting', receivedAt: number) => ({
  workspaceId: 'ws-1',
  paneKey: 'pane-1',
  terminalId: 'term-1',
  sessionId: 'sess-1',
  title: 'claude',
  state,
  receivedAt
})

test('a finished turn becomes a round; a second one continues from it', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  const initial = await worker.request('resurface.getState')
  assert.equal(initial.activeKey, KEY)
  assert.equal(initial.record?.rounds.length, 0)
  assert.equal(initial.settings.language, 'en')

  await worker.emit('agent.status.changed', turn('working', 1000))
  await worker.emit('agent.status.changed', turn('waiting', 61000))
  // Recording runs in the background; asking again waits for it through the same lock.
  const first = await recorded(worker, 1)
  assert.equal(first.record.rounds.length, 1)
  assert.equal(first.record.rounds[0].n, 1)
  assert.equal(first.record.rounds[0].parent, null)
  assert.equal(first.record.rounds[0].title, '32 passed')
  assert.equal(first.record.pendingRound, false)
  assert.equal(first.record.working, false)

  await worker.emit('agent.status.changed', turn('working', 70000))
  await worker.emit('agent.status.changed', turn('waiting', 130000))
  const second = await recorded(worker, 2)
  assert.equal(second.record.rounds.length, 2)
  assert.equal(second.record.rounds[1].parent, 1)
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('waiting followed by done is one turn, not two rounds', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await worker.emit('agent.status.changed', turn('working', 1000))
  await worker.emit('agent.status.changed', turn('waiting', 61000))
  await recorded(worker, 1)
  await worker.emit('agent.status.changed', { ...turn('waiting', 62000), state: 'done' })
  const after = await recorded(worker, 1)
  assert.equal(after.record.rounds.length, 1)
  await worker.deactivate()
})

test('a turn that ends while the previous one is still being recorded is not lost', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await worker.emit('agent.status.changed', turn('working', 1000))
  await worker.emit('agent.status.changed', turn('waiting', 61000)) // starts recording in the background
  await worker.emit('agent.status.changed', turn('working', 62000))
  await worker.emit('agent.status.changed', turn('waiting', 122000)) // ends mid-recording
  const after = await recorded(worker, 2)
  assert.equal(after.record.rounds.length, 2)
  assert.equal(after.record.pendingRound, false)
  await worker.deactivate()
})

test('several turns ending in quick succession are all recorded, in order', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  for (let i = 0; i < 3; i += 1) {
    await worker.emit('agent.status.changed', turn('working', 1000 + i * 100000))
    await worker.emit('agent.status.changed', turn('waiting', 61000 + i * 100000))
  }
  const after = await recorded(worker, 3)
  assert.deepEqual(after.record.rounds.map((r) => [r.n, r.parent]), [[1, null], [2, 1], [3, 2]])
  assert.equal(after.record.turnSeq, 3)
  assert.equal(after.record.pendingRound, false)
  await worker.deactivate()
})

test('asking to record with nothing pending does not add a round', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  const first = await recorded(worker, 1)
  assert.equal(first.record.rounds.length, 1)
  const again = await recorded(worker, 1)
  assert.equal(again.record.rounds.length, 1)
  await worker.deactivate()
})

test('short turns after the first round are skipped', async () => {
  const worker = await mountWorker(main, {
    host: makeHost({ settings: { minDurationSec: 10 } })
  })
  await worker.request('resurface.getState')
  await recorded(worker, 1)
  await worker.emit('agent.status.changed', turn('working', 1000))
  await worker.emit('agent.status.changed', turn('waiting', 3000))
  const after = await recorded(worker, 1)
  assert.equal(after.record.rounds.length, 1)
  await worker.deactivate()
})

test('human notes, round notes and manual parents survive new rounds; the AI never rewrites them', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await recorded(worker, 1)
  for (let i = 0; i < 2; i += 1) {
    await worker.emit('agent.status.changed', turn('working', 1000 + i * 100000))
    await worker.emit('agent.status.changed', turn('waiting', 61000 + i * 100000))
    await recorded(worker, 2 + i)
  }

  const noted = await worker.request('resurface.addNote', { key: KEY, text: 'check Redis TTL' })
  assert.equal(noted.record.humanNotes[0].text, 'check Redis TTL')
  const toggled = await worker.request('resurface.toggleNote', {
    key: KEY,
    noteId: noted.record.humanNotes[0].id
  })
  assert.equal(toggled.record.humanNotes[0].done, true)

  await worker.request('resurface.setRoundNote', { key: KEY, n: 2, note: 'recheck this' })
  const moved = await worker.request('resurface.setParent', { key: KEY, n: 3, parent: 1 })
  assert.equal(moved.record.rounds[2].parent, 1)
  assert.equal(moved.record.rounds[2].parentManual, true)
  // An illegal move is ignored.
  const bad = await worker.request('resurface.setParent', { key: KEY, n: 2, parent: 3 })
  assert.equal(bad.record.rounds[1].parent, 1)

  await worker.emit('agent.status.changed', turn('working', 500000))
  await worker.emit('agent.status.changed', turn('waiting', 560000))
  const later = await recorded(worker, 4)
  assert.equal(later.record.rounds.length, 4)
  assert.equal(later.record.humanNotes[0].text, 'check Redis TTL')
  assert.equal(later.record.rounds[1].note, 'recheck this')
  assert.equal(later.record.rounds[2].parent, 1)
  assert.equal(later.record.rounds[2].parentManual, true)

  const cleared = await worker.request('resurface.setRoundNote', { key: KEY, n: 2, note: '' })
  assert.equal(cleared.record.rounds[1].note, '')
  const deleted = await worker.request('resurface.deleteNote', {
    key: KEY,
    noteId: noted.record.humanNotes[0].id
  })
  assert.equal(deleted.record.humanNotes.length, 0)
  await worker.deactivate()
})

test('a manual mark is cleared when the agent starts working again', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  const marked = await worker.request('resurface.setMark', { key: KEY, mark: 'snoozed' })
  assert.equal(marked.record.mark, 'snoozed')
  await worker.emit('agent.status.changed', turn('working', 1000))
  const state = await worker.request('resurface.getState')
  assert.equal(state.record?.working, true)
  assert.equal(state.record?.mark, null)
  await worker.deactivate()
})

test('when the summarizer is wanted but unavailable the turn stays pending for a retry', async () => {
  const worker = await mountWorker(main, {
    host: makeHost({ settings: { summarizerMode: 'api' } })
  })
  await worker.request('resurface.getState')
  const failed = await recorded(worker, 1)
  assert.equal(failed.record.rounds.length, 0)
  assert.equal(failed.record.lastError, 'api: not configured (set the API base URL and key)')
  assert.equal(failed.record.summarizing, false)
  await worker.deactivate()
})

test('records without a rounds list (an older layout) are ignored', async () => {
  const host = mockHost({
    storage: { [`session:${KEY}`]: { key: KEY, aiBrief: { goal: 'old' } } },
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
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
            stateStartedAt: 1,
            sessionId: 'sess-1'
          }
        ]
      }
    }
  })
  const worker = await mountWorker(main, { host })
  const state = await worker.request('resurface.getState')
  assert.deepEqual(state.record?.rounds, [])
  await worker.deactivate()
})

test('the record request returns at once and the result arrives as a panel update', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  const answer = await worker.request('resurface.record', { key: KEY })
  assert.equal(answer.record.rounds.length, 0)
  const done = await recorded(worker, 1)
  assert.equal(done.record.rounds.length, 1)
  const updates = worker.posts.filter((p) => p.event === 'resurface.updated')
  assert.ok(updates.length > 0)
  const last = updates[updates.length - 1].payload as { record: { rounds: unknown[]; summarizing: boolean } }
  assert.equal(last.record.rounds.length, 1)
  assert.equal(last.record.summarizing, false)
  await worker.deactivate()
})

test('a recording flag left behind by a restarted worker is cleared', async () => {
  const host = mockHost({
    storage: {
      [`session:${KEY}`]: {
        key: KEY,
        rounds: [],
        summarizing: true,
        humanNotes: [],
        mark: null,
        working: false,
        pendingRound: false,
        turnSeq: 0
      }
    },
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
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
            stateStartedAt: 1,
            sessionId: 'sess-1'
          }
        ]
      }
    }
  })
  const worker = await mountWorker(main, { host })
  const state = await worker.request('resurface.getState')
  assert.equal(state.record?.summarizing, false)
  await worker.deactivate()
})

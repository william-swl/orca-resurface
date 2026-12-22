import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { JsonValue } from 'orca'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { fakeOrca } from './fake-orca'
import { orcaDataDir } from './orca-focus'
import * as main from './worker'

const KEY = 's:sess-1'

function makeHost(overrides: { settings?: Record<string, string | number>; storage?: Record<string, JsonValue> } = {}) {
  return mockHost({
    settings: { summarizerMode: 'off', ...overrides.settings },
    storage: overrides.storage,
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
      }
    }
  })
}

const home = await mkdtemp(join(tmpdir(), 'resurface-worker-'))
process.env.HOME = home

/** Writes the agent transcript with `turns` finished question/answer pairs. */
async function transcript(turns: number, pending = false): Promise<void> {
  const dir = join(home, '.claude', 'projects', '-tmp-payments')
  await mkdir(dir, { recursive: true })
  const lines: string[] = []
  for (let i = 1; i <= turns; i += 1) {
    lines.push(JSON.stringify({ type: 'user', message: { content: `question ${i}` } }))
    if (i < turns || !pending) {
      lines.push(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: `answer ${i}` }] } }))
    }
  }
  await writeFile(join(dir, 'sess-1.jsonl'), lines.join('\n'))
}

/** `resurface.record` returns at once; wait until the recording it started has settled. */
async function settled(worker: Awaited<ReturnType<typeof mountWorker>>, rounds: number) {
  await worker.request('resurface.record', { key: KEY })
  for (let i = 0; i < 400; i += 1) {
    const { record } = await worker.request('resurface.getState')
    if (record && !record.summarizing && (record.lastError || record.rounds.length >= rounds)) {
      return { record }
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('recording did not settle')
}

const turn = (state: 'working' | 'waiting' | 'blocked', receivedAt: number) => ({
  workspaceId: 'ws-1',
  paneKey: 'pane-1',
  terminalId: 'term-1',
  sessionId: 'sess-1',
  title: 'claude',
  state,
  receivedAt
})

async function finishTurn(worker: Awaited<ReturnType<typeof mountWorker>>, at: number) {
  await worker.emit('agent.status.changed', turn('working', at))
  await worker.emit('agent.status.changed', turn('waiting', at + 60000))
}

test('each question in the transcript becomes the next round, remembering its turn', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  const initial = await worker.request('resurface.getState')
  assert.equal(initial.activeKey, KEY)
  assert.equal(initial.settings.language, 'en')

  await transcript(1)
  await finishTurn(worker, 1000)
  const first = await settled(worker, 1)
  assert.equal(first.record.rounds.length, 1)
  assert.equal(first.record.rounds[0].title, 'question 1')
  assert.equal(first.record.rounds[0].result, 'answer 1')
  assert.equal(first.record.rounds[0].turn, 0)
  assert.equal(first.record.turnsSeen, 1)
  assert.equal(first.record.working, false)

  await transcript(2)
  await finishTurn(worker, 100000)
  const second = await settled(worker, 2)
  assert.deepEqual(second.record.rounds.map((r) => [r.n, r.turn, r.title]), [
    [1, 0, 'question 1'],
    [2, 1, 'question 2']
  ])
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('short questions are rounds too', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(3)
  await finishTurn(worker, 1000)
  const after = await settled(worker, 3)
  assert.equal(after.record.rounds.length, 3)
  await worker.deactivate()
})

test('waiting followed by done is one turn, not two rounds', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(1)
  await finishTurn(worker, 1000)
  await settled(worker, 1)
  await worker.emit('agent.status.changed', { ...turn('waiting', 62000), state: 'done' })
  const after = await settled(worker, 1)
  assert.equal(after.record.rounds.length, 1)
  await worker.deactivate()
})

test('the question the agent is still answering is not a round yet', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(2)
  await worker.emit('agent.status.changed', turn('working', 1000))
  const mid = await settled(worker, 1)
  assert.equal(mid.record.rounds.length, 1)
  assert.equal(mid.record.working, true)
  await worker.emit('agent.status.changed', turn('waiting', 61000))
  const after = await settled(worker, 2)
  assert.equal(after.record.rounds.length, 2)
  await worker.deactivate()
})

test('blocked mid-turn neither records nor stops the working state', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(1)
  await worker.emit('agent.status.changed', turn('working', 1000))
  await worker.emit('agent.status.changed', turn('blocked', 2000))
  const state = await worker.request('resurface.getState')
  assert.equal(state.record?.working, true)
  assert.equal(state.record?.rounds.length, 0)
  await worker.deactivate()
})

test('an idle session reported at startup records nothing by itself', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(5)
  await worker.emit('agent.status.changed', turn('waiting', 1000))
  await new Promise((resolve) => setTimeout(resolve, 50))
  const state = await worker.request('resurface.getState')
  assert.equal(state.record?.rounds.length, 0)
  await worker.deactivate()
})

test('a long session met for the first time only records its latest turns', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(20)
  const after = await settled(worker, 12)
  assert.equal(after.record.rounds.length, 12)
  assert.equal(after.record.rounds[0].title, 'question 9')
  assert.equal(after.record.rounds[0].turn, 8)
  assert.equal(after.record.rounds[11].title, 'question 20')
  assert.equal(after.record.turnsSeen, 20)
  await worker.deactivate()
})

test('asking to record with nothing new does not add a round', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(1)
  await settled(worker, 1)
  const again = await settled(worker, 1)
  assert.equal(again.record.rounds.length, 1)
  await worker.deactivate()
})

test('pinned notes and reactions survive new rounds; the AI never rewrites them', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await transcript(3)
  await settled(worker, 3)

  const noted = await worker.request('resurface.addNote', { key: KEY, text: 'check Redis TTL' })
  assert.equal(noted.record.humanNotes[0].text, 'check Redis TTL')
  const toggled = await worker.request('resurface.toggleNote', {
    key: KEY,
    noteId: noted.record.humanNotes[0].id
  })
  assert.equal(toggled.record.humanNotes[0].done, true)

  await worker.request('resurface.toggleReaction', { key: KEY, n: 2, reaction: 'star' })
  const reacted = await worker.request('resurface.toggleReaction', { key: KEY, n: 2, reaction: 'question' })
  assert.deepEqual(reacted.record.rounds[1].reactions, ['question', 'star'])

  await transcript(4)
  await finishTurn(worker, 500000)
  const later = await settled(worker, 4)
  assert.equal(later.record.rounds.length, 4)
  assert.equal(later.record.humanNotes[0].text, 'check Redis TTL')
  assert.deepEqual(later.record.rounds[1].reactions, ['question', 'star'])

  const cleared = await worker.request('resurface.toggleReaction', { key: KEY, n: 2, reaction: 'star' })
  assert.deepEqual(cleared.record.rounds[1].reactions, ['question'])
  const deleted = await worker.request('resurface.deleteNote', {
    key: KEY,
    noteId: noted.record.humanNotes[0].id
  })
  assert.equal(deleted.record.humanNotes.length, 0)
  await worker.deactivate()
})

test('when the summarizer is wanted but unavailable nothing is lost and the reason is shown', async () => {
  const worker = await mountWorker(main, {
    host: makeHost({ settings: { summarizerMode: 'api' } })
  })
  await worker.request('resurface.getState')
  await transcript(1)
  const failed = await settled(worker, 1)
  assert.equal(failed.record.rounds.length, 0)
  assert.equal(failed.record.turnsSeen, 0)
  assert.equal(failed.record.lastError, 'api: not configured (set the API base URL and key)')
  assert.equal(failed.record.summarizing, false)
  await worker.deactivate()
})

test('a missing transcript is reported instead of recording something wrong', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await rm(join(home, '.claude', 'projects', '-tmp-payments', 'sess-1.jsonl'), { force: true })
  const state = await settled(worker, 1)
  assert.equal(state.record.rounds.length, 0)
  assert.match(state.record.lastError ?? '', /transcript for session sess-1 not found/)
  await worker.deactivate()
})

test('records of an older layout are ignored', async () => {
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

test('a branching-timeline record (rounds with parents and notes) is ignored', async () => {
  const old = {
    key: KEY,
    turnsSeen: 1,
    rounds: [{ n: 1, title: 'old', ask: '', result: '', parent: null, parentManual: false, note: 'x', at: 1 }]
  }
  const host = makeHost({ storage: { [`session:${KEY}`]: old } })
  const worker = await mountWorker(main, { host })
  const state = await worker.request('resurface.getState')
  assert.deepEqual(state.record?.rounds, [])
  await worker.deactivate()
})

test('the record request returns at once and the result arrives as a panel update', async () => {
  await transcript(1)
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  const answer = await worker.request('resurface.record', { key: KEY })
  assert.equal(answer.record.rounds.length, 0)
  const done = await settled(worker, 1)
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
        working: false,
        turnsSeen: 0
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

test('the focused terminal decides the session, and the header names the project', async () => {
  const host = mockHost({
    settings: { summarizerMode: 'off' },
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'main',
        terminals: [
          { id: 'term-focus', title: 'codex' },
          { id: 'term-other', title: 'claude' }
        ]
      },
      'workspace.list': {
        workspaces: [
          {
            id: 'ws-1',
            kind: 'worktree',
            name: 'main',
            project: 'Resurface',
            path: '/tmp/nonexistent-resurface-test',
            branch: 'main',
            hostId: 'local'
          }
        ],
        truncated: false
      },
      'agents.list': {
        agents: [
          { terminalId: 'term-other', title: 'claude', agent: 'claude', state: 'working', stateStartedAt: 9000, sessionId: 'sess-other' },
          { terminalId: 'term-focus', title: 'codex', agent: 'codex', state: 'waiting', stateStartedAt: 1000, sessionId: 'sess-focus' }
        ]
      }
    }
  })
  const worker = await mountWorker(main, { host })
  const state = await worker.request('resurface.getState')
  assert.equal(state.activeKey, 's:sess-focus')
  assert.equal(state.record?.workspaceName, 'Resurface')
  await worker.deactivate()
})

test('the native agent tab in front decides the session, and switching tabs updates the panel', async () => {
  // Same folder as the workspace in makeHost; the tabs' sessions are not in its agents list.
  const orca = await fakeOrca('/tmp/nonexistent-resurface-test', orcaDataDir())
  const worker = await mountWorker(main, { host: makeHost() })
  const state = await worker.request('resurface.getState')
  assert.equal(state.activeKey, 's:native-a')
  assert.equal(state.record?.agent, 'claude')

  orca.focus('tab-b')
  const pushedB = async () =>
    worker.posts.some((p) => (p.payload as { activeKey?: string } | undefined)?.activeKey === 's:native-b')
  for (let i = 0; i < 500 && !(await pushedB()); i += 1) await new Promise((r) => setTimeout(r, 10))
  assert.ok(await pushedB())

  await worker.deactivate()
  await rm(orca.dir, { recursive: true, force: true })
})

test('a terminal, browser or file tab in front shows no session, not the last active one', async () => {
  const orca = await fakeOrca('/tmp/nonexistent-resurface-test', orcaDataDir())
  orca.focus('tab-term')
  // makeHost still lists an agent in term-1 that would otherwise be chosen.
  const worker = await mountWorker(main, { host: makeHost() })
  const state = await worker.request('resurface.getState')
  assert.equal(state.activeKey, null)
  assert.equal(state.record, null)
  await worker.deactivate()
  await rm(orca.dir, { recursive: true, force: true })
})

test('a new chat shows no session until its agent starts, then its own', async () => {
  const orca = await fakeOrca('/tmp/nonexistent-resurface-test', orcaDataDir())
  orca.focus('tab-new')
  const worker = await mountWorker(main, { host: makeHost() })
  assert.equal((await worker.request('resurface.getState')).activeKey, null)

  // The first message starts the agent: Orca records its id elsewhere and reports the agent working.
  orca.startNewChat('native-new')
  await worker.emit('agent.status.changed', {
    workspaceId: 'ws-1',
    paneKey: 'pane-new',
    sessionId: 'native-new',
    state: 'working',
    receivedAt: 1000
  })
  const last = worker.posts.at(-1)?.payload as { activeKey?: string; record?: { rounds: unknown[] } }
  assert.equal(last.activeKey, 's:native-new')
  assert.deepEqual(last.record?.rounds, [])
  await worker.deactivate()
  await rm(orca.dir, { recursive: true, force: true })
})

test('a native agent tab of another workspace does not take over', async () => {
  const orca = await fakeOrca('/somewhere/else', orcaDataDir())
  const worker = await mountWorker(main, { host: makeHost() })
  assert.equal((await worker.request('resurface.getState')).activeKey, KEY)
  await worker.deactivate()
  await rm(orca.dir, { recursive: true, force: true })
})

test('a turn ends when the main agent is done, even while the pane still runs background commands', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.request('resurface.getState')
  await worker.emit('agent.status.changed', turn('working', 1000))
  assert.equal((await worker.request('resurface.getState')).record?.working, true)
  await worker.emit('agent.status.changed', {
    ...turn('working', 61000),
    mainAgent: { state: 'done', stateStartedAt: 61000 }
  })
  assert.equal((await worker.request('resurface.getState')).record?.working, false)
  await worker.deactivate()
})

test('a record first created by an agent event still learns the agent kind', async () => {
  const worker = await mountWorker(main, { host: makeHost() })
  await worker.emit('agent.status.changed', turn('working', 1000))
  assert.equal((await worker.request('resurface.getState')).record?.agent, 'claude')
  await worker.deactivate()
})

/** A host whose workspace is a real git repo on `main`; `name` is what workspace.list reports ('' = workspace not listed). */
async function gitHost(name: string, storage?: (repo: string) => Record<string, JsonValue>) {
  const repo = await mkdtemp(join(tmpdir(), 'resurface-repo-'))
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init'], { cwd: repo })
  const host = mockHost({
    settings: { summarizerMode: 'off' },
    ...(storage ? { storage: storage(repo) } : {}),
    results: {
      'workspace.readContext': {
        workspaceId: 'ws-1',
        branch: 'main',
        displayName: 'main',
        terminals: [{ id: 'term-1', title: 'main' }]
      },
      'workspace.list': {
        workspaces: name
          ? [{ id: 'ws-1', kind: 'worktree', name, path: repo, branch: 'main', hostId: 'local' }]
          : [],
        truncated: false
      },
      'agents.list': {
        agents: [
          { terminalId: 'term-1', title: 'main', agent: 'claude', state: 'waiting', stateStartedAt: 1000, sessionId: 'sess-1' }
        ]
      }
    }
  })
  return { host, repo }
}

test('a git record created by an agent event already has its branch', async () => {
  const { host } = await gitHost('sinter')
  const worker = await mountWorker(main, { host })
  await worker.emit('agent.status.changed', { ...turn('waiting', 1000), title: 'main' })
  const record = (await worker.request('resurface.getState')).record
  assert.equal(record?.gitSnapshot?.branch, 'main')
  await worker.deactivate()
})

test('a git record saved without a snapshot gets one the next time it is touched', async () => {
  const { host } = await gitHost('sinter', (repo) => ({
    [`session:${KEY}`]: {
      key: KEY, workspaceId: 'ws-1', workspaceName: 'sinter', workspacePath: repo, terminalId: 'term-1',
      terminalTitle: 'main', sessionId: 'sess-1', agent: 'claude', envKind: 'git', working: false,
      turnsSeen: 0, topic: '', rounds: [], folded: null, humanNotes: [], gitSnapshot: null,
      recentFiles: [], summarizing: false, lastError: null, updatedAt: 0
    }
  }))
  const worker = await mountWorker(main, { host })
  await worker.emit('agent.status.changed', turn('waiting', 1000))
  assert.equal((await worker.request('resurface.getState')).record?.gitSnapshot?.branch, 'main')
  await worker.deactivate()
})

test('the terminal title is never taken for the project name', async () => {
  const { host } = await gitHost('')
  const worker = await mountWorker(main, { host })
  await worker.emit('agent.status.changed', { ...turn('waiting', 1000), title: 'main' })
  const record = (await worker.request('resurface.getState')).record
  assert.notEqual(record?.workspaceName, 'main')
  await worker.deactivate()
})

test('a session branched in Orca starts with the parent rounds and pinned notes up to the branch point', async () => {
  const orca = await fakeOrca('/tmp/nonexistent-resurface-test', orcaDataDir())
  const parentRound = (n: number, reactions: string[] = []) => ({
    n, title: `parent ${n}`, ask: '', result: '', reactions, turn: n - 1, at: n
  })
  const host = mockHost({
    settings: { summarizerMode: 'off' },
    storage: {
      'session:s:native-a': {
        key: 's:native-a', workspaceId: 'ws-1', workspaceName: 'payments', workspacePath: null, terminalId: null,
        terminalTitle: null, sessionId: 'native-a', agent: 'claude', envKind: 'folder', working: false, turnsSeen: 3,
        topic: 'Fix notes', rounds: [parentRound(1), parentRound(2, ['done']), parentRound(3)], folded: null,
        humanNotes: [{ id: 'p1', text: 'keep both', done: false, createdAt: 1 }], forkedFrom: null,
        gitSnapshot: null, recentFiles: [], summarizing: false, lastError: null, updatedAt: 1
      }
    },
    results: {
      'workspace.readContext': { workspaceId: 'ws-1', branch: 'main', displayName: 'payments', terminals: [] },
      'agents.list': {
        agents: [{ terminalId: null, title: 'claude', agent: 'claude', state: 'working', stateStartedAt: 1, sessionId: 'native-kid' }]
      }
    }
  })
  // The branch's transcript copies the parent's first two turns, then has a new question.
  const dir = join(home, '.claude', 'projects', '-tmp-payments')
  await mkdir(dir, { recursive: true })
  const lines = [1, 2, 3].flatMap((i) => [
    { type: 'user', message: { content: i < 3 ? `question ${i}` : 'new direction' } },
    { type: 'assistant', message: { id: `msg_${i}`, content: [{ type: 'text', text: `answer ${i}` }] } }
  ])
  await writeFile(join(dir, 'native-kid.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n'))
  orca.branch('native-kid', 'msg_2')

  const worker = await mountWorker(main, { host })
  const kid = 's:native-kid'
  await worker.emit('agent.status.changed', { workspaceId: 'ws-1', paneKey: 'p', sessionId: 'native-kid', state: 'waiting', receivedAt: 1 })
  const created = (await worker.request('resurface.record', { key: kid })).record
  assert.deepEqual(created.rounds.map((r) => [r.n, r.title, r.reactions]), [
    [1, 'parent 1', []],
    [2, 'parent 2', ['done']]
  ])
  assert.deepEqual(created.forkedFrom, { title: 'Fix notes', round: 2 })
  assert.equal(created.topic, 'Fix notes')
  assert.deepEqual(created.humanNotes.map((n) => n.text), ['keep both'])
  assert.equal(created.turnsSeen, 2)

  // Afterwards the branch records on its own: only the question asked after the branch point.
  let rounds = created.rounds
  for (let i = 0; i < 400 && rounds.length < 3; i += 1) {
    await new Promise((r) => setTimeout(r, 5))
    rounds = (host.data().storage[`session:${kid}`] as { rounds: typeof rounds }).rounds
  }
  assert.deepEqual(rounds.map((r) => [r.n, r.title]), [[1, 'parent 1'], [2, 'parent 2'], [3, 'new direction']])
  // The parent is left as it was.
  const parent = host.data().storage['session:s:native-a'] as { rounds: unknown[] }
  assert.equal(parent.rounds.length, 3)
  await worker.deactivate()
  await rm(orca.dir, { recursive: true, force: true })
})

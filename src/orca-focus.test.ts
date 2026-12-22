import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { fakeOrca } from './fake-orca'
import { parseForkItem, readFocus, readForkOrigin, watchFocus } from './orca-focus'

test('the active native agent tab names the agent session id, kind and folder', async () => {
  const orca = await fakeOrca()
  assert.deepEqual(readFocus(orca.dir), { kind: 'agent', sessionId: 'native-a', agent: 'claude', worktreePath: '/work/sinter' })
  orca.focus('tab-b')
  assert.deepEqual(readFocus(orca.dir), { kind: 'agent', sessionId: 'native-b', agent: 'claude', worktreePath: '/work/sinter' })
})

test('a terminal tab, or a chat whose agent has not started, has no session', async () => {
  const orca = await fakeOrca()
  orca.focus('tab-term')
  assert.deepEqual(readFocus(orca.dir), { kind: 'none', worktreePath: '/work/sinter' })
  orca.focus('tab-new')
  assert.deepEqual(readFocus(orca.dir), { kind: 'none', worktreePath: '/work/sinter' })
  orca.startNewChat('native-new')
  assert.deepEqual(readFocus(orca.dir), { kind: 'agent', sessionId: 'native-new', agent: 'claude', worktreePath: '/work/sinter' })
})

test('a folder workspace names its folder from Orca\'s folder list', async () => {
  const orca = await fakeOrca('/Users/me/notes', undefined, true)
  assert.deepEqual(readFocus(orca.dir), { kind: 'agent', sessionId: 'native-a', agent: 'claude', worktreePath: '/Users/me/notes' })
})

test('a folder without Orca state cannot be read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'resurface-empty-'))
  assert.throws(() => readFocus(dir))
})

test('switching tabs is reported once per change, without polling', async () => {
  const orca = await fakeOrca()
  const seen: string[] = []
  const watcher = watchFocus(orca.dir, (f) => seen.push(f?.kind === 'agent' ? f.sessionId : String(f?.kind)), 20)
  assert.equal(watcher.read()?.kind, 'agent')

  const until = async (n: number) => {
    for (let i = 0; i < 500 && seen.length < n; i += 1) await new Promise((r) => setTimeout(r, 10))
  }
  orca.focus('tab-b')
  await until(1)
  orca.focus('tab-term')
  await until(2)
  orca.focus('tab-term')
  await new Promise((r) => setTimeout(r, 200))
  watcher.dispose()
  assert.deepEqual(seen, ['native-b', 'none'])
  assert.deepEqual(watcher.read(), { kind: 'none', worktreePath: '/work/sinter' })
})

test('a branched session names its parent agent session and the reply it branched from', async () => {
  const orca = await fakeOrca()
  orca.branch('native-kid', 'msg_42')
  assert.deepEqual(readForkOrigin(orca.dir, 'native-kid'), { agent: 'claude', parentSessionId: 'native-a', messageId: 'msg_42' })
  // An ordinary session, or one Orca does not know, has no origin.
  assert.equal(readForkOrigin(orca.dir, 'native-b'), null)
  assert.equal(readForkOrigin(orca.dir, 'nobody'), null)
})

test('a branch point in a form not seen yet gives no origin', async () => {
  const orca = await fakeOrca()
  orca.branch('native-kid', 'msg_42')
  const odd = await fakeOrca()
  assert.equal(readForkOrigin(join(odd.dir, 'missing'), 'native-kid'), null)
  assert.equal(parseForkItem('codex:abc:turn-3'), null)
  assert.equal(parseForkItem('claude:p:block%3Amsg_1%3A0'), 'msg_1')
})

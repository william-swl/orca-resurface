import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { fakeOrca } from './fake-orca'
import { readFocusedSession, watchFocusedSession } from './orca-focus'

test('the active native agent tab names the agent session id, kind and folder', async () => {
  const orca = await fakeOrca()
  assert.deepEqual(readFocusedSession(orca.dir), { sessionId: 'native-a', agent: 'claude', worktreePath: '/work/sinter' })
  orca.focus('tab-b')
  assert.equal(readFocusedSession(orca.dir)?.sessionId, 'native-b')
})

test('a terminal tab, or a chat whose agent has not started, is no focused session', async () => {
  const orca = await fakeOrca()
  orca.focus('tab-term')
  assert.equal(readFocusedSession(orca.dir), null)
  orca.focus('tab-new')
  assert.equal(readFocusedSession(orca.dir), null)
})

test('a folder without Orca state cannot be read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'resurface-empty-'))
  assert.throws(() => readFocusedSession(dir))
})

test('switching tabs is reported once per change, without polling', async () => {
  const orca = await fakeOrca()
  const seen: (string | null)[] = []
  const watcher = watchFocusedSession(orca.dir, (f) => seen.push(f?.sessionId ?? null), 20)
  assert.equal(watcher.current()?.sessionId, 'native-a')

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
  assert.deepEqual(seen, ['native-b', null])
  assert.equal(watcher.current(), null)
})

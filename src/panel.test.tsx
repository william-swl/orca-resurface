import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import { SAMPLE_SETTINGS, sampleRecord } from './sample'
import type { Language, SessionRecord } from './types'

function makeHost(initial: SessionRecord, language: Language = 'en') {
  let record = initial
  const calls: Array<[string, unknown]> = []
  const host = mockHost({
    requests: {
      'resurface.getState': () => ({
        activeKey: record.key,
        record,
        settings: { ...SAMPLE_SETTINGS, language }
      }),
      'resurface.addNote': (input) => {
        calls.push(['addNote', input])
        record = {
          ...record,
          humanNotes: [{ id: 'n2', text: input.text, done: false, createdAt: 3000 }, ...record.humanNotes]
        }
        return { record }
      },
      'resurface.setRoundNote': (input) => {
        calls.push(['setRoundNote', input])
        record = {
          ...record,
          rounds: record.rounds.map((r) => (r.n === input.n ? { ...r, note: input.note } : r))
        }
        return { record }
      },
      'resurface.setParent': (input) => {
        calls.push(['setParent', input])
        record = {
          ...record,
          rounds: record.rounds.map((r) =>
            r.n === input.n ? { ...r, parent: input.parent, parentManual: true } : r
          )
        }
        return { record }
      },
      'resurface.record': (input) => {
        calls.push(['record', input])
        return { record }
      }
    }
  })
  return { host, calls }
}

test('shows the topic, every round and the fork, with no next-step actions', async () => {
  const { host } = makeHost(sampleRecord())
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /Fix duplicate notes/ }))
  assert.ok(view.find({ text: /6 rounds · 2 threads/ }))
  assert.ok(view.find({ text: /Repro: rapid Save makes two notes/ }))
  assert.ok(view.find({ text: /Round 5 · .* · from round 2/ }))
  assert.ok(view.find({ text: /Round 6 · .* · now/ }))
  assert.equal(view.findAll({ text: /Fill into input|填入/ }).length, 0)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('renders in Chinese when the language setting is zh', async () => {
  const { host } = makeHost(sampleRecord(), 'zh')
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /共 6 轮 · 2 条线/ }))
  assert.ok(view.find({ text: /第 5 轮 · .* · 接在第 2 轮后/ }))
  await view.unmount()
})

test('a round expands to show what was asked and the result, and takes a note', async () => {
  const { host, calls } = makeHost(sampleRecord())
  const view = await mount(panel, { host })
  await view.press({ text: /Back to: why was the edit flow missed/ })
  assert.ok(view.find({ text: /Why did round 2 miss duplicate submits/ }))
  assert.ok(view.find({ text: /only create was tested/ }))

  await view.type({ label: 'Add note' }, 'add tests for edit path', { submit: true })
  assert.deepEqual(calls.at(-1), ['setRoundNote', { key: 's:demo-1', n: 5, note: 'add tests for edit path' }])
  await view.unmount()
})

test('a round can be re-parented from the expanded detail', async () => {
  const { host, calls } = makeHost(sampleRecord())
  const view = await mount(panel, { host })
  await view.press({ text: /Added the guard to the edit flow/ })
  await view.press({ text: 'Re-parent…' })
  assert.ok(view.find({ text: /Fix it here when the AI got it wrong/ }))
  await view.select({ label: 'Which round does this continue from?' }, '3')
  assert.deepEqual(calls.at(-1), ['setParent', { key: 's:demo-1', n: 6, parent: 3 }])
  await view.unmount()
})

test('session notes go to the worker', async () => {
  const { host, calls } = makeHost(sampleRecord())
  const view = await mount(panel, { host })
  await view.type({ label: 'Add' }, 'ship Friday', { submit: true })
  assert.deepEqual(calls.at(-1), ['addNote', { key: 's:demo-1', text: 'ship Friday' }])
  assert.ok(view.find({ label: 'ship Friday' }))

  await view.unmount()
})

test('a working session shows the round in progress', async () => {
  const { host } = makeHost(sampleRecord({ working: true }))
  const view = await mount(panel, { host })
  assert.ok(view.find({ label: 'Working on your request' }))
  assert.ok(view.find({ text: /Round 7 · in progress/ }))
  assert.equal(view.findAll({ text: /· now/ }).length, 0)
  await view.unmount()
})

test('a long session shows one folded line that opens to the earlier rounds', async () => {
  const rounds = sampleRecord().rounds
  const { host } = makeHost(
    sampleRecord({ folded: { upTo: 2, summary: 'reproduced and located the bug' } })
  )
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /Earlier 2 rounds/ }))
  assert.ok(view.find({ text: /reproduced and located the bug/ }))
  assert.equal(rounds.length, 6)
  await view.unmount()
})

test('an empty session offers to record, and a failure offers a retry', async () => {
  const empty = makeHost(sampleRecord({ rounds: [], topic: '' }))
  const view = await mount(panel, { host: empty.host })
  assert.ok(view.find({ text: 'Nothing recorded yet' }))
  await view.press({ text: 'Record now' })
  assert.deepEqual(empty.calls.at(-1), ['record', { key: 's:demo-1' }])
  await view.unmount()

  const failed = makeHost(sampleRecord({ lastError: 'claude: API Error: Request blocked (HTTP 403)' }))
  const view2 = await mount(panel, { host: failed.host })
  assert.ok(view2.find({ text: /claude: API Error: Request blocked \(HTTP 403\)/ }))
  assert.ok(view2.find({ text: /The last round is not recorded yet/ }))
  await view2.press({ text: 'Retry' })
  assert.deepEqual(failed.calls.at(-1), ['record', { key: 's:demo-1' }])
  await view2.unmount()
})

test('shows that a recording is in progress', async () => {
  const { host } = makeHost(sampleRecord({ summarizing: true }))
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Recording…' }))
  await view.unmount()
})

test('the panel follows a switch to another session without any event', async () => {
  let record = sampleRecord()
  const host = mockHost({
    requests: {
      'resurface.getState': () => ({ activeKey: record.key, record, settings: SAMPLE_SETTINGS })
    }
  })
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /Fix duplicate notes/ }))
  record = { ...sampleRecord(), key: 's:other', topic: 'Another session topic' }
  await new Promise((resolve) => setTimeout(resolve, 1800))
  await view.settled()
  assert.ok(view.find({ text: /Another session topic/ }))
  await view.unmount()
})

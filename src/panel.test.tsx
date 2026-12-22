import { assert, mockHost, mount, test, type TestElement } from 'orca/testing'
import * as panel from './panel'
import { SAMPLE_SETTINGS, sampleRecord } from './sample'
import type { Language, SessionRecord } from './types'

/** The emoji images drawn, by their alt text. */
const emoji = (view: { findAll: (q: { type: string }) => TestElement[] }) =>
  view.findAll({ type: 'Image' }).map((e) => e.props.alt)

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
      'resurface.toggleReaction': (input) => {
        calls.push(['toggleReaction', input])
        record = {
          ...record,
          rounds: record.rounds.map((r) =>
            r.n === input.n
              ? { ...r, reactions: r.reactions.includes(input.reaction) ? r.reactions.filter((x) => x !== input.reaction) : [...r.reactions, input.reaction] }
              : r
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

test('one line per round: number, summary and how long ago; reactions as badges', async () => {
  const { host } = makeHost(sampleRecord())
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: /Fix duplicate notes/ }))
  assert.ok(view.find({ text: '6 rounds · 2 min ago' }))
  assert.ok(view.find({ text: 'Repro: rapid Save makes two notes' }))
  assert.ok(view.find({ text: '38 min ago' }))
  assert.ok(view.find({ text: '5' }))
  // Round 3 carries done and celebrate, round 5 question and star; nothing else has badges.
  assert.deepEqual(emoji(view), ['Done', 'Celebrate', 'Question', 'Star'])
  assert.equal(view.findAll({ text: /thread|Re-parent|from round/ }).length, 0)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('renders in Chinese when the language setting is zh', async () => {
  const { host } = makeHost(sampleRecord(), 'zh')
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: '共 6 轮 · 2 分钟前' }))
  assert.ok(view.find({ text: '22 分钟前' }))
  assert.deepEqual(emoji(view), ['完成', '庆祝', '问题', '收藏'])
  await view.unmount()
})

test('a branched session says where it came from', async () => {
  const { host } = makeHost(sampleRecord({ forkedFrom: { title: 'Fix duplicate notes', round: 3 } }))
  const view = await mount(panel, { host })
  assert.ok(view.find({ text: 'Branched from “Fix duplicate notes” at round 3 · 6 rounds' }))
  await view.unmount()
})

test('a round opens to what was asked, the result and the emoji toggles, and closes again', async () => {
  const { host, calls } = makeHost(sampleRecord())
  const view = await mount(panel, { host })
  await view.press({ type: 'ListItem', text: /Back to: why was the edit flow missed/ })
  assert.ok(view.find({ text: /Why did round 2 miss duplicate submits/ }))
  assert.ok(view.find({ text: /only create was tested/ }))
  // All seven toggles; the two already on are marked and say so.
  const toggles = view.findAll({ type: 'ListItem' }).filter((e) => e.key !== undefined)
  assert.deepEqual(toggles.map((e) => [e.key, e.props.current]), [
    ['question', true], ['important', false], ['done', false], ['rejected', false],
    ['love', false], ['celebrate', false], ['star', true]
  ])
  assert.ok(emoji(view).includes('Question, on'))

  await view.press({ type: 'ListItem', testId: 'love' })
  assert.deepEqual(calls.at(-1), ['toggleReaction', { key: 's:demo-1', n: 5, reaction: 'love' }])
  assert.ok(emoji(view).includes('Love, on'))

  await view.press({ type: 'ListItem', text: /Back to: why was the edit flow missed/ })
  assert.equal(view.findAll({ text: /Why did round 2 miss/ }).length, 0)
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
  assert.ok(view.find({ text: 'In progress…' }))
  assert.ok(view.find({ text: '7' }))
  await view.unmount()
})

test('a long session shows every round on its own line, nothing merged', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ...sampleRecord().rounds[0], n: i + 1, title: `step ${i + 1}`, turn: i }))
  const { host } = makeHost(sampleRecord({ rounds: many }))
  const view = await mount(panel, { host })
  for (const r of many) assert.ok(view.find({ text: r.title }), r.title)
  // Number boxes share one width, whether the number has one digit or two.
  const widths = view.findAll({ type: 'Box', text: /^\d+$/ }).map((e) => e.props.width)
  assert.equal(widths.length, 20)
  assert.equal(new Set(widths).size, 1)
  assert.equal(view.findAll({ type: 'Collapsible' }).length, 0)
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

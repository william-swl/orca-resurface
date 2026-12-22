// The html panel in a real DOM (happy-dom), against a stand-in worker.
import { assert, test } from 'orca/testing'
import { Window } from 'happy-dom'
import { start, type PanelHost } from './panel'
import { SAMPLE_SETTINGS, sampleRecord } from './sample'
import { REACTIONS, type Language, type ResurfaceStatePayload, type SessionRecord } from './types'
import { VERSION } from './version'

type Listener = (payload: never) => void

/** A panel mounted on a fresh page, with a worker that answers from `record`. */
async function mount(initial: SessionRecord | null, language: Language = 'en') {
  const window = new Window()
  const document = window.document as unknown as Document
  let record = initial
  const calls: Array<[string, unknown]> = []
  const pluginListeners = new Map<string, Listener>()
  const hostListeners = new Map<string, Listener>()
  // happy-dom lays nothing out: give the timeline a height to scroll to.
  Object.defineProperty(window.HTMLElement.prototype, 'scrollHeight', { get: () => 1000, configurable: true })

  const state = (): ResurfaceStatePayload => ({
    activeKey: record?.key ?? null,
    record,
    settings: { ...SAMPLE_SETTINGS, language }
  })
  const replace = (next: SessionRecord) => {
    record = next
    return { record }
  }
  const handlers: Record<string, (input: never) => unknown> = {
    'resurface.getState': () => state(),
    'resurface.addNote': (input: { key: string; text: string }) =>
      replace({ ...record!, humanNotes: [{ id: 'n2', text: input.text, done: false, createdAt: 3000 }, ...record!.humanNotes] }),
    'resurface.toggleNote': (input: { noteId: string }) =>
      replace({ ...record!, humanNotes: record!.humanNotes.map((n) => (n.id === input.noteId ? { ...n, done: !n.done } : n)) }),
    'resurface.deleteNote': (input: { noteId: string }) =>
      replace({ ...record!, humanNotes: record!.humanNotes.filter((n) => n.id !== input.noteId) }),
    'resurface.toggleReaction': (input: { n: number; reaction: SessionRecord['rounds'][number]['reactions'][number] }) =>
      replace({
        ...record!,
        rounds: record!.rounds.map((r) =>
          r.n === input.n
            ? { ...r, reactions: REACTIONS.filter((x) => (x === input.reaction) !== r.reactions.includes(x)) }
            : r
        )
      }),
    'resurface.record': () => ({ record })
  }
  const opened: string[] = []
  const host = {
    shell: {
      openExternal: async (url: string) => {
        opened.push(url)
        return { opened: true }
      }
    },
    plugin: {
      request: async (name: string, input?: unknown) => {
        calls.push([name, input])
        return handlers[name](input as never)
      },
      on: (event: string, handler: Listener) => {
        pluginListeners.set(event, handler)
        return { dispose() {} }
      }
    },
    on: (event: string, handler: Listener) => {
      hostListeners.set(event, handler)
      return { dispose() {} }
    }
  } as unknown as PanelHost

  const root = document.body
  const frames: Array<() => void> = []
  await start(host, root, { nextFrame: (fn) => frames.push(fn), hideDelay: 30 })
  const settle = () => new Promise((r) => setTimeout(r, 0))
  const $ = (selector: string) => root.querySelector<HTMLElement>(selector)
  const $$ = (selector: string) => Array.from(root.querySelectorAll<HTMLElement>(selector))
  const text = () => root.textContent ?? ''
  const click = async (el: Element | null) => {
    assert.ok(el, 'element to click')
    ;(el as HTMLElement).click()
    await settle()
  }
  return {
    root, $, $$, text, click, settle, calls, opened,
    /** Fires a DOM event on an element, then lets the panel react. */
    fire: async (target: Element | null, type: string, init: Record<string, unknown> = {}) => {
      assert.ok(target, `element for ${type}`)
      const Kind = type.startsWith('key') ? window.KeyboardEvent : window.Event
      target!.dispatchEvent(new Kind(type, { bubbles: true, ...init }) as unknown as Event)
      await settle()
    },
    /** Runs what waits for the next frame. */
    frame: () => frames.splice(0).forEach((fn) => fn()),
    /** The worker pushes a new state, as when another session comes to the front. */
    push: async (next: SessionRecord | null) => {
      record = next
      pluginListeners.get('resurface.updated')!(state() as never)
      await settle()
    },
    emit: async (event: string) => {
      hostListeners.get(event)!({} as never)
      await settle()
    },
    close: () => window.happyDOM.close()
  }
}

const alts = (els: HTMLElement[]) => els.map((e) => e.querySelector('img')!.getAttribute('alt'))

test('header: where on the left, Resurface and its version on the right; the topic alone', async () => {
  const view = await mount(sampleRecord())
  assert.equal(view.$('.where')!.textContent, 'orca-resurface / fix/notes')
  assert.equal(view.$('.brand')!.textContent, `Resurface v${VERSION}`)
  // The brand is a link to the repository, opened in the browser.
  assert.equal(view.$('a.brand')!.getAttribute('href'), 'https://github.com/william-swl/orca-resurface')
  await view.click(view.$('a.brand'))
  assert.deepEqual(view.opened, ['https://github.com/william-swl/orca-resurface'])
  assert.equal(view.$('.topic')!.textContent, 'Fix duplicate notes')
  // No "Topic" label and no "6 rounds · 2 min ago" line.
  assert.equal(view.$('.topic-meta'), null)
  assert.equal(/Topic|6 rounds/.test(view.text()), false)
  await view.close()
})

test('one line per round: number, summary and how long ago; reactions as badges', async () => {
  const view = await mount(sampleRecord())
  const rows = view.$$('.round')
  assert.equal(rows.length, 6)
  // The round number sits in the rail's node; there is no separate number box.
  assert.deepEqual(rows.map((r) => r.querySelector('.rail .node')!.textContent), ['1', '2', '3', '4', '5', '6'])
  assert.equal(view.$('.num'), null)
  assert.equal(rows[0].querySelector('.title')!.textContent, 'Repro: rapid Save makes two notes')
  assert.equal(rows[0].querySelector('.ago')!.textContent, '38 min ago')
  // Round 3 carries done and celebrate, round 5 question and star; nothing else has badges.
  assert.deepEqual(alts(view.$$('.badge')), ['Done', 'Celebrate', 'Question', 'Star'])
  assert.equal(view.$('.badge img')!.getAttribute('src'), '../assets/emoji/2705.png')
  // The last round is the current one, its node filled.
  assert.deepEqual(rows.map((r) => r.classList.contains('current')), [false, false, false, false, false, true])
  assert.deepEqual(rows.map((r) => r.querySelector('.node')!.classList.contains('current')), [false, false, false, false, false, true])
  await view.close()
})

test('renders in Chinese when the language setting is zh', async () => {
  const view = await mount(sampleRecord(), 'zh')
  assert.ok(view.text().includes('22 分钟前'))
  assert.ok(view.text().includes('置顶备注'))
  assert.deepEqual(alts(view.$$('.badge')), ['完成', '庆祝', '问题', '收藏'])
  assert.equal(/会话主题|共 6 轮/.test(view.text()), false)
  await view.close()
})

test('a branched session says where it came from, without a round count', async () => {
  const view = await mount(sampleRecord({ forkedFrom: { title: 'Fix duplicate notes', round: 3 } }))
  assert.equal(view.$('.topic-meta')!.textContent, 'Branched from “Fix duplicate notes” at round 3')
  await view.close()
})

test('hovering a round shows its summary and an emoji button; leaving hides them', async () => {
  const view = await mount(sampleRecord())
  const overlay = view.$('.overlay')!
  assert.equal(overlay.hidden, true)

  const row5 = view.$('.round[data-row="5"]')
  await view.fire(row5, 'mouseenter', { bubbles: false })
  assert.equal(overlay.hidden, false)
  const card = view.$('.hover-card')!
  assert.equal(card.querySelector('.hc-title')!.textContent, 'Back to: why was the edit flow missed?')
  assert.ok(card.textContent!.includes('Why did round 2 miss duplicate submits'))
  assert.ok(card.textContent!.includes('only create was tested'))
  assert.ok(view.$('.round[data-row="5"]')!.classList.contains('hovered'))
  // Only the button shows; the strip waits for a click.
  const btn = view.$('.emoji-button')!
  assert.equal(btn.getAttribute('aria-label'), 'Reactions')
  assert.equal(btn.getAttribute('aria-expanded'), 'false')
  assert.equal(view.$('.hover-emoji')!.hidden, true)

  // Moving from the row onto the button keeps it; leaving hides it.
  await view.fire(view.$('.round[data-row="5"]'), 'mouseleave', { bubbles: false })
  await view.fire(overlay, 'mouseenter', { bubbles: false })
  assert.equal(overlay.hidden, false)
  await view.fire(overlay, 'mouseleave', { bubbles: false })
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(overlay.hidden, true)
  assert.equal(view.$('.round.hovered'), null)
  await view.close()
})

test('the summary card lets the pointer through; the button and the strip catch it', async () => {
  const view = await mount(sampleRecord())
  await view.fire(view.$('.round[data-row="5"]'), 'mouseenter', { bubbles: false })
  const style = (sel: string) => view.root.ownerDocument.defaultView!.getComputedStyle(view.$(sel)!)
  assert.equal(style('.hover-card').pointerEvents, 'none')
  assert.equal(style('.emoji-button').pointerEvents, 'auto')
  // A closed strip is really gone, not just marked hidden under a class that sets display.
  assert.equal(style('.hover-emoji').display, 'none')
  await view.click(view.$('.emoji-button'))
  assert.equal(style('.hover-emoji').display, 'flex')
  await view.click(view.$('.emoji-button'))
  assert.equal(style('.hover-emoji').display, 'none')
  // The row beneath the card takes over when the pointer reaches it.
  await view.fire(view.$('.round[data-row="6"]'), 'mouseenter', { bubbles: false })
  assert.ok(view.$('.round[data-row="6"]')!.classList.contains('hovered'))
  assert.equal(view.$('.round[data-row="5"]')!.classList.contains('hovered'), false)
  await view.close()
})

test('the emoji button opens the strip beside it; an emoji toggles the reaction and the strip stays open', async () => {
  const view = await mount(sampleRecord())
  await view.fire(view.$('.round[data-row="5"]'), 'mouseenter', { bubbles: false })
  await view.click(view.$('.emoji-button'))
  assert.equal(view.$('.emoji-button')!.getAttribute('aria-expanded'), 'true')
  assert.equal(view.$('.hover-emoji')!.hidden, false)
  // Level with the button, over the row's summary.
  assert.equal(view.$('.hover-emoji')!.style.top, view.$('.emoji-button')!.style.top)
  // All seven toggles, left to right; the two already on say so.
  const picks = view.$$('.hover-emoji .pick')
  assert.deepEqual(picks.map((p) => [p.dataset.reaction, p.getAttribute('aria-pressed')]), [
    ['question', 'true'], ['important', 'false'], ['done', 'false'], ['rejected', 'false'],
    ['love', 'false'], ['celebrate', 'false'], ['star', 'true']
  ])
  assert.deepEqual(alts(picks).slice(0, 2), ['Question', 'Important'])

  await view.click(view.$('.hover-emoji .pick[data-reaction="love"]'))
  assert.deepEqual(view.calls.at(-1), ['resurface.toggleReaction', { key: 's:demo-1', n: 5, reaction: 'love' }])
  assert.equal(view.$('.overlay')!.hidden, false)
  assert.equal(view.$('.hover-emoji')!.hidden, false)
  assert.equal(view.$('.hover-emoji .pick[data-reaction="love"]')!.getAttribute('aria-pressed'), 'true')
  // The row's badges follow.
  assert.deepEqual(alts(view.$$('.round[data-row="5"] .badge')), ['Question', 'Love', 'Star'])

  // A second click closes it; another row starts closed.
  await view.click(view.$('.emoji-button'))
  assert.equal(view.$('.hover-emoji')!.hidden, true)
  await view.click(view.$('.emoji-button'))
  await view.fire(view.$('.round[data-row="4"]'), 'mouseenter', { bubbles: false })
  assert.equal(view.$('.hover-emoji')!.hidden, true)
  assert.equal(view.$('.emoji-button')!.getAttribute('aria-expanded'), 'false')
  await view.close()
})

test('the wheel over the emoji button scrolls the list', async () => {
  const view = await mount(sampleRecord())
  const timeline = view.$('.timeline')!
  timeline.scrollTop = 0
  await view.fire(view.$('.round[data-row="5"]'), 'mouseenter', { bubbles: false })
  view.$('.emoji-button')!.dispatchEvent(new (view.root.ownerDocument.defaultView as any).WheelEvent('wheel', { deltaY: 40, bubbles: true }))
  assert.equal(timeline.scrollTop, 40)
  await view.close()
})

test('keyboard focus on a round shows the overlay too; Escape hides it; nothing opens on a click', async () => {
  const view = await mount(sampleRecord())
  const row3 = view.$('.round[data-row="3"]')!
  assert.equal(row3.getAttribute('tabindex'), '0')
  await view.fire(row3, 'focusin')
  assert.equal(view.$('.overlay')!.hidden, false)
  assert.equal(view.$('.hc-title')!.textContent, 'Fix: add guard, 12 tests pass')
  await view.fire(view.root, 'keydown', { key: 'Escape' })
  assert.equal(view.$('.overlay')!.hidden, true)

  // A click no longer opens a card in the list.
  await view.click(view.$('.round[data-row="3"] .title'))
  assert.equal(view.$('.round.open'), null)
  assert.equal(view.$('.timeline .pick'), null)
  await view.close()
})

test('session notes: add, tick and delete go to the worker', async () => {
  const view = await mount(sampleRecord())
  const input = view.$('.note-add input') as HTMLInputElement
  input.value = 'ship Friday'
  await view.click(view.$('.note-add button'))
  assert.deepEqual(view.calls.at(-1), ['resurface.addNote', { key: 's:demo-1', text: 'ship Friday' }])
  assert.equal(input.value, '')
  assert.deepEqual(view.$$('.note label').map((l) => l.textContent), ['ship Friday', 'Keep both notes if their IDs differ.'])

  await view.click(view.$('.note input[type="checkbox"]'))
  assert.deepEqual(view.calls.at(-1), ['resurface.toggleNote', { key: 's:demo-1', noteId: 'n2' }])
  assert.equal((view.$('.note input[type="checkbox"]') as HTMLInputElement).checked, true)

  await view.click(view.$('.note button[aria-label="Delete note"]'))
  assert.deepEqual(view.calls.at(-1), ['resurface.deleteNote', { key: 's:demo-1', noteId: 'n2' }])
  assert.equal(view.$$('.note').length, 1)
  await view.close()
})

test('a note being typed survives an update from the worker', async () => {
  const view = await mount(sampleRecord())
  const input = view.$('.note-add input') as HTMLInputElement
  input.value = 'half a thought'
  await view.push(sampleRecord({ working: true }))
  assert.equal(view.$('.note-add input'), input)
  assert.equal(input.value, 'half a thought')
  await view.close()
})

test('a working session shows the round in progress as the last row', async () => {
  const view = await mount(sampleRecord({ working: true }))
  const last = view.$$('.timeline > .row').at(-1)!
  assert.ok(last.classList.contains('working'))
  assert.equal(last.querySelector('.node')!.textContent, '7')
  assert.ok(last.querySelector('.node')!.classList.contains('working'))
  assert.ok(last.textContent!.includes('In progress…'))
  // While a round is in progress, no finished round is the current one.
  assert.equal(view.$$('.round.current').length, 0)
  await view.close()
})

test('a long session shows every round on its own line, in one scrolling list', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ ...sampleRecord().rounds[0], n: i + 1, title: `step ${i + 1}`, turn: i }))
  const view = await mount(sampleRecord({ rounds: many }))
  assert.deepEqual(view.$$('.round .title').map((e) => e.textContent), many.map((r) => r.title))
  // Only the timeline scrolls: the rows live inside it; header, topic and notes do not.
  const list = view.$('.timeline')!
  assert.equal(list.querySelectorAll('.round').length, 20)
  for (const fixed of ['.head', '.topic', '.notes']) assert.equal(list.querySelector(fixed), null, fixed)
  await view.close()
})

test('opening the panel scrolls to the current round; a switch of session scrolls to its own', async () => {
  const view = await mount(sampleRecord())
  const timeline = view.$('.timeline')!
  // Scrolled to the end, where the current round is: right away, and again after the next frame.
  assert.equal(timeline.scrollTop, 1000)
  timeline.scrollTop = 0
  view.frame()
  assert.equal(timeline.scrollTop, 1000)

  // Same session, new state: the person's scroll position is left alone.
  timeline.scrollTop = 200
  await view.push(sampleRecord({ summarizing: true }))
  view.frame()
  assert.equal(timeline.scrollTop, 200)

  // Another session: to its end again, here the round in progress.
  await view.push(sampleRecord({ key: 's:demo-2', working: true }))
  view.frame()
  assert.equal(timeline.scrollTop, 1000)
  assert.ok(timeline.lastElementChild!.classList.contains('working'))
  await view.close()
})

test('an empty session offers to record, and a failure offers a retry', async () => {
  const empty = await mount(sampleRecord({ rounds: [], topic: '' }))
  assert.ok(empty.text().includes('Nothing recorded yet'))
  // An empty topic falls back to the workspace name.
  assert.equal(empty.$('.topic')!.textContent, 'orca-resurface')
  assert.equal(empty.$('.timeline')!.scrollTop, 0)
  await empty.click(empty.$('.empty button'))
  assert.deepEqual(empty.calls.at(-1), ['resurface.record', { key: 's:demo-1' }])
  await empty.close()

  const failed = await mount(sampleRecord({ lastError: 'claude: API Error: Request blocked (HTTP 403)' }))
  const error = failed.$('.error')!
  assert.ok(error.textContent!.includes('claude: API Error: Request blocked (HTTP 403)'))
  assert.ok(error.textContent!.includes('The last round is not recorded yet.'))
  await failed.click(error.querySelector('button'))
  assert.deepEqual(failed.calls.at(-1), ['resurface.record', { key: 's:demo-1' }])
  await failed.close()
})

test('shows that a recording is in progress', async () => {
  const view = await mount(sampleRecord({ summarizing: true }))
  assert.ok(view.$('.tl-head')!.textContent!.includes('Recording…'))
  await view.close()
})

test('with no session: says so and checks again; a workspace switch asks the worker again', async () => {
  const view = await mount(null)
  assert.ok(view.text().includes('No active session'))
  const before = view.calls.length
  await view.click(view.$('.no-session button'))
  assert.equal(view.calls.length, before + 1)
  assert.deepEqual(view.calls.at(-1), ['resurface.getState', undefined])

  await view.emit('workspace.changed')
  await view.emit('agent.status.changed')
  assert.deepEqual(view.calls.slice(-2).map((c) => c[0]), ['resurface.getState', 'resurface.getState'])

  // A session turns up: the timeline replaces the empty state.
  await view.push(sampleRecord())
  assert.equal(view.$('.no-session'), null)
  assert.equal(view.$$('.round').length, 6)
  await view.close()
})

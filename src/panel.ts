// Resurface sidebar panel (html): a linear timeline of one session, built to jog the user's memory.
// Layout follows .specs/prototype/screens/SessionCard.elyx. Header, topic and notes stay put;
// only the timeline scrolls, and it scrolls to the current round when a session comes up.
// Hovering or focusing a round shows its summary, which lets the pointer through, and an emoji
// button at the row's end; the button opens the emoji column.
import type { OrcaFrameApi } from 'orca/frame'
import { ago, t } from './i18n'
import { placeOverlay } from './overlay'
import { STYLE } from './panel-style'
import { REACTIONS, type Language, type Reaction, type ResurfaceStatePayload, type Round, type SessionRecord } from './types'
import { VERSION } from './version'

export type PanelHost = Pick<OrcaFrameApi, 'plugin' | 'on' | 'shell'>

export type PanelOptions = {
  /** Runs after the next frame, when a hidden or settling page has its final layout. */
  nextFrame?: (fn: () => void) => void
  /** How long the overlay waits after the pointer leaves, so it can cross to the overlay. */
  hideDelay?: number
}

export const REPO_URL = 'https://github.com/william-swl/orca-resurface'

/** Space between the hovered row and the summary card, and between the emoji button and its column. */
const OVERLAY_GAP = 4
/** The emoji button's offset from the row's top, centring it on the first line. */
const BUTTON_OFFSET = 2

/** A smiley with a plus, as .specs/prototype/resources/assets/ui/emoji-add.svg; drawn in the text colour. */
const EMOJI_ADD_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">' +
  '<path d="M 11 2 A 9 9 0 1 0 20 11 L 18 11 A 7 7 0 1 1 11 4 Z"/>' +
  '<circle cx="8" cy="9" r="1.3"/><circle cx="14" cy="9" r="1.3"/>' +
  '<path d="M 6.8 12.5 L 8.4 12.5 A 2.8 2.8 0 0 0 13.6 12.5 L 15.2 12.5 A 4.3 4.3 0 0 1 6.8 12.5 Z"/>' +
  '<path d="M 18 1 L 20 1 L 20 4 L 23 4 L 23 6 L 20 6 L 20 9 L 18 9 L 18 6 L 15 6 L 15 4 L 18 4 Z"/></svg>'

/** Twemoji images shipped in `assets/emoji/`, so every system shows the same emoji. */
const EMOJI_FILE: Record<Reaction, string> = {
  question: '2753',
  important: '2757',
  done: '2705',
  rejected: '274c',
  love: '2764',
  celebrate: '1f389',
  star: '2b50'
}

// The page lives in src/, so plugin files are one level up.
const emojiSrc = (reaction: Reaction): string => `../assets/emoji/${EMOJI_FILE[reaction]}.png`

/** Draws the panel into `root` and keeps it in step with the worker. Resolves after the first state. */
export async function start(host: PanelHost, root: HTMLElement, options: PanelOptions = {}): Promise<void> {
  const doc = root.ownerDocument
  const nextFrame = options.nextFrame ?? ((fn: () => void) => void requestAnimationFrame(() => fn()))

  let payload: ResurfaceStatePayload | null = null
  let loading = true
  /** The round whose overlay is showing. */
  let hovered: number | null = null
  /** Whether that round's emoji column is open. */
  let picking = false
  let hideTimer: ReturnType<typeof setTimeout> | null = null
  const hideDelay = options.hideDelay ?? 150
  /** The timeline's scroll position as last seen, to tell a real scroll from a redraw. */
  let scrolledTo = 0
  /** The session the timeline last scrolled for; a different one scrolls again. */
  let shownKey: string | null = null

  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = '',
    ...children: Array<Node | string | null>
  ): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    for (const child of children) if (child !== null) node.append(child)
    return node
  }
  const button = (className: string, label: Node | string, onPress: () => void): HTMLButtonElement => {
    const b = el('button', className, label)
    b.type = 'button'
    b.addEventListener('click', onPress)
    return b
  }
  const spinner = (label: string): HTMLElement => {
    const s = el('span', 'spinner')
    s.setAttribute('role', 'status')
    s.setAttribute('aria-label', label)
    return s
  }

  const style = el('style', '', STYLE)
  doc.head.append(style)

  // Built once and kept, so the timeline's scroll position and a half-typed note survive updates.
  const where = el('span', 'where')
  const brand = el('a', 'brand', `Resurface v${VERSION}`)
  brand.href = REPO_URL
  brand.addEventListener('click', (event) => {
    event.preventDefault()
    void host.shell?.openExternal(REPO_URL)
  })
  const topic = el('h2', 'topic')
  const topicMeta = el('div', 'topic-meta')
  const error = el('div', 'error')
  const notesTitle = el('span', 'notes-title')
  const notesBadge = el('span', 'notes-badge')
  const notesList = el('div', 'notes-list')
  const noteInput = el('input')
  noteInput.type = 'text'
  const noteAdd = el('button')
  noteAdd.type = 'submit'
  const noteForm = el('form', 'note-add', noteInput, noteAdd)
  const tlHead = el('div', 'tl-head')
  const timeline = el('div', 'timeline')
  const hoverCard = el('div', 'hover-card')
  const emojiButton = el('button', 'emoji-button')
  emojiButton.type = 'button'
  emojiButton.innerHTML = EMOJI_ADD_ICON
  emojiButton.addEventListener('click', () => {
    picking = !picking
    if (hovered !== null) showOverlay(hovered)
  })
  const hoverEmoji = el('div', 'hover-emoji')
  const overlay = el('div', 'overlay', hoverCard, emojiButton, hoverEmoji)
  overlay.hidden = true
  const timelineBox = el('div', 'timeline-box', timeline, overlay)
  const shell = el(
    'div',
    'shell',
    el('div', 'head', where, brand),
    el('div', 'topic-box', topic, topicMeta),
    error,
    el('div', 'notes', el('div', 'notes-head', notesTitle, notesBadge), notesList, noteForm),
    tlHead,
    timelineBox
  )

  const apply = (record: SessionRecord): void => {
    if (payload) payload = { ...payload, record }
    render()
  }
  const ask = <K extends Parameters<PanelHost['plugin']['request']>[0]>(
    name: K,
    input: never
  ): void => {
    void (host.plugin.request as (n: string, i: unknown) => Promise<{ record: SessionRecord }>)(name, input).then((res) =>
      apply(res.record)
    )
  }
  const load = async (): Promise<void> => {
    try {
      payload = await host.plugin.request('resurface.getState')
    } finally {
      loading = false
      render()
    }
  }

  noteForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const record = payload?.record
    const text = noteInput.value.trim()
    if (!record || !text) return
    noteInput.value = ''
    ask('resurface.addNote', { key: record.key, text } as never)
  })

  function render(): void {
    const lang: Language = payload?.settings.language ?? 'en'
    doc.documentElement.lang = lang
    if (loading) {
      root.replaceChildren(el('div', 'center', spinner(t(lang, 'loading')), el('span', 'muted', t(lang, 'loading'))))
      return
    }
    const record = payload?.record ?? null
    if (!record) {
      shownKey = null
      root.replaceChildren(
        el(
          'div',
          'no-session',
          el('h2', '', t(lang, 'noSession')),
          el('p', 'muted', t(lang, 'noSessionBody')),
          button('outline', t(lang, 'recheck'), () => void load())
        )
      )
      return
    }
    if (root.firstChild !== shell) root.replaceChildren(shell)
    if (record.key !== shownKey) hideOverlay()
    renderSession(record, lang, Date.now())
    if (hovered !== null) showOverlay(hovered)
    // A new session scrolls the timeline to its end: the current round, or the one in progress.
    // Now, since the rows are already laid out, and once more after the next frame, for a page
    // that was hidden or still settling. The same session keeps the person's scroll position.
    if (record.key !== shownKey && timeline.querySelector('[data-row]')) {
      shownKey = record.key
      const reveal = () => {
        timeline.scrollTop = timeline.scrollHeight
      }
      reveal()
      nextFrame(reveal)
    }
  }

  function renderSession(record: SessionRecord, lang: Language, now: number): void {
    // 1. Where, and the brand with its version.
    where.textContent = record.gitSnapshot ? `${record.workspaceName} / ${record.gitSnapshot.branch}` : record.workspaceName

    // 2. Topic; a branched session says where it came from.
    topic.textContent = record.topic || record.workspaceName
    if (record.forkedFrom) {
      topicMeta.textContent = t(lang, 'branchedFrom', { title: record.forkedFrom.title, n: record.forkedFrom.round })
      if (!topicMeta.isConnected) topic.after(topicMeta)
    } else topicMeta.remove()

    // 3. The last recording failed.
    if (record.lastError) {
      error.replaceChildren(
        el('strong', '', t(lang, 'errorTitle')),
        el('div', '', record.lastError),
        el('div', 'muted', t(lang, 'errorHint')),
        retryButton(record, lang, 'retry')
      )
      error.hidden = false
    } else error.hidden = true

    // 4. Pinned notes, written by the person only.
    notesTitle.textContent = t(lang, 'notesTitle')
    notesBadge.textContent = t(lang, 'notesBadge')
    notesList.replaceChildren(
      ...record.humanNotes.map((note) => {
        const box = el('input')
        box.type = 'checkbox'
        box.id = `note-${note.id}`
        box.checked = note.done
        box.addEventListener('change', () => ask('resurface.toggleNote', { key: record.key, noteId: note.id } as never))
        const label = el('label', '', note.text)
        label.htmlFor = box.id
        const remove = button('icon', '×', () => ask('resurface.deleteNote', { key: record.key, noteId: note.id } as never))
        remove.setAttribute('aria-label', t(lang, 'deleteNote'))
        return el('div', note.done ? 'note done' : 'note', box, label, remove)
      })
    )
    noteInput.setAttribute('aria-label', t(lang, 'addNote'))
    noteAdd.textContent = t(lang, 'addNote')

    // 5. Timeline title, with the recording in progress.
    tlHead.replaceChildren(el('span', '', t(lang, 'timelineTitle')))
    if (record.summarizing) tlHead.append(el('span', 'recording', spinner(t(lang, 'recording')), t(lang, 'recording')))

    // 6. One row per round, then the round in progress; one rail runs through them all.
    const rounds = record.rounds
    const last = rounds.at(-1) ?? null
    const rowCount = rounds.length + (record.working ? 1 : 0)
    const rows: HTMLElement[] = rounds.map((round, i) =>
      roundRow(record, round, lang, now, round === last && !record.working, i, rowCount)
    )
    if (record.working) {
      const row = el(
        'div',
        'row working',
        rail('working', (last?.n ?? 0) + 1, rows.length, rowCount),
        el('div', 'body', el('div', 'line', el('span', 'title muted', t(lang, 'workingTitle'))))
      )
      row.dataset.row = 'working'
      rows.push(row)
    }
    if (rowCount === 0) {
      rows.push(
        el(
          'div',
          'empty',
          el('strong', '', t(lang, 'emptyTitle')),
          el('p', 'muted', t(lang, 'emptyBody')),
          retryButton(record, lang, 'recordNow', 'solid')
        )
      )
    }
    const scrollTop = timeline.scrollTop
    timeline.replaceChildren(...rows)
    timeline.scrollTop = scrollTop
    scrolledTo = timeline.scrollTop
  }

  function retryButton(record: SessionRecord, lang: Language, key: 'retry' | 'recordNow', variant = 'outline'): HTMLButtonElement {
    const b = button(variant, t(lang, key), () => ask('resurface.record', { key: record.key } as never))
    b.disabled = record.summarizing
    return b
  }

  /** The rail cell: the round number in a small circle, with the line running through. */
  function rail(kind: 'past' | 'current' | 'working', n: number, index: number, count: number): HTMLElement {
    const classes = ['rail', index > 0 ? 'up' : '', index < count - 1 ? 'down' : ''].filter(Boolean).join(' ')
    return el('div', classes, el('span', `node ${kind}`, String(n)))
  }

  function roundRow(
    record: SessionRecord,
    round: Round,
    lang: Language,
    now: number,
    current: boolean,
    index: number,
    count: number
  ): HTMLElement {
    const body = el('div', 'body', el('div', 'line', el('span', 'title', round.title), el('span', 'ago', ago(lang, round.at, now))))
    if (round.reactions.length > 0) {
      body.append(el('div', 'badges', ...round.reactions.map((reaction) => el('span', 'badge', image(reaction, lang)))))
    }
    const classes = ['row', 'round', current ? 'current' : '', hovered === round.n ? 'hovered' : ''].filter(Boolean).join(' ')
    const row = el('div', classes, rail(current ? 'current' : 'past', round.n, index, count), body)
    row.dataset.row = String(round.n)
    row.tabIndex = 0
    row.addEventListener('mouseenter', () => showOverlay(round.n))
    row.addEventListener('mouseleave', scheduleHide)
    row.addEventListener('focusin', () => showOverlay(round.n))
    row.addEventListener('focusout', (event) => leaveFocus(event))
    return row
  }

  /** Fills the overlay for round `n` and places it by the row, inside the visible timeline. */
  function showOverlay(n: number): void {
    cancelHide()
    const record = payload?.record
    const round = record?.rounds.find((r) => r.n === n)
    const row = timeline.querySelector<HTMLElement>(`.round[data-row="${n}"]`)
    if (!record || !round || !row) return hideOverlay()
    const lang: Language = payload?.settings.language ?? 'en'
    if (n !== hovered) picking = false
    hovered = n
    for (const other of Array.from(timeline.querySelectorAll('.round.hovered'))) other.classList.remove('hovered')
    row.classList.add('hovered')

    hoverCard.replaceChildren(el('div', 'hc-title', round.title))
    if (round.ask) hoverCard.append(el('div', 'field', el('div', 'label', t(lang, 'askLabel')), el('div', '', round.ask)))
    if (round.result) hoverCard.append(el('div', 'field', el('div', 'label', t(lang, 'resultLabel')), el('div', '', round.result)))
    emojiButton.setAttribute('aria-label', t(lang, 'reactionsButton'))
    emojiButton.setAttribute('aria-expanded', String(picking))
    hoverEmoji.hidden = !picking
    hoverEmoji.replaceChildren(
      ...REACTIONS.map((reaction) => {
        const b = button('pick', image(reaction, lang), () =>
          ask('resurface.toggleReaction', { key: record.key, n: round.n, reaction } as never)
        )
        b.dataset.reaction = reaction
        b.setAttribute('aria-pressed', String(round.reactions.includes(reaction)))
        return b
      })
    )
    overlay.hidden = false

    const box = timelineBox.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    const rowTop = rect.top - box.top
    const viewHeight = timelineBox.clientHeight
    const card = placeOverlay({ anchorTop: rowTop, anchorBottom: rect.bottom - box.top, viewHeight, height: hoverCard.offsetHeight, gap: OVERLAY_GAP, prefer: 'up' })
    overlay.dataset.side = card.side
    hoverCard.style.top = `${card.top}px`
    // The button sits level with the row's first line, over its "how long ago".
    const buttonTop = rowTop + BUTTON_OFFSET
    emojiButton.style.top = `${buttonTop}px`
    if (picking) {
      const column = placeOverlay({
        anchorTop: buttonTop,
        anchorBottom: buttonTop + emojiButton.offsetHeight,
        viewHeight,
        height: hoverEmoji.offsetHeight,
        gap: OVERLAY_GAP,
        prefer: 'down'
      })
      hoverEmoji.style.top = `${column.top}px`
    }
  }

  function hideOverlay(): void {
    cancelHide()
    hovered = null
    picking = false
    overlay.hidden = true
    for (const row of Array.from(timeline.querySelectorAll('.round.hovered'))) row.classList.remove('hovered')
  }

  function scheduleHide(): void {
    cancelHide()
    hideTimer = setTimeout(hideOverlay, hideDelay)
  }

  function cancelHide(): void {
    if (hideTimer !== null) clearTimeout(hideTimer)
    hideTimer = null
  }

  /** Focus leaving a row or the overlay hides it, unless it moved between the two. */
  function leaveFocus(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null
    if (next && (overlay.contains(next) || timeline.contains(next))) return
    scheduleHide()
  }

  function image(reaction: Reaction, lang: Language): HTMLImageElement {
    const img = el('img')
    img.src = emojiSrc(reaction)
    img.alt = t(lang, `reaction_${reaction}`)
    return img
  }

  overlay.addEventListener('mouseenter', cancelHide)
  overlay.addEventListener('mouseleave', scheduleHide)
  overlay.addEventListener('focusout', (event) => leaveFocus(event))
  // The summary card lets the pointer through; the button and the column catch it, so pass
  // their wheel on to the list.
  overlay.addEventListener('wheel', (event) => {
    timeline.scrollTop += event.deltaY
  })
  // Scrolling moves the row away from its overlay. Redrawing the rows can also fire a scroll
  // event without moving anything, so only a real change of position hides it.
  timeline.addEventListener('scroll', () => {
    if (Math.abs(timeline.scrollTop - scrolledTo) > 1) hideOverlay()
    scrolledTo = timeline.scrollTop
  })
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideOverlay()
  })

  host.plugin.on('resurface.updated', (next) => {
    payload = next
    loading = false
    render()
  })
  // Re-ask the worker on a switch of workspace or agent, so the panel never depends on its push alone.
  host.on('workspace.changed', () => void load())
  host.on('agent.status.changed', () => void load())
  // A kept page may sit hidden for a while: draw again on return, so every "how long ago" is current.
  doc.addEventListener('visibilitychange', () => doc.visibilityState === 'visible' && render())
  root.addEventListener('pointerenter', () => render())

  render()
  await load()
}

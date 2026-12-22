// Resurface sidebar panel (html): a linear timeline of one session, built to jog the user's memory.
// Layout follows .specs/prototype/screens/SessionCard.elyx. Header, topic and notes stay put;
// only the timeline scrolls, and it scrolls to the current round when a session comes up.
import type { OrcaFrameApi } from 'orca/frame'
import { ago, t } from './i18n'
import { STYLE } from './panel-style'
import { REACTIONS, type Language, type Reaction, type ResurfaceStatePayload, type Round, type SessionRecord } from './types'
import { VERSION } from './version'

export type PanelHost = Pick<OrcaFrameApi, 'plugin' | 'on'>

export type PanelOptions = {
  /** Runs after the next frame, when a hidden or settling page has its final layout. */
  nextFrame?: (fn: () => void) => void
}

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
  let expanded: number | null = null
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
  const brand = el('span', 'brand', `Resurface v${VERSION}`)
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
  const shell = el(
    'div',
    'shell',
    el('div', 'head', where, brand),
    el('div', 'topic-box', topic, topicMeta),
    error,
    el('div', 'notes', el('div', 'notes-head', notesTitle, notesBadge), notesList, noteForm),
    tlHead,
    timeline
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
    if (record.key !== shownKey) expanded = null
    renderSession(record, lang, Date.now())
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
        rail('working', rows.length, rowCount),
        el('div', 'line static', number((last?.n ?? 0) + 1), el('span', 'title muted', t(lang, 'workingTitle')))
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
  }

  function retryButton(record: SessionRecord, lang: Language, key: 'retry' | 'recordNow', variant = 'outline'): HTMLButtonElement {
    const b = button(variant, t(lang, key), () => ask('resurface.record', { key: record.key } as never))
    b.disabled = record.summarizing
    return b
  }

  function rail(dot: 'past' | 'current' | 'working', index: number, count: number): HTMLElement {
    const classes = ['rail', index > 0 ? 'up' : '', index < count - 1 ? 'down' : ''].filter(Boolean).join(' ')
    return el('div', classes, el('span', `dot ${dot}`))
  }

  function number(n: number): HTMLElement {
    return el('span', 'num', String(n))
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
    const open = expanded === round.n
    const line = button(
      'line',
      el('span', 'line-in', number(round.n), el('span', 'title', round.title), el('span', 'ago', ago(lang, round.at, now))),
      () => {
        expanded = open ? null : round.n
        render()
      }
    )
    line.setAttribute('aria-expanded', String(open))
    const body = el('div', 'body', line)
    if (open) {
      if (round.ask) body.append(el('div', 'field', el('div', 'label', t(lang, 'askLabel')), el('div', '', round.ask)))
      if (round.result) body.append(el('div', 'field', el('div', 'label', t(lang, 'resultLabel')), el('div', '', round.result)))
      body.append(
        el(
          'div',
          'picks',
          ...REACTIONS.map((reaction) => {
            const b = button('pick', image(reaction, lang), () =>
              ask('resurface.toggleReaction', { key: record.key, n: round.n, reaction } as never)
            )
            b.dataset.reaction = reaction
            b.setAttribute('aria-pressed', String(round.reactions.includes(reaction)))
            return b
          })
        )
      )
    } else if (round.reactions.length > 0) {
      body.append(el('div', 'badges', ...round.reactions.map((reaction) => el('span', 'badge', image(reaction, lang)))))
    }
    const classes = ['row', 'round', current ? 'current' : '', open ? 'open' : ''].filter(Boolean).join(' ')
    const row = el('div', classes, rail(current ? 'current' : 'past', index, count), body)
    row.dataset.row = String(round.n)
    return row
  }

  function image(reaction: Reaction, lang: Language): HTMLImageElement {
    const img = el('img')
    img.src = emojiSrc(reaction)
    img.alt = t(lang, `reaction_${reaction}`)
    return img
  }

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

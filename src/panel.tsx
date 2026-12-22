// Resurface sidebar panel: a linear timeline of one session, built to jog the user's memory.
// Layout follows .specs/prototype/screens/SessionCard.elyx.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Checkbox,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  Image,
  Input,
  List,
  ListItem,
  on,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext,
} from 'orca'
import { ago, t } from './i18n'
import { REACTIONS, type Language, type Reaction, type ResurfaceStatePayload, type Round, type SessionRecord } from './types'
import './protocol'

const stateAtom = atom<ResurfaceStatePayload | null>(null)
const loadingAtom = atom<boolean>(true)
const noteDraftAtom = atom<string>('')
const expandedAtom = atom<number | null>(null)
/** Whether the person can see the panel; reading it re-renders on return, so "how long ago" is current. */
let visibleAtom: PanelContext['visible'] | null = null

async function loadState(): Promise<void> {
  try {
    set(stateAtom, await plugin.request('resurface.getState'))
  } finally {
    set(loadingAtom, false)
  }
}

function applyRecord(record: SessionRecord): void {
  const current = read(stateAtom)
  if (current) set(stateAtom, { ...current, record })
}

export function setup(ctx: PanelContext): void {
  visibleAtom = ctx.visible
  ctx.subscriptions.push(
    plugin.on('resurface.updated', (payload) => {
      set(stateAtom, payload)
      set(loadingAtom, false)
    }),
    // Re-ask the worker on a switch of workspace or agent, so the panel never depends on its push alone.
    on('workspace.changed', () => void loadState()),
    on('agent.status.changed', () => void loadState())
  )
  void loadState()
}

export default function Panel() {
  const loading = read(loadingAtom)
  const payload = read(stateAtom)
  const lang: Language = payload?.settings.language ?? 'en'

  if (loading) {
    return (
      <Stack gap="sm" align="center">
        <Spinner label={t(lang, 'loading')} />
      </Stack>
    )
  }

  const record = payload?.record ?? null
  if (!record) {
    return (
      <EmptyState icon="layers" title={t(lang, 'noSession')} description={t(lang, 'noSessionBody')}>
        <Button size="sm" variant="outline" icon="refresh" onPress={() => void loadState()}>
          {t(lang, 'recheck')}
        </Button>
      </EmptyState>
    )
  }

  // Rendering again when the panel comes back into view refreshes every "how long ago".
  if (visibleAtom) read(visibleAtom)
  return <Session record={record} lang={lang} now={Date.now()} />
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

function emojiSrc(reaction: Reaction): string {
  return `assets/emoji/${EMOJI_FILE[reaction]}.png`
}

function Session({ record, lang, now }: { record: SessionRecord; lang: Language; now: number }) {
  const draft = read(noteDraftAtom)
  const expanded = read(expandedAtom)
  const rounds = record.rounds
  const last = rounds.length > 0 ? rounds[rounds.length - 1] : null
  const upTo = record.folded?.upTo ?? 0
  const visible = rounds.filter((r) => r.n > upTo)
  const foldedRounds = rounds.filter((r) => r.n <= upTo)
  const nextN = (last?.n ?? 0) + 1

  const recordNow = async (): Promise<void> => {
    const res = await plugin.request('resurface.record', { key: record.key })
    applyRecord(res.record)
  }
  const addNote = async (): Promise<void> => {
    const text = read(noteDraftAtom).trim()
    if (!text) return
    set(noteDraftAtom, '')
    applyRecord((await plugin.request('resurface.addNote', { key: record.key, text })).record)
  }
  const count = t(lang, 'sessionMeta', { count: rounds.length, rounds: rounds.length })
  const meta = record.forkedFrom
    ? `${t(lang, 'branchedFrom', { title: record.forkedFrom.title, n: record.forkedFrom.round })} · ${count}`
    : last
      ? `${count} · ${ago(lang, last.at, now)}`
      : null

  // One rail runs through every row: the folded segment, the rounds, then the round in progress.
  const rowCount = (upTo > 0 ? 1 : 0) + visible.length + (record.working ? 1 : 0)
  let row = 0
  const rail = (dot: Dot) => {
    const index = row
    row += 1
    return <Gutter dot={dot} up={index > 0} down={index < rowCount - 1} lang={lang} />
  }

  return (
    <Stack gap="md">
      {/* 1. Header: where */}
      <Stack gap="none">
        <Text size="xs" weight="semibold">
          Resurface
        </Text>
        <Text size="xs" muted truncate>
          {record.gitSnapshot
            ? `${record.workspaceName} / ${record.gitSnapshot.branch}`
            : record.workspaceName}
        </Text>
      </Stack>

      {/* 2. Topic */}
      <Stack gap="xs">
        <Text size="xs" weight="semibold" muted>
          {t(lang, 'topicLabel')}
        </Text>
        <Heading level={2}>{record.topic || record.workspaceName}</Heading>
        {meta ? (
          <Text size="xs" muted>
            {meta}
          </Text>
        ) : null}
      </Stack>

      {/* 3. Session-level pinned notes (human only) */}
      <Box border="warning" background="warning" padding="sm" radius="md" gap="xs">
        <Row justify="between" align="center">
          <Text size="xs" weight="semibold" tone="warning">
            {t(lang, 'notesTitle')}
          </Text>
          <Badge tone="warning">{t(lang, 'notesBadge')}</Badge>
        </Row>
        {record.humanNotes.map((note) => (
          <Row key={note.id} justify="between" align="center" gap="xs">
            <Checkbox
              label={note.text}
              checked={note.done}
              onChange={() =>
                void plugin
                  .request('resurface.toggleNote', { key: record.key, noteId: note.id })
                  .then((res) => applyRecord(res.record))
              }
            />
            <IconButton
              icon="close"
              label={t(lang, 'deleteNote')}
              size="xs"
              variant="ghost"
              onPress={() =>
                void plugin
                  .request('resurface.deleteNote', { key: record.key, noteId: note.id })
                  .then((res) => applyRecord(res.record))
              }
            />
          </Row>
        ))}
        <Row gap="xs" align="center" justify="between">
          <Box grow>
            <Input
              label={t(lang, 'addNote')}
              labelHidden
              value={draft}
              onChange={(val) => set(noteDraftAtom, val)}
              onSubmit={() => void addNote()}
            />
          </Box>
          <Button size="xs" variant="outline" onPress={() => void addNote()}>
            {t(lang, 'addNote')}
          </Button>
        </Row>
      </Box>

      {/* 4. Timeline */}
      <Stack gap="none">
        <Row gap="xs" align="center">
          <Text size="xs" weight="semibold" muted>
            {t(lang, 'timelineTitle')}
          </Text>
          {record.summarizing ? (
            <Row gap="xs" align="center">
              <Spinner label={t(lang, 'recording')} labelHidden />
              <Text size="xs" muted>
                {t(lang, 'recording')}
              </Text>
            </Row>
          ) : null}
        </Row>
        {rowCount === 0 ? (
          <Box border background="card" padding="sm" radius="md" gap="xs">
            <Text weight="semibold">{t(lang, 'emptyTitle')}</Text>
            <Text size="xs" muted>
              {t(lang, 'emptyBody')}
            </Text>
            <Button size="xs" variant="solid" disabled={record.summarizing} onPress={() => void recordNow()}>
              {t(lang, 'recordNow')}
            </Button>
          </Box>
        ) : null}
        {upTo > 0 ? (
          <Row key="folded" gap="xs" align="stretch">
            {rail('folded')}
            <Box grow>
              <Collapsible title={`${foldedRounds[0]?.n ?? 1}–${upTo} · ${record.folded?.summary ?? ''}`}>
                <Stack gap="xs">
                  {foldedRounds.map((r) => (
                    <Text key={r.n} size="xs" muted>
                      {`${r.n} · ${r.title}`}
                    </Text>
                  ))}
                </Stack>
              </Collapsible>
            </Box>
          </Row>
        ) : null}
        {visible.map((round) => {
          const isCurrent = round === last && !record.working
          return (
            <Row key={round.n} gap="xs" align="stretch">
              {rail(isCurrent ? 'current' : 'past')}
              <Box grow gap="none">
                {expanded === round.n ? (
                  <RoundDetail record={record} round={round} lang={lang} now={now} />
                ) : (
                  <List label={t(lang, 'timelineTitle')}>
                    <ListItem current={isCurrent} onPress={() => set(expandedAtom, round.n)}>
                      <RoundLine round={round} strong={isCurrent} lang={lang} now={now} />
                      {round.reactions.length > 0 ? <ReactionBadges reactions={round.reactions} lang={lang} /> : null}
                    </ListItem>
                  </List>
                )}
              </Box>
            </Row>
          )
        })}
        {record.working ? (
          <Row key="working" gap="xs" align="stretch">
            {rail('working')}
            <Box grow>
              <List label={t(lang, 'timelineTitle')}>
                <ListItem>
                  <Row gap="xs" align="center">
                    <RoundNumber n={nextN} />
                    <Text muted>{t(lang, 'workingTitle')}</Text>
                  </Row>
                </ListItem>
              </List>
            </Box>
          </Row>
        ) : null}
      </Stack>

      {record.lastError ? (
        <Callout tone="danger" title={t(lang, 'errorTitle')}>
          <Stack gap="xs">
            <Text size="xs">{record.lastError}</Text>
            <Text size="xs" muted>
              {t(lang, 'errorHint')}
            </Text>
            <Button size="xs" variant="outline" disabled={record.summarizing} onPress={() => void recordNow()}>
              {t(lang, 'retry')}
            </Button>
          </Stack>
        </Callout>
      ) : null}
    </Stack>
  )
}

/** The round number in a small bordered box, between the rail and the summary. */
function RoundNumber({ n }: { n: number }) {
  return (
    <Box border radius="sm" paddingX="xs" shrink={false}>
      <Text size="xs" muted weight="semibold">
        {String(n)}
      </Text>
    </Box>
  )
}

/** Number, one-line summary, how long ago. */
function RoundLine({ round, strong, lang, now }: { round: Round; strong: boolean; lang: Language; now: number }) {
  return (
    <Row gap="xs" align="center">
      <RoundNumber n={round.n} />
      <Box grow>
        <Text truncate weight={strong ? 'semibold' : undefined}>
          {round.title}
        </Text>
      </Box>
      <Box shrink={false}>
        <Text size="xs" muted>
          {ago(lang, round.at, now)}
        </Text>
      </Box>
    </Row>
  )
}

/** The second line: one small badge per emoji on the round. */
function ReactionBadges({ reactions, lang }: { reactions: readonly Reaction[]; lang: Language }) {
  return (
    <Row gap="xs">
      {reactions.map((reaction) => (
        <Box key={reaction} border radius="full" paddingX="sm" paddingY="xs">
          <Box width={14} height={14}>
            <Image src={emojiSrc(reaction)} alt={t(lang, `reaction_${reaction}`)} size="full" />
          </Box>
        </Box>
      ))}
    </Row>
  )
}

type Dot = 'past' | 'current' | 'working' | 'folded'

// Rail geometry: the dot's centre sits level with the first text line of a row.
const RAIL_WIDTH = 16
const DOT = 10
const DOT_TOP = 8

// Rails take their colour from tone borders: tone backgrounds are only faint tints.
function Gutter({ dot, up, down, lang }: { dot: Dot; up: boolean; down: boolean; lang: Language }) {
  return (
    <Box width={RAIL_WIDTH} gap="none" align="center" shrink={false}>
      {up ? <Box width={2} height={DOT_TOP} border="accent" /> : <Box height={DOT_TOP} />}
      <Box width={DOT} height={DOT} align="center" justify="center">
        {dot === 'working' ? (
          <Spinner label={t(lang, 'workingTitle')} labelHidden />
        ) : (
          <Text size="xs" muted={dot === 'past'}>
            {dot === 'folded' ? '○' : '●'}
          </Text>
        )}
      </Box>
      {down ? <Box grow width={2} border="accent" /> : <Box grow />}
    </Box>
  )
}

/** The opened round: its line (press to close), what was asked, the result, and the emoji toggles. */
function RoundDetail({ record, round, lang, now }: { record: SessionRecord; round: Round; lang: Language; now: number }) {
  const toggle = (reaction: Reaction): void =>
    void plugin
      .request('resurface.toggleReaction', { key: record.key, n: round.n, reaction })
      .then((res) => applyRecord(res.record))

  return (
    <Box border background="card" padding="sm" radius="md" gap="xs">
      <List label={t(lang, 'timelineTitle')}>
        <ListItem onPress={() => set(expandedAtom, null)}>
          <RoundLine round={round} strong lang={lang} now={now} />
        </ListItem>
      </List>
      {round.ask ? (
        <Stack gap="none">
          <Text size="xs" weight="semibold" muted>
            {t(lang, 'askLabel')}
          </Text>
          <Text size="sm">{round.ask}</Text>
        </Stack>
      ) : null}
      {round.result ? (
        <Stack gap="none">
          <Text size="xs" weight="semibold" muted>
            {t(lang, 'resultLabel')}
          </Text>
          <Text size="sm">{round.result}</Text>
        </Stack>
      ) : null}
      <Row gap="none" wrap>
        {REACTIONS.map((reaction) => {
          const on = round.reactions.includes(reaction)
          const name = t(lang, `reaction_${reaction}`)
          return (
            <List key={reaction} label={name}>
              <ListItem key={reaction} current={on} onPress={() => toggle(reaction)}>
                <Box width={18} height={18}>
                  <Image src={emojiSrc(reaction)} alt={on ? t(lang, 'reactionOn', { name }) : name} size="full" />
                </Box>
              </ListItem>
            </List>
          )
        })}
      </Row>
    </Box>
  )
}

// Resurface sidebar panel: a forked timeline of one session, built to jog the user's memory.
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
  Input,
  List,
  ListItem,
  plugin,
  read,
  Row,
  Select,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext,
  type Tone
} from 'orca'
import { t } from './i18n'
import { countThreads, deriveStatus, isFork, layoutTimeline, type Cell, type LayoutRow } from './timeline'
import type { Language, ResurfaceStatePayload, Round, SessionRecord, SessionStatus } from './types'
import './protocol'

const stateAtom = atom<ResurfaceStatePayload | null>(null)
const loadingAtom = atom<boolean>(true)
const noteDraftAtom = atom<string>('')
const roundNoteDraftAtom = atom<string>('')
const expandedAtom = atom<number | null>(null)
const reparentAtom = atom<number | null>(null)

const STATUS_TONE: Record<SessionStatus, Tone> = {
  working: 'accent',
  ready: 'success',
  snoozed: 'warning',
  closable: 'neutral'
}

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
  ctx.subscriptions.push(
    plugin.on('resurface.updated', (payload) => {
      set(stateAtom, payload)
      set(loadingAtom, false)
    })
  )
  void loadState()
}

/** Absolute, never stale: time of day for today, with the date for earlier days. */
function stamp(at: number, lang: Language, now = Date.now()): string {
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US'
  const date = new Date(at)
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
  if (date.toDateString() === new Date(now).toDateString()) return time
  return `${date.toLocaleDateString(locale, { month: 'short', day: 'numeric' })} ${time}`
}

function roundMeta(round: Round, isCurrent: boolean, lang: Language): string {
  const parts = [`${t(lang, 'round', { n: round.n })} · ${stamp(round.at, lang)}`]
  if (isFork(round) && round.parent !== null) parts.push(t(lang, 'fork', { parent: round.parent }))
  if (isCurrent) parts.push(t(lang, 'now'))
  return parts.join(' · ')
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

  return <Session record={record} lang={lang} />
}

function Session({ record, lang }: { record: SessionRecord; lang: Language }) {
  const status = deriveStatus(record)
  const draft = read(noteDraftAtom)
  const expanded = read(expandedAtom)
  const rounds = record.rounds
  const last = rounds.length > 0 ? rounds[rounds.length - 1] : null
  const rows = layoutTimeline(rounds, record.folded, { workingRound: record.working })
  const threads = countThreads(rows)
  const foldedRounds = record.folded ? rounds.filter((r) => r.n <= (record.folded?.upTo ?? 0)) : []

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

  return (
    <Stack gap="md">
      {/* 1. Header: where, status, manual mark, record now */}
      <Stack gap="xs">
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
        <Row gap="xs" align="center" wrap>
          <Badge tone={STATUS_TONE[status]}>{t(lang, `status.${status}`)}</Badge>
          <Select
            label={t(lang, 'markLabel')}
            labelHidden
            placeholder={t(lang, 'markPlaceholder')}
            value={record.mark ?? undefined}
            disabled={record.working}
            options={[
              { value: 'snoozed', label: t(lang, 'menuSnooze') },
              { value: 'closable', label: t(lang, 'menuClosable') },
              { value: 'clear', label: t(lang, 'menuClear') }
            ]}
            onChange={(value) =>
              void plugin
                .request('resurface.setMark', {
                  key: record.key,
                  mark: value === 'snoozed' || value === 'closable' ? value : null
                })
                .then((res) => applyRecord(res.record))
            }
          />
          <IconButton
            icon="refresh"
            label={t(lang, 'recordNow')}
            size="xs"
            variant="ghost"
            disabled={record.summarizing}
            onPress={() => void recordNow()}
          />
        </Row>
      </Stack>

      {/* 2. Topic */}
      <Stack gap="xs">
        <Text size="xs" weight="semibold" muted>
          {t(lang, 'topicLabel')}
        </Text>
        <Heading level={2}>{record.topic || record.workspaceName}</Heading>
        {last ? (
          <Text size="xs" muted>
            {`${t(lang, 'sessionMeta', { count: rounds.length, rounds: rounds.length, threads })} · ${stamp(last.at, lang)}`}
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
        <Row gap="xs" align="center">
          <Input
            label={t(lang, 'addNote')}
            labelHidden
            value={draft}
            placeholder={t(lang, 'notePlaceholder')}
            onChange={(val) => set(noteDraftAtom, val)}
            onSubmit={() => void addNote()}
          />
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
        {rows.length === 0 ? (
          <Box border background="card" padding="sm" radius="md" gap="xs">
            <Text weight="semibold">{t(lang, 'emptyTitle')}</Text>
            <Text size="xs" muted>
              {t(lang, 'emptyBody')}
            </Text>
            <Button size="xs" variant="solid" disabled={record.summarizing} onPress={() => void recordNow()}>
              {t(lang, 'recordNow')}
            </Button>
          </Box>
        ) : (
          rows.map((row, idx) => {
            const gutter = <Gutter row={row} />
            if (row.kind === 'folded') {
              return (
                <Row key="folded" gap="xs" align="stretch">
                  {gutter}
                  <Collapsible
                    title={t(lang, 'foldedTitle', { count: record.folded?.upTo ?? 0 })}
                    description={record.folded?.summary}
                  >
                    <Stack gap="xs">
                      {foldedRounds.map((r) => (
                        <Text key={r.n} size="xs" muted>
                          {`${t(lang, 'round', { n: r.n })} · ${r.title}`}
                        </Text>
                      ))}
                    </Stack>
                  </Collapsible>
                </Row>
              )
            }
            const round = rounds.find((r) => r.n === row.n)
            const isLast = idx === rows.length - 1
            if (!round) {
              // The round in progress: no content yet.
              return (
                <Row key="working" gap="xs" align="stretch">
                  {gutter}
                  <List label={t(lang, 'timelineTitle')}>
                    <ListItem
                      title={t(lang, 'workingTitle')}
                      description={t(lang, 'roundWorking', { n: row.n })}
                    />
                  </List>
                </Row>
              )
            }
            const isCurrent = isLast && !record.working
            return (
              <Row key={round.n} gap="xs" align="stretch">
                {gutter}
                <Box grow gap="xs">
                  <List label={t(lang, 'timelineTitle')}>
                    <ListItem
                      title={round.title}
                      description={roundMeta(round, isCurrent, lang)}
                      current={isCurrent}
                      onPress={() => {
                        set(expandedAtom, expanded === round.n ? null : round.n)
                        set(reparentAtom, null)
                        set(roundNoteDraftAtom, '')
                      }}
                    >
                      {round.note ? <Badge tone="warning">{t(lang, 'noteTag')}</Badge> : null}
                    </ListItem>
                  </List>
                  {expanded === round.n ? (
                    <RoundDetail record={record} round={round} lang={lang} />
                  ) : null}
                </Box>
              </Row>
            )
          })
        )}
      </Stack>

      {/* 5. Environment, one line */}
      <EnvLine record={record} lang={lang} />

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

// Lane geometry: the dot's centre sits level with the first text line of a row.
const CELL_WIDTH = 16
const DOT = 10
const DOT_TOP = 8

// Rails and dots take their colour from tone borders: tone backgrounds are only faint tints.
function Rail({ horizontal }: { horizontal?: boolean }) {
  return horizontal ? (
    <Box grow height={2} border="accent" />
  ) : (
    <Box grow width={2} border="accent" />
  )
}

function LaneCell({ cell }: { cell: Cell }) {
  const through = cell.up || cell.down
  return (
    <Box width={CELL_WIDTH} gap="none" align="center" shrink={false}>
      {cell.up ? <Box width={2} height={DOT_TOP} border="accent" /> : <Box height={DOT_TOP} />}
      <Box direction="row" gap="none" align="center" width={CELL_WIDTH} height={DOT}>
        {cell.left ? <Rail horizontal /> : <Box grow />}
        {cell.dot ? (
          <Box width={DOT} height={DOT} align="center" justify="center">
            <Text size="xs" muted={cell.dot === 'past'}>
              {cell.dot === 'folded' || cell.dot === 'working' ? '○' : '●'}
            </Text>
          </Box>
        ) : through ? (
          <Box width={2} height={DOT} border="accent" />
        ) : (
          <Box width={2} />
        )}
        {cell.right ? <Rail horizontal /> : <Box grow />}
      </Box>
      {cell.down ? <Box grow width={2} border="accent" /> : <Box grow />}
    </Box>
  )
}

function Gutter({ row }: { row: LayoutRow }) {
  return (
    <Box direction="row" gap="none" align="stretch" shrink={false}>
      {row.cells.map((cell, k) => (
        <LaneCell key={k} cell={cell} />
      ))}
    </Box>
  )
}

function RoundDetail({ record, round, lang }: { record: SessionRecord; round: Round; lang: Language }) {
  const noteDraft = read(roundNoteDraftAtom)
  const reparenting = read(reparentAtom) === round.n
  const earlier = record.rounds.filter((r) => r.n < round.n)

  const saveNote = async (note: string): Promise<void> => {
    set(roundNoteDraftAtom, '')
    const res = await plugin.request('resurface.setRoundNote', { key: record.key, n: round.n, note })
    applyRecord(res.record)
  }

  return (
    <Box border background="card" padding="sm" radius="md" gap="xs">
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

      {round.note ? (
        <Box border="warning" background="warning" padding="xs" radius="sm" gap="none">
          <Row justify="between" align="center" gap="xs">
            <Text size="xs" weight="semibold" tone="warning">
              {t(lang, 'nodeNoteLabel')}
            </Text>
            <IconButton
              icon="close"
              label={t(lang, 'deleteNote')}
              size="xs"
              variant="ghost"
              onPress={() => void saveNote('')}
            />
          </Row>
          <Text size="sm">{round.note}</Text>
        </Box>
      ) : (
        <Row gap="xs" align="center">
          <Input
            label={t(lang, 'addNodeNote')}
            labelHidden
            value={noteDraft}
            placeholder={t(lang, 'nodeNotePlaceholder')}
            onChange={(val) => set(roundNoteDraftAtom, val)}
            onSubmit={() => void saveNote(read(roundNoteDraftAtom))}
          />
          <Button size="xs" variant="outline" onPress={() => void saveNote(noteDraft)}>
            {t(lang, 'addNodeNote')}
          </Button>
        </Row>
      )}

      {earlier.length > 0 ? (
        <Stack gap="xs">
          <Row>
            <Button
              size="xs"
              variant="outline"
              onPress={() => set(reparentAtom, reparenting ? null : round.n)}
            >
              {t(lang, 'reparent')}
            </Button>
          </Row>
          {reparenting ? (
            <Stack gap="xs">
              <Select
                label={t(lang, 'reparentTitle')}
                value={String(round.parent ?? earlier[earlier.length - 1].n)}
                options={earlier.map((r) => ({
                  value: String(r.n),
                  label: `${t(lang, 'round', { n: r.n })} · ${r.title}`
                }))}
                onChange={(value) =>
                  void plugin
                    .request('resurface.setParent', {
                      key: record.key,
                      n: round.n,
                      parent: Number(value)
                    })
                    .then((res) => {
                      applyRecord(res.record)
                      set(reparentAtom, null)
                    })
                }
              />
              <Text size="xs" muted>
                {t(lang, 'reparentHint')}
              </Text>
            </Stack>
          ) : null}
        </Stack>
      ) : null}
    </Box>
  )
}

function EnvLine({ record, lang }: { record: SessionRecord; lang: Language }) {
  if (record.envKind === 'git' && record.gitSnapshot) {
    const { branch, dirtyCount } = record.gitSnapshot
    return (
      <Text size="xs" muted truncate>
        {dirtyCount === 0
          ? t(lang, 'envGit_clean', { branch })
          : t(lang, 'envGit', { branch, count: dirtyCount })}
      </Text>
    )
  }
  if (record.envKind === 'folder' && record.recentFiles.length > 0) {
    return (
      <Text size="xs" muted>
        {t(lang, 'envFolder', { count: record.recentFiles.length })}
      </Text>
    )
  }
  return null
}

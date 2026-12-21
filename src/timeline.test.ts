import { assert, test } from 'orca/testing'
import {
  appendRound,
  deriveStatus,
  foldCandidate,
  isFork,
  layoutTimeline,
  reparent,
  resolveParent,
  setRoundNote
} from './timeline'
import type { LayoutRow } from './timeline'
import type { Round } from './types'

// Readable form of a row's cells: one char per lane (dot, elbow, rail) plus a link char.
function ascii(row: LayoutRow): string {
  const sym = { past: '●', current: '◉', working: '○', folded: '○' }
  return row.cells
    .map((c, k) => {
      const ch = c.dot
        ? sym[c.dot]
        : c.left && !c.right
          ? '╮'
          : c.up || c.down
            ? '│'
            : c.left || c.right
              ? '─'
              : ' '
      return ch + (c.right && k < row.cells.length - 1 ? '─' : ' ')
    })
    .join('')
    .trimEnd()
}

function round(n: number, parent: number | null): Round {
  return { n, title: `t${n}`, ask: '', result: '', parent, parentManual: false, note: '', at: n }
}

// The prototype's example: round 5 comes back to round 2 and branches off.
const EXAMPLE = [round(1, null), round(2, 1), round(3, 2), round(4, 3), round(5, 2), round(6, 5)]

test('status is derived: working beats a mark, a mark beats ready', () => {
  assert.equal(deriveStatus({ working: true, mark: 'snoozed' }), 'working')
  assert.equal(deriveStatus({ working: false, mark: 'snoozed' }), 'snoozed')
  assert.equal(deriveStatus({ working: false, mark: 'closable' }), 'closable')
  assert.equal(deriveStatus({ working: false, mark: null }), 'ready')
})

test('parent falls back to the previous round when the AI answer is unusable', () => {
  const rounds = EXAMPLE.slice(0, 4)
  assert.equal(resolveParent(rounds, 5, 2), 2)
  assert.equal(resolveParent(rounds, 5, '2'), 2)
  assert.equal(resolveParent(rounds, 5, 9), 4)
  assert.equal(resolveParent(rounds, 5, 5), 4)
  assert.equal(resolveParent(rounds, 5, null), 4)
  assert.equal(resolveParent(rounds, 5, 'two'), 4)
  assert.equal(resolveParent([], 1, 3), null)
})

test('appendRound numbers rounds and records forks', () => {
  const rounds = appendRound(EXAMPLE.slice(0, 4), { title: 'x', ask: 'a', result: 'r', parent: 2 }, 99)
  const added = rounds[rounds.length - 1]
  assert.equal(added.n, 5)
  assert.equal(added.parent, 2)
  assert.equal(added.parentManual, false)
  assert.equal(isFork(added), true)
  assert.equal(isFork(rounds[3]), false)
})

test('a manual parent is flagged and must point to an earlier round', () => {
  const moved = reparent(EXAMPLE, 6, 3)
  assert.ok(moved)
  assert.equal(moved?.[5].parent, 3)
  assert.equal(moved?.[5].parentManual, true)
  assert.equal(reparent(EXAMPLE, 3, 3), null)
  assert.equal(reparent(EXAMPLE, 3, 5), null)
  assert.equal(reparent(EXAMPLE, 42, 1), null)
})

test('round notes are trimmed and can be cleared', () => {
  const noted = setRoundNote(EXAMPLE, 3, '  recheck  ')
  assert.equal(noted[2].note, 'recheck')
  assert.equal(setRoundNote(noted, 3, '')[2].note, '')
})

test('layout draws the example fork: round 5 leaves round 2 into lane 1', () => {
  const rows = layoutTimeline(EXAMPLE, null)
  assert.deepEqual(
    rows.map((r) => r.lane),
    [0, 0, 0, 0, 1, 1]
  )
  assert.deepEqual(rows.map(ascii), ['●', '●─╮', '● │', '● │', '  ●', '  ◉'])
  // Rails: lane 0 runs rounds 1-4, the fork rail runs from round 2's row to round 6.
  assert.deepEqual(rows.map((r) => r.cells[0].down), [true, true, true, false, false, false])
  assert.deepEqual(rows.map((r) => r.cells[1].down), [false, true, true, true, true, false])
  assert.deepEqual(rows.map((r) => r.cells[1].up), [false, false, true, true, true, true])
})

test('a straight session stays in one lane and marks the last round current', () => {
  const rows = layoutTimeline([round(1, null), round(2, 1), round(3, 2)], null)
  assert.deepEqual(rows.map(ascii), ['●', '●', '◉'])
  assert.deepEqual(rows.map((r) => [r.cells[0].up, r.cells[0].down]), [[false, true], [true, true], [true, false]])
  assert.equal(rows.every((r) => r.lane === 0), true)
})

test('a round in progress gets a hollow node after the last round', () => {
  const rows = layoutTimeline(EXAMPLE, null, { workingRound: true })
  assert.equal(rows.length, 7)
  assert.equal(rows[6].n, 7)
  assert.equal(rows[6].lane, 1)
  assert.equal(ascii(rows[6]), '  ○')
  assert.equal(ascii(rows[5]), '  ●')
})

test('branches that overlap in rows get separate lanes, finished ones are reused', () => {
  // 4 and 6 both fork from round 1 and are open at the same time.
  const overlapping = layoutTimeline(
    [round(1, null), round(2, 1), round(3, 2), round(4, 1), round(5, 4), round(6, 1)],
    null
  )
  assert.deepEqual(overlapping.map((r) => r.lane), [0, 0, 0, 1, 1, 2])
  // Branch 4 (rows 1..3) is finished before round 8 forks from round 6 (row 5), so lane 1 is reused.
  const reused = layoutTimeline(
    [round(1, null), round(2, 1), round(3, 2), round(4, 2), round(5, 3), round(6, 5), round(7, 6), round(8, 6)],
    null
  )
  assert.deepEqual(reused.map((r) => r.lane), [0, 0, 0, 1, 0, 0, 0, 1])
})

test('folded rounds collapse into one row and forks into them hang off it', () => {
  const rounds = Array.from({ length: 12 }, (_, i) => round(i + 1, i === 0 ? null : i))
  rounds[10] = round(11, 9)
  const rows = layoutTimeline(rounds, { upTo: 8, summary: 's' })
  assert.deepEqual(rows.map((r) => r.n), [0, 9, 10, 11, 12])
  assert.equal(rows[0].kind, 'folded')
  assert.equal(ascii(rows[0]), '○')
  assert.equal(rows[3].lane, 1)
  const toFolded = layoutTimeline(
    [...rounds.slice(0, 11), round(12, 3)],
    { upTo: 8, summary: 's' }
  )
  // Round 12 now forks from the folded row too, while the fork 11 is still open: a third lane.
  assert.equal(toFolded[toFolded.length - 1].lane, 2)
})

test('folding starts past the threshold and only moves forward', () => {
  const make = (count: number) => Array.from({ length: count }, (_, i) => round(i + 1, i === 0 ? null : i))
  assert.equal(foldCandidate(make(12), null), null)
  assert.equal(foldCandidate(make(13), null), 5)
  assert.equal(foldCandidate(make(13), { upTo: 5, summary: '' }), null)
  assert.equal(foldCandidate(make(14), { upTo: 5, summary: '' }), 6)
})

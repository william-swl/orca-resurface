// Pure timeline logic: parents, forks, lane layout, folding, derived status.
// Kept free of Orca APIs so every rule here is unit-tested (see timeline.test.ts).
import type { FoldedSegment, Round, SessionRecord, SessionStatus } from './types'

export const FOLD_THRESHOLD = 12
export const KEEP_VISIBLE = 8

export function deriveStatus(record: Pick<SessionRecord, 'working' | 'mark'>): SessionStatus {
  if (record.working) return 'working'
  return record.mark ?? 'ready'
}

/** A usable parent is an existing earlier round; anything else falls back to the previous round. */
export function resolveParent(rounds: readonly Round[], n: number, candidate: unknown): number | null {
  if (n <= 1) return null
  const num = typeof candidate === 'string' ? Number(candidate) : candidate
  if (typeof num === 'number' && Number.isInteger(num) && rounds.some((r) => r.n === num)) return num
  return n - 1
}

export type RoundDraft = {
  title: string
  ask: string
  result: string
  parent?: unknown
  durationSec?: number
}

export function appendRound(rounds: readonly Round[], draft: RoundDraft, at: number): Round[] {
  const n = rounds.length > 0 ? rounds[rounds.length - 1].n + 1 : 1
  const parent = resolveParent(rounds, n, draft.parent)
  const round: Round = {
    n,
    title: draft.title,
    ask: draft.ask,
    result: draft.result,
    parent,
    parentManual: false,
    note: '',
    at,
    ...(typeof draft.durationSec === 'number' ? { durationSec: draft.durationSec } : {})
  }
  return [...rounds, round]
}

/** Human re-parenting. Returns null when the move is not allowed (unknown round, parent not earlier). */
export function reparent(rounds: readonly Round[], n: number, parent: number): Round[] | null {
  if (!Number.isInteger(parent) || parent < 1 || parent >= n) return null
  if (!rounds.some((r) => r.n === n)) return null
  return rounds.map((r) => (r.n === n ? { ...r, parent, parentManual: true } : r))
}

export function setRoundNote(rounds: readonly Round[], n: number, note: string): Round[] {
  return rounds.map((r) => (r.n === n ? { ...r, note: note.trim() } : r))
}

/** The last round to fold into a one-line segment, or null when nothing new should fold. */
export function foldCandidate(
  rounds: readonly Round[],
  folded: FoldedSegment | null
): number | null {
  const total = rounds.length > 0 ? rounds[rounds.length - 1].n : 0
  if (total <= FOLD_THRESHOLD) return null
  const upTo = total - KEEP_VISIBLE
  if (upTo <= (folded?.upTo ?? 0)) return null
  return upTo
}

/** A fork is a round whose parent is not the round right before it. */
export function isFork(round: Round): boolean {
  return round.parent !== null && round.parent !== round.n - 1
}

/** Distinct lanes used, i.e. "threads" in the header. */
export function countThreads(rows: readonly LayoutRow[]): number {
  return rows.reduce((max, r) => Math.max(max, r.lane + 1), 1)
}

export type Dot = 'past' | 'current' | 'working' | 'folded'

/** One lane's cell in one row: an optional dot plus rails touching its top/bottom/left/right edges. */
export type Cell = {
  dot: Dot | null
  up: boolean
  down: boolean
  left: boolean
  right: boolean
}

export type LayoutRow = {
  /** Round number; the folded segment row uses `FOLDED_ROW`. */
  n: number
  lane: number
  kind: 'folded' | 'round'
  /** One cell per lane, left to right. */
  cells: Cell[]
}

export const FOLDED_ROW = 0

type Node = { id: number; parent: number | null; kind: 'folded' | 'round' }
type Branch = { nodes: number[]; startRow: number; endRow: number; lane: number }

/**
 * Lays rounds out as lanes. The first child of a node continues its lane; later children
 * branch into a new lane that leaves the parent's row. Branches whose rows do not overlap
 * share a lane. Rounds inside the folded segment collapse into one row at the top.
 */
export function layoutTimeline(
  rounds: readonly Round[],
  folded: FoldedSegment | null,
  options: { workingRound?: boolean } = {}
): LayoutRow[] {
  const upTo = folded?.upTo ?? 0
  const nodes: Node[] = []
  if (upTo > 0) nodes.push({ id: FOLDED_ROW, parent: null, kind: 'folded' })
  for (const r of rounds) {
    if (r.n <= upTo) continue
    const parent = r.parent === null ? null : r.parent <= upTo ? FOLDED_ROW : r.parent
    nodes.push({ id: r.n, parent: nodes.length === 0 ? null : parent, kind: 'round' })
  }
  if (options.workingRound) {
    const lastN = rounds.length > 0 ? rounds[rounds.length - 1].n : 0
    nodes.push({ id: lastN + 1, parent: lastN > 0 ? lastN : null, kind: 'round' })
  }
  if (nodes.length === 0) return []

  const rowOf = new Map<number, number>()
  nodes.forEach((n, i) => rowOf.set(n.id, i))

  // Pass 1: group nodes into branches (first child continues, later children fork).
  const branchOf = new Map<number, Branch>()
  const hasChild = new Set<number>()
  const branches: Branch[] = []
  nodes.forEach((node, row) => {
    const parentBranch = node.parent !== null ? branchOf.get(node.parent) : undefined
    if (parentBranch && !hasChild.has(node.parent as number)) {
      hasChild.add(node.parent as number)
      parentBranch.nodes.push(node.id)
      parentBranch.endRow = row
      branchOf.set(node.id, parentBranch)
      return
    }
    const startRow = node.parent !== null && rowOf.has(node.parent) ? (rowOf.get(node.parent) as number) : row
    if (node.parent !== null) hasChild.add(node.parent)
    const branch: Branch = { nodes: [node.id], startRow, endRow: row, lane: 0 }
    branches.push(branch)
    branchOf.set(node.id, branch)
  })

  // Pass 2: pack branches into lanes. The first branch is the main lane.
  const laneEnd: number[] = [branches[0].endRow]
  branches[0].lane = 0
  for (const b of branches.slice(1)) {
    let lane = 1
    while (lane < laneEnd.length && laneEnd[lane] >= b.startRow) lane += 1
    b.lane = lane
    laneEnd[lane] = b.endRow
  }
  const laneCount = laneEnd.length

  const lastId = nodes[nodes.length - 1].id
  return nodes.map((node, row) => {
    const own = branchOf.get(node.id) as Branch
    const cells: Cell[] = Array.from({ length: laneCount }, () => ({
      dot: null,
      up: false,
      down: false,
      left: false,
      right: false
    }))

    // A branch's rail runs from its parent's row down to its last round.
    for (const b of branches) {
      if (row > b.startRow && row <= b.endRow) cells[b.lane].up = true
      if (row >= b.startRow && row < b.endRow) cells[b.lane].down = true
    }
    // Branches leaving this row: a horizontal link from the parent's lane into theirs.
    for (const b of branches) {
      if (b.startRow !== row || b.nodes[0] === node.id) continue
      const lo = Math.min(own.lane, b.lane)
      const hi = Math.max(own.lane, b.lane)
      cells[lo].right = true
      cells[hi].left = true
      for (let k = lo + 1; k < hi; k += 1) {
        cells[k].left = true
        cells[k].right = true
      }
    }
    const isWorking = options.workingRound === true && node.id === lastId
    const isCurrent = !options.workingRound && node.id === lastId
    cells[own.lane].dot =
      node.kind === 'folded' ? 'folded' : isWorking ? 'working' : isCurrent ? 'current' : 'past'
    return { n: node.id, lane: own.lane, kind: node.kind, cells }
  })
}

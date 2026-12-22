// Pure timeline logic: numbering, reactions, branching, folding.
// Kept free of Orca APIs so every rule here is unit-tested (see timeline.test.ts).
import { REACTIONS, type FoldedSegment, type Reaction, type Round, type SessionRecord } from './types'

export const FOLD_THRESHOLD = 12
export const KEEP_VISIBLE = 8

export type RoundDraft = {
  title: string
  ask: string
  result: string
}

/** Adds the next round; `turn` is the transcript turn it records. */
export function appendRound(rounds: readonly Round[], draft: RoundDraft, turn: number, at: number): Round[] {
  const n = rounds.length > 0 ? rounds[rounds.length - 1].n + 1 : 1
  return [...rounds, { n, title: draft.title, ask: draft.ask, result: draft.result, reactions: [], turn, at }]
}

/** Puts `reaction` on round `n`, or takes it off when it is there. Badges keep `REACTIONS` order. */
export function toggleReaction(rounds: readonly Round[], n: number, reaction: Reaction): Round[] {
  if (!REACTIONS.includes(reaction)) return [...rounds]
  return rounds.map((r) => {
    if (r.n !== n) return r
    const on = r.reactions.includes(reaction)
    return { ...r, reactions: REACTIONS.filter((x) => (x === reaction ? !on : r.reactions.includes(x))) }
  })
}

/**
 * What a session branched off `parent` after transcript turn `turn` starts with: the parent's rounds
 * up to that turn (reactions included), its fold when the fold only covers those rounds, and where it
 * came from.
 */
export function branchFrom(
  parent: Pick<SessionRecord, 'topic' | 'rounds' | 'folded'>,
  turn: number
): Pick<SessionRecord, 'rounds' | 'folded' | 'forkedFrom'> {
  const rounds = parent.rounds.filter((r) => r.turn <= turn)
  const last = rounds.at(-1)
  return {
    rounds,
    folded: parent.folded && last && parent.folded.upTo <= last.n ? parent.folded : null,
    forkedFrom: last ? { title: parent.topic, round: last.n } : null
  }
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

// Pure timeline logic: numbering, reactions, branching.
// Kept free of Orca APIs so every rule here is unit-tested (see timeline.test.ts).
import { REACTIONS, type Reaction, type Round, type SessionRecord } from './types'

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
 * up to that turn (reactions included) and where it came from.
 */
export function branchFrom(
  parent: Pick<SessionRecord, 'topic' | 'rounds'>,
  turn: number
): Pick<SessionRecord, 'rounds' | 'forkedFrom'> {
  const rounds = parent.rounds.filter((r) => r.turn <= turn)
  const last = rounds.at(-1)
  return {
    rounds,
    forkedFrom: last ? { title: parent.topic, round: last.n } : null
  }
}

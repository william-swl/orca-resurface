import { assert, test } from 'orca/testing'
import { appendRound, branchFrom, foldCandidate, toggleReaction } from './timeline'
import type { Round } from './types'

function round(n: number, turn = n - 1): Round {
  return { n, title: `t${n}`, ask: '', result: '', reactions: [], turn, at: n }
}

const make = (count: number) => Array.from({ length: count }, (_, i) => round(i + 1))

test('appendRound numbers rounds one after another and records which turn each is', () => {
  const first = appendRound([], { title: 'x', ask: 'a', result: 'r' }, 0, 99)
  assert.deepEqual(first, [{ n: 1, title: 'x', ask: 'a', result: 'r', reactions: [], turn: 0, at: 99 }])
  const next = appendRound(make(4), { title: 'y', ask: '', result: '' }, 7, 100)
  assert.equal(next[4].n, 5)
  assert.equal(next[4].turn, 7)
})

test('a reaction toggles on and off, and badges keep a fixed order', () => {
  let rounds = make(2)
  rounds = toggleReaction(rounds, 2, 'star')
  rounds = toggleReaction(rounds, 2, 'question')
  assert.deepEqual(rounds[1].reactions, ['question', 'star'])
  assert.deepEqual(rounds[0].reactions, [])
  rounds = toggleReaction(rounds, 2, 'star')
  assert.deepEqual(rounds[1].reactions, ['question'])
})

test('an unknown reaction or round changes nothing', () => {
  const rounds = make(2)
  assert.deepEqual(toggleReaction(rounds, 2, 'thumbs' as never), rounds)
  assert.deepEqual(toggleReaction(rounds, 9, 'star'), rounds)
})

test('a branch copies the rounds up to and including the turn it branched from', () => {
  const parent = { topic: 'Fix notes', rounds: toggleReaction(make(6), 3, 'done'), folded: null }
  const copy = branchFrom(parent, 3)
  assert.deepEqual(copy.rounds.map((r) => r.n), [1, 2, 3, 4])
  assert.deepEqual(copy.rounds[2].reactions, ['done'])
  assert.deepEqual(copy.forkedFrom, { title: 'Fix notes', round: 4 })
  assert.equal(copy.folded, null)
})

test('a branch keeps the parent fold only when it covers copied rounds alone', () => {
  // A long parent met late: its rounds start at turn 8.
  const late = Array.from({ length: 14 }, (_, i) => round(i + 1, i + 8))
  const parent = { topic: 'T', rounds: late, folded: { upTo: 6, summary: 'early' } }
  assert.deepEqual(branchFrom(parent, 20).folded, { upTo: 6, summary: 'early' })
  assert.equal(branchFrom(parent, 10).folded, null)
  // Branched before any recorded round: nothing to copy, and no "round 0".
  const none = branchFrom(parent, 3)
  assert.deepEqual(none.rounds, [])
  assert.equal(none.forkedFrom, null)
})

test('folding starts past the threshold and only moves forward', () => {
  assert.equal(foldCandidate(make(12), null), null)
  assert.equal(foldCandidate(make(13), null), 5)
  assert.equal(foldCandidate(make(13), { upTo: 5, summary: '' }), null)
  assert.equal(foldCandidate(make(14), { upTo: 5, summary: '' }), 6)
})

// Where the hover summary goes, for rows at the top, middle and end.
import { assert, test } from 'orca/testing'
import { placeOverlay } from './overlay'

// A 400px tall timeline; a 120px card, 4px from its row.
const sizes = { viewHeight: 400, height: 120, gap: 4 }

test('above the row when the card fits there', () => {
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 368, anchorBottom: 400 }), { side: 'up', top: 244 })
  // 124 - 4 - 120 reaches exactly 0: still above.
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 124, anchorBottom: 156 }), { side: 'up', top: 0 })
})

test('below the row when there is no room above', () => {
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 123, anchorBottom: 155 }), { side: 'down', top: 159 })
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 0, anchorBottom: 32 }), { side: 'down', top: 36 })
})

test('when neither side fits, the roomier side wins and the card stays inside the timeline', () => {
  const short = { viewHeight: 200, height: 230, gap: 4 }
  // 120px above, 48px below: up, held at the top.
  assert.deepEqual(placeOverlay({ ...short, anchorTop: 120, anchorBottom: 152 }), { side: 'up', top: 0 })
  // 20px above, 148px below: down; taller than the timeline, so it starts at its top.
  assert.deepEqual(placeOverlay({ ...short, anchorTop: 20, anchorBottom: 52 }), { side: 'down', top: 0 })
  // A 150px card with 108px below a row at 60: down, held at 50 so it ends with the timeline.
  assert.deepEqual(placeOverlay({ ...short, height: 150, anchorTop: 60, anchorBottom: 92 }), { side: 'down', top: 50 })
})

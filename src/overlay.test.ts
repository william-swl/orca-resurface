// Where the hover summary and the emoji column go, for anchors at the top, middle and end.
import { assert, test } from 'orca/testing'
import { placeOverlay } from './overlay'

// A 400px tall timeline; a 120px box, 4px from its anchor.
const sizes = { viewHeight: 400, height: 120, gap: 4 }

test('an anchor near the top opens downwards, under it', () => {
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 0, anchorBottom: 32 }), { side: 'down', top: 36 })
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 100, anchorBottom: 132 }), { side: 'down', top: 136 })
})

test('an anchor near the end opens upwards, above it', () => {
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 368, anchorBottom: 400 }), { side: 'up', top: 244 })
  // 276 + 4 + 120 = 400 still fits below; one more pixel does not.
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 244, anchorBottom: 276 }), { side: 'down', top: 280 })
  assert.deepEqual(placeOverlay({ ...sizes, anchorTop: 245, anchorBottom: 277 }), { side: 'up', top: 121 })
})

test('when neither side fits, the roomier side wins and the box stays inside the timeline', () => {
  const short = { ...sizes, viewHeight: 200, height: 230 }
  // 120px above, 48px below: up, held at the top.
  assert.deepEqual(placeOverlay({ ...short, anchorTop: 120, anchorBottom: 152 }), { side: 'up', top: 0 })
  // 20px above, 148px below: down; taller than the timeline, so it starts at its top.
  assert.deepEqual(placeOverlay({ ...short, anchorTop: 20, anchorBottom: 52 }), { side: 'down', top: 0 })
  // A 150px box with 100px below a row at 60: down would run past the end, so it is held at 50.
  assert.deepEqual(placeOverlay({ viewHeight: 200, height: 150, gap: 4, anchorTop: 60, anchorBottom: 92 }), { side: 'down', top: 50 })
})

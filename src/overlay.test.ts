// Where the hover summary and the emoji column go, for anchors at the top, middle and end.
import { assert, test } from 'orca/testing'
import { placeOverlay } from './overlay'

// A 400px tall timeline; a 120px box, 4px from its anchor.
const sizes = { viewHeight: 400, height: 120, gap: 4 }
const up = { ...sizes, prefer: 'up' as const }
const down = { ...sizes, prefer: 'down' as const }

test('preferring up (the summary card): above the row when it fits, else below', () => {
  assert.deepEqual(placeOverlay({ ...up, anchorTop: 368, anchorBottom: 400 }), { side: 'up', top: 244 })
  // 124 + 4 + 120 reaches exactly 0 above: still up; one pixel less goes down.
  assert.deepEqual(placeOverlay({ ...up, anchorTop: 124, anchorBottom: 156 }), { side: 'up', top: 0 })
  assert.deepEqual(placeOverlay({ ...up, anchorTop: 123, anchorBottom: 155 }), { side: 'down', top: 159 })
  assert.deepEqual(placeOverlay({ ...up, anchorTop: 0, anchorBottom: 32 }), { side: 'down', top: 36 })
})

test('preferring down (the emoji column): below the button when it fits, else above', () => {
  assert.deepEqual(placeOverlay({ ...down, anchorTop: 100, anchorBottom: 132 }), { side: 'down', top: 136 })
  // 276 + 4 + 120 = 400 still fits below; one more pixel does not.
  assert.deepEqual(placeOverlay({ ...down, anchorTop: 244, anchorBottom: 276 }), { side: 'down', top: 280 })
  assert.deepEqual(placeOverlay({ ...down, anchorTop: 245, anchorBottom: 277 }), { side: 'up', top: 121 })
})

test('when neither side fits, the roomier side wins and the box stays inside the timeline', () => {
  for (const prefer of ['up', 'down'] as const) {
    const short = { viewHeight: 200, height: 230, gap: 4, prefer }
    // 120px above, 48px below: up, held at the top.
    assert.deepEqual(placeOverlay({ ...short, anchorTop: 120, anchorBottom: 152 }), { side: 'up', top: 0 })
    // 20px above, 148px below: down; taller than the timeline, so it starts at its top.
    assert.deepEqual(placeOverlay({ ...short, anchorTop: 20, anchorBottom: 52 }), { side: 'down', top: 0 })
    // A 150px box with 108px below a row at 60: down, held at 50 so it ends with the timeline.
    assert.deepEqual(placeOverlay({ ...short, height: 150, anchorTop: 60, anchorBottom: 92 }), { side: 'down', top: 50 })
  }
})

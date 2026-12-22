// Where the hover summary and the emoji column go, for rows at the top, middle and end.
import { assert, test } from 'orca/testing'
import { placeOverlay } from './overlay'

// A 400px tall timeline; the card is 120px, the emoji column 230px, 4px apart from the row.
const sizes = { viewHeight: 400, cardHeight: 120, emojiHeight: 230, gap: 4 }

test('a row near the top opens downwards: column level with the row, card under it', () => {
  assert.deepEqual(placeOverlay({ ...sizes, rowTop: 0, rowBottom: 32 }), { side: 'down', cardTop: 36, emojiTop: 0 })
  assert.deepEqual(placeOverlay({ ...sizes, rowTop: 100, rowBottom: 132 }), { side: 'down', cardTop: 136, emojiTop: 100 })
})

test('a row near the end opens upwards: column ends level with the row, card above it', () => {
  assert.deepEqual(placeOverlay({ ...sizes, rowTop: 368, rowBottom: 400 }), { side: 'up', cardTop: 244, emojiTop: 170 })
})

test('a middle row opens downwards when that fits, otherwise upwards', () => {
  assert.deepEqual(placeOverlay({ ...sizes, rowTop: 150, rowBottom: 182 }), { side: 'down', cardTop: 186, emojiTop: 150 })
  // The column would run 40px past the end below: up, where it fits.
  assert.deepEqual(placeOverlay({ ...sizes, rowTop: 210, rowBottom: 242 }), { side: 'up', cardTop: 86, emojiTop: 12 })
})

test('when neither side fits, the roomier side wins and both stay inside the timeline', () => {
  const short = { ...sizes, viewHeight: 200 }
  // 120px above, 48px below: up, both held at the top.
  assert.deepEqual(placeOverlay({ ...short, rowTop: 120, rowBottom: 152 }), { side: 'up', cardTop: 0, emojiTop: 0 })
  // 20px above, 148px below: down; the column, taller than the timeline, starts at its top.
  assert.deepEqual(placeOverlay({ ...short, rowTop: 20, rowBottom: 52 }), { side: 'down', cardTop: 56, emojiTop: 0 })
})

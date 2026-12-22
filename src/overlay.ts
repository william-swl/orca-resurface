// Placement of the hover overlay (summary card and emoji column) inside the timeline's view.
// All numbers are pixels from the top of the visible timeline.

export type OverlayMetrics = {
  rowTop: number
  rowBottom: number
  viewHeight: number
  cardHeight: number
  emojiHeight: number
  /** Space between the row and the card. */
  gap: number
}

export type OverlayPlacement = { side: 'down' | 'up'; cardTop: number; emojiTop: number }

/**
 * Downwards by default: the emoji column starts level with the row, the card just under it.
 * Upwards when that runs past the end: the column ends level with the row, the card just above it.
 * When neither fits, the side with more room wins and both are held inside the view.
 */
export function placeOverlay(m: OverlayMetrics): OverlayPlacement {
  const down = { side: 'down' as const, cardTop: m.rowBottom + m.gap, emojiTop: m.rowTop }
  const up = { side: 'up' as const, cardTop: m.rowTop - m.gap - m.cardHeight, emojiTop: m.rowBottom - m.emojiHeight }
  if (Math.max(down.emojiTop + m.emojiHeight, down.cardTop + m.cardHeight) <= m.viewHeight) return down
  if (Math.min(up.emojiTop, up.cardTop) >= 0) return up
  const pick = m.viewHeight - m.rowBottom >= m.rowTop ? down : up
  const clamp = (top: number, height: number) => Math.min(Math.max(top, 0), Math.max(0, m.viewHeight - height))
  return { side: pick.side, cardTop: clamp(pick.cardTop, m.cardHeight), emojiTop: clamp(pick.emojiTop, m.emojiHeight) }
}

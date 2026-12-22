// Where the hover summary goes inside the visible timeline: above its row first, so it covers
// rounds already read, and below it when there is no room above.

export type OverlayMetrics = {
  /** The row's top and bottom, relative to the visible timeline. */
  anchorTop: number
  anchorBottom: number
  /** Height of the visible timeline. */
  viewHeight: number
  /** Height of the summary card. */
  height: number
  /** Space between the row and the card. */
  gap: number
}

export type OverlayPlacement = { side: 'down' | 'up'; top: number }

/**
 * Above the row when the card fits there, otherwise below it. When neither side fits,
 * the roomier side wins and the card is held inside the timeline.
 */
export function placeOverlay(m: OverlayMetrics): OverlayPlacement {
  const up = m.anchorTop - m.gap - m.height
  const down = m.anchorBottom + m.gap
  if (up >= 0) return { side: 'up', top: up }
  if (down + m.height <= m.viewHeight) return { side: 'down', top: down }
  const side = m.viewHeight - m.anchorBottom >= m.anchorTop ? 'down' : 'up'
  const top = side === 'down' ? down : up
  return { side, top: Math.min(Math.max(top, 0), Math.max(0, m.viewHeight - m.height)) }
}

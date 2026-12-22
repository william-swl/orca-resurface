// Where a box that opens beside an anchor goes inside the visible timeline: the hover summary
// beside its row, and the emoji column beside its button.

export type OverlayMetrics = {
  /** The anchor's top and bottom, relative to the visible timeline. */
  anchorTop: number
  anchorBottom: number
  /** Height of the visible timeline. */
  viewHeight: number
  /** Height of the box to place. */
  height: number
  /** Space between the anchor and the box. */
  gap: number
}

export type OverlayPlacement = { side: 'down' | 'up'; top: number }

/**
 * Below the anchor when the box fits there, otherwise above it. When neither side fits,
 * the roomier side wins and the box is held inside the timeline.
 */
export function placeOverlay(m: OverlayMetrics): OverlayPlacement {
  const down = m.anchorBottom + m.gap
  const up = m.anchorTop - m.gap - m.height
  if (down + m.height <= m.viewHeight) return { side: 'down', top: down }
  if (up >= 0) return { side: 'up', top: up }
  const side = m.viewHeight - m.anchorBottom >= m.anchorTop ? 'down' : 'up'
  const top = side === 'down' ? down : up
  return { side, top: Math.min(Math.max(top, 0), Math.max(0, m.viewHeight - m.height)) }
}

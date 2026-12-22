// Where a box that opens beside an anchor goes inside the visible timeline: the hover summary
// beside its row (above it first), and the emoji column beside its button (below it first).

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
  /** The side to try first. */
  prefer: 'up' | 'down'
}

export type OverlayPlacement = { side: 'down' | 'up'; top: number }

/**
 * On the preferred side of the anchor when the box fits there, otherwise on the other side.
 * When neither side fits, the roomier side wins and the box is held inside the timeline.
 */
export function placeOverlay(m: OverlayMetrics): OverlayPlacement {
  const top = { down: m.anchorBottom + m.gap, up: m.anchorTop - m.gap - m.height }
  const fits = { down: top.down + m.height <= m.viewHeight, up: top.up >= 0 }
  const other = m.prefer === 'up' ? 'down' : 'up'
  if (fits[m.prefer]) return { side: m.prefer, top: top[m.prefer] }
  if (fits[other]) return { side: other, top: top[other] }
  const side = m.viewHeight - m.anchorBottom >= m.anchorTop ? 'down' : 'up'
  return { side, top: Math.min(Math.max(top[side], 0), Math.max(0, m.viewHeight - m.height)) }
}

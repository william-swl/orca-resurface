// Shared panel <-> worker contract for Resurface.
import type { ResurfaceStatePayload, SessionRecord } from './types'

export {}

declare module 'orca' {
  interface PluginRequests {
    'resurface.getState': {
      input?: undefined
      output: ResurfaceStatePayload
    }
    'resurface.addNote': {
      input: { key: string; text: string }
      output: { record: SessionRecord }
    }
    'resurface.toggleNote': {
      input: { key: string; noteId: string }
      output: { record: SessionRecord }
    }
    'resurface.deleteNote': {
      input: { key: string; noteId: string }
      output: { record: SessionRecord }
    }
    /** An empty `note` clears it. */
    'resurface.setRoundNote': {
      input: { key: string; n: number; note: string }
      output: { record: SessionRecord }
    }
    'resurface.setParent': {
      input: { key: string; n: number; parent: number }
      output: { record: SessionRecord }
    }
    /** Records the finished turn that is still pending (or the first round of a session). */
    'resurface.record': {
      input: { key: string }
      output: { record: SessionRecord }
    }
  }

  interface PluginPanelEvents {
    'resurface.updated': ResurfaceStatePayload
  }
}

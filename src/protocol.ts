// Shared panel <-> worker contract for Resurface.
import type { Reaction, ResurfaceStatePayload, SessionRecord } from './types'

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
    /** Puts the emoji on the round, or takes it off when it is there. */
    'resurface.toggleReaction': {
      input: { key: string; n: number; reaction: Reaction }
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

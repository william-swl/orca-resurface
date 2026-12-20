// Shared panel <-> worker contract for Resurface.
import type {
  ResurfaceStatePayload,
  SessionRecord,
  SessionStatus
} from './types'

export {}

declare module 'orca' {
  interface PluginRequests {
    'resurface.getState': {
      input?: { selectedKey?: string }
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
    'resurface.setStatus': {
      input: { key: string; status: SessionStatus }
      output: { record: SessionRecord }
    }
    'resurface.refresh': {
      input: { key: string; forceAi?: boolean }
      output: { record: SessionRecord }
    }
    'resurface.fillPrompt': {
      input: { key: string; prompt: string }
      output: { sent: boolean; message: string }
    }
    'resurface.openArtifact': {
      input: { key: string; path: string }
      output: { opened: boolean }
    }
  }

  interface PluginPanelEvents {
    'resurface.updated': ResurfaceStatePayload
  }
}

import { defineCheck } from 'orca/testing'
import { sampleRecord } from './sample'

const ctx = {
  'workspace.readContext': {
    workspaceId: 'ws-1',
    branch: 'fix/notes',
    displayName: 'orca-resurface',
    terminals: [{ id: 'term-1', title: 'claude' }]
  },
  'agents.list': {
    agents: [
      {
        terminalId: 'term-1',
        title: 'claude',
        agent: 'claude',
        state: 'waiting',
        stateStartedAt: 1000,
        sessionId: 'demo-1'
      }
    ]
  }
}

const withRecord = (record: unknown) => ({
  storage: { 'session:s:demo-1': record as never },
  results: ctx
})

export default defineCheck({
  empty: {},
  forkedSession: withRecord(sampleRecord()),
  working: withRecord(sampleRecord({ working: true })),
  longSession: withRecord(sampleRecord({ folded: { upTo: 2, summary: 'reproduced and located the bug' } })),
  failed: withRecord(sampleRecord({ lastError: 'claude: API Error: Request blocked (HTTP 403) · check your VPN or network' }))
})

// All user-visible panel text lives here. English is the default; keys must match in both languages
// (enforced by i18n.test.ts).
import type { Language } from './types'

const en = {
  loading: 'Loading session',
  markLabel: 'Mark this session',
  markPlaceholder: 'Mark…',
  menuSnooze: 'Mark: check later',
  menuClosable: 'Mark: OK to close',
  menuClear: 'Clear mark',
  'status.working': 'Working',
  'status.ready': 'Awaiting you',
  'status.snoozed': 'Check later',
  'status.closable': 'OK to close',
  topicLabel: 'Topic',
  sessionMeta_one: '{rounds} round · {threads} thread',
  sessionMeta_other: '{rounds} rounds · {threads} threads',
  notesTitle: 'Pinned note',
  notesBadge: 'Yours · never overwritten by AI',
  notePlaceholder: 'Why keep this session? Enter to save',
  addNote: 'Add',
  deleteNote: 'Delete note',
  timelineTitle: 'Session timeline',
  round: 'Round {n}',
  roundWorking: 'Round {n} · in progress…',
  workingTitle: 'Working on your request',
  fork: 'from round {parent}',
  now: 'now',
  noteTag: 'Note',
  askLabel: 'You asked',
  resultLabel: 'Result',
  nodeNoteLabel: 'My note',
  nodeNotePlaceholder: 'Note for this round. Enter to save',
  addNodeNote: 'Add note',
  reparent: 'Re-parent…',
  reparentTitle: 'Which round does this continue from?',
  reparentHint: 'Fix it here when the AI got it wrong',
  foldedSummary: 'Earlier {count} rounds · {summary}',
  envGit_clean: '{branch} · clean',
  envGit_one: '{branch} · {count} uncommitted file',
  envGit_other: '{branch} · {count} uncommitted files',
  envFolder_one: '{count} file changed recently',
  envFolder_other: '{count} files changed recently',
  emptyTitle: 'Nothing recorded yet',
  emptyBody: 'Resurface records each round here after the first turn ends.',
  recordNow: 'Record now',
  errorTitle: 'Last recording failed',
  errorUnavailable: 'No summarizer is available, so the last round is not recorded yet.',
  retry: 'Retry',
  noSession: 'No active session',
  noSessionBody: 'Start an agent session and Resurface records its history round by round.',
  recheck: 'Check again'
} as const

export type MessageKey = keyof typeof en

const zh: Record<MessageKey, string> = {
  loading: '正在加载会话',
  markLabel: '标记这个会话',
  markPlaceholder: '标记…',
  menuSnooze: '标记：稍后再看',
  menuClosable: '标记：可以关了',
  menuClear: '清除标记',
  'status.working': '执行中',
  'status.ready': '等你确认',
  'status.snoozed': '稍后再看',
  'status.closable': '可以关了',
  topicLabel: '会话主题',
  sessionMeta_one: '共 {rounds} 轮 · {threads} 条线',
  sessionMeta_other: '共 {rounds} 轮 · {threads} 条线',
  notesTitle: '置顶备注',
  notesBadge: '手写 · AI 不会覆盖',
  notePlaceholder: '为什么保留这个会话？回车保存',
  addNote: '添加',
  deleteNote: '删除备注',
  timelineTitle: '会话历程',
  round: '第 {n} 轮',
  roundWorking: '第 {n} 轮 · 进行中…',
  workingTitle: '正在处理你的提问',
  fork: '接在第 {parent} 轮后',
  now: '现在',
  noteTag: '备注',
  askLabel: '你问',
  resultLabel: '结论',
  nodeNoteLabel: '我的备注',
  nodeNotePlaceholder: '给这一轮加备注，回车保存',
  addNodeNote: '添加备注',
  reparent: '改挂到…',
  reparentTitle: '这一轮接在哪一轮之后？',
  reparentHint: 'AI 判断有误时在这里更正',
  foldedSummary: '前面 {count} 轮 · {summary}',
  envGit_clean: '{branch} · 工作区干净',
  envGit_one: '{branch} · {count} 个文件未提交',
  envGit_other: '{branch} · {count} 个文件未提交',
  envFolder_one: '最近改动 {count} 个文件',
  envFolder_other: '最近改动 {count} 个文件',
  emptyTitle: '还没有记录',
  emptyBody: '第一轮对话结束后，Resurface 会在这里记下这一轮。',
  recordNow: '立即记录',
  errorTitle: '上次记录失败',
  errorUnavailable: '没有可用的摘要工具，上一轮暂未记录。',
  retry: '重试',
  noSession: '没有活跃会话',
  noSessionBody: '启动一个 Agent 会话，Resurface 会按轮记录历程。',
  recheck: '重新检测'
}

export const MESSAGES: Record<Language, Record<MessageKey, string>> = { en, zh }

export type Params = Record<string, string | number>

/** `count` selects the `_one` / `_other` variant when both exist. */
export function t(lang: Language, key: string, params: Params = {}): string {
  const table = MESSAGES[lang] as Record<string, string>
  const variant = typeof params.count === 'number' ? (params.count === 1 ? `${key}_one` : `${key}_other`) : null
  const template = (variant && table[variant]) || table[key] || key
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    name in params ? String(params[name]) : `{${name}}`
  )
}

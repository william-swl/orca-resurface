// All user-visible panel text lives here. English is the default; keys must match in both languages
// (enforced by i18n.test.ts).
import type { Language } from './types'

const en = {
  loading: 'Loading session',
  topicLabel: 'Topic',
  sessionMeta_one: '{rounds} round',
  sessionMeta_other: '{rounds} rounds',
  branchedFrom: 'Branched from “{title}” at round {n}',
  notesTitle: 'Pinned note',
  notesBadge: 'Yours · never overwritten by AI',
  addNote: 'Add',
  deleteNote: 'Delete note',
  timelineTitle: 'Session timeline',
  workingTitle: 'In progress…',
  justNow: 'just now',
  minutesAgo: '{n} min ago',
  hoursAgo: '{n} hr ago',
  daysAgo_one: '{n} day ago',
  daysAgo_other: '{n} days ago',
  reaction_question: 'Question',
  reaction_important: 'Important',
  reaction_done: 'Done',
  reaction_rejected: 'Rejected',
  reaction_love: 'Love',
  reaction_celebrate: 'Celebrate',
  reaction_star: 'Star',
  reactionOn: '{name}, on',
  askLabel: 'You asked',
  resultLabel: 'Result',
  emptyTitle: 'Nothing recorded yet',
  emptyBody: 'Resurface records each round here after the first turn ends.',
  recordNow: 'Record now',
  errorTitle: 'Last recording failed',
  errorHint: 'The last round is not recorded yet.',
  recording: 'Recording…',
  retry: 'Retry',
  noSession: 'No active session',
  noSessionBody: 'Start an agent session and Resurface records its history round by round.',
  recheck: 'Check again'
} as const

export type MessageKey = keyof typeof en

const zh: Record<MessageKey, string> = {
  loading: '正在加载会话',
  topicLabel: '会话主题',
  sessionMeta_one: '共 {rounds} 轮',
  sessionMeta_other: '共 {rounds} 轮',
  branchedFrom: '从「{title}」第 {n} 轮分出',
  notesTitle: '置顶备注',
  notesBadge: '手写 · AI 不会覆盖',
  addNote: '添加',
  deleteNote: '删除备注',
  timelineTitle: '会话历程',
  workingTitle: '进行中…',
  justNow: '刚刚',
  minutesAgo: '{n} 分钟前',
  hoursAgo: '{n} 小时前',
  daysAgo_one: '{n} 天前',
  daysAgo_other: '{n} 天前',
  reaction_question: '问题',
  reaction_important: '重要',
  reaction_done: '完成',
  reaction_rejected: '否决',
  reaction_love: '喜欢',
  reaction_celebrate: '庆祝',
  reaction_star: '收藏',
  reactionOn: '{name}，已选',
  askLabel: '你问',
  resultLabel: '结论',
  emptyTitle: '还没有记录',
  emptyBody: '第一轮对话结束后，Resurface 会在这里记下这一轮。',
  recordNow: '立即记录',
  errorTitle: '上次记录失败',
  errorHint: '上一轮暂未记录。',
  recording: '记录中…',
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

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How long ago `at` was, rounded down: just now under a minute, then minutes, hours, days. */
export function ago(lang: Language, at: number, now: number): string {
  const elapsed = Math.max(0, now - at)
  if (elapsed < MINUTE) return t(lang, 'justNow')
  if (elapsed < HOUR) return t(lang, 'minutesAgo', { n: Math.floor(elapsed / MINUTE) })
  if (elapsed < DAY) return t(lang, 'hoursAgo', { n: Math.floor(elapsed / HOUR) })
  const days = Math.floor(elapsed / DAY)
  return t(lang, 'daysAgo', { count: days, n: days })
}

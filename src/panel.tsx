// Resurface sidebar panel: 2-second context recovery for Orca sessions.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Checkbox,
  Collapsible,
  EmptyState,
  Heading,
  IconButton,
  Input,
  List,
  ListItem,
  plugin,
  read,
  RelativeTime,
  Row,
  Select,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext,
  type Tone
} from 'orca'
import type { ResurfaceStatePayload, SessionRecord, SessionStatus } from './types'
import './protocol'

const stateAtom = atom<ResurfaceStatePayload | null>(null)
const noteDraftAtom = atom<string>('')
const feedbackAtom = atom<string | null>(null)
const loadingAtom = atom<boolean>(true)

const STATUS_META: Record<SessionStatus, { label: string; tone: Tone; next: SessionStatus }> = {
  ready: { label: '等你确认', tone: 'success', next: 'paused' },
  paused: { label: '已挂起待看', tone: 'warning', next: 'done' },
  working: { label: '执行中', tone: 'accent', next: 'paused' },
  done: { label: '已交付可关', tone: 'neutral', next: 'ready' }
}

function flashFeedback(msg: string): void {
  set(feedbackAtom, msg)
}

async function loadState(selectedKey?: string): Promise<void> {
  try {
    const next = await plugin.request('resurface.getState', selectedKey ? { selectedKey } : undefined)
    set(stateAtom, next)
  } finally {
    set(loadingAtom, false)
  }
}

async function handleAddNote(record: SessionRecord): Promise<void> {
  const text = read(noteDraftAtom).trim()
  if (!text) return
  set(noteDraftAtom, '')
  const res = await plugin.request('resurface.addNote', { key: record.key, text })
  const current = read(stateAtom)
  if (current) {
    set(stateAtom, { ...current, record: res.record })
  }
  flashFeedback('备注已保存（AI 不会覆盖）')
}

async function handleToggleNote(record: SessionRecord, noteId: string): Promise<void> {
  const res = await plugin.request('resurface.toggleNote', { key: record.key, noteId })
  const current = read(stateAtom)
  if (current) {
    set(stateAtom, { ...current, record: res.record })
  }
}

async function handleDeleteNote(record: SessionRecord, noteId: string): Promise<void> {
  const res = await plugin.request('resurface.deleteNote', { key: record.key, noteId })
  const current = read(stateAtom)
  if (current) {
    set(stateAtom, { ...current, record: res.record })
  }
}

async function handleCycleStatus(record: SessionRecord): Promise<void> {
  const nextStatus = STATUS_META[record.status].next
  const res = await plugin.request('resurface.setStatus', {
    key: record.key,
    status: nextStatus
  })
  const current = read(stateAtom)
  if (current) {
    set(stateAtom, { ...current, record: res.record })
  }
}

async function handleRefresh(record: SessionRecord): Promise<void> {
  flashFeedback('正在刷新会话态势…')
  const res = await plugin.request('resurface.refresh', { key: record.key, forceAi: true })
  const current = read(stateAtom)
  if (current) {
    set(stateAtom, { ...current, record: res.record })
  }
  flashFeedback('速览已更新')
}

async function handleFillPrompt(record: SessionRecord, prompt: string): Promise<void> {
  const res = await plugin.request('resurface.fillPrompt', { key: record.key, prompt })
  flashFeedback(res.message)
}

async function handleOpenArtifact(record: SessionRecord, path: string): Promise<void> {
  const res = await plugin.request('resurface.openArtifact', { key: record.key, path })
  flashFeedback(res.opened ? `已打开 ${path}` : `无法打开 ${path}`)
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('resurface.updated', (payload) => {
      set(stateAtom, payload)
      set(loadingAtom, false)
    })
  )
  void loadState()
}

function formatDuration(sec?: number): string {
  if (!sec || sec < 5) return ''
  if (sec < 60) return ` · 耗时 ${sec}s`
  const mins = Math.floor(sec / 60)
  const rem = sec % 60
  return ` · 耗时 ${mins}m${rem > 0 ? `${rem}s` : ''}`
}

export default function Panel() {
  const loading = read(loadingAtom)
  const payload = read(stateAtom)
  const draft = read(noteDraftAtom)
  const feedback = read(feedbackAtom)

  if (loading) {
    return (
      <Stack gap="sm" align="center">
        <Spinner label="正在加载会话速览" />
      </Stack>
    )
  }

  const record = payload?.record ?? null
  if (!record) {
    return (
      <EmptyState
        icon="layers"
        title="尚无活跃会话"
        description="切到任意工作区或启动一个 Agent 会话，Resurface 会自动在此生成 2 秒速览卡片。"
      >
        <Button size="sm" variant="outline" icon="refresh" onPress={() => void loadState()}>
          重新检测
        </Button>
      </EmptyState>
    )
  }

  const statusMeta = STATUS_META[record.status]
  const sessions = payload?.workspaceSessions ?? []
  const artifacts =
    record.aiBrief && record.aiBrief.artifacts.length > 0
      ? record.aiBrief.artifacts
      : record.recentFiles

  return (
    <Stack gap="md">
      {/* 1. Header: Environment + Status + Refresh */}
      <Stack gap="xs">
        <Row justify="between" align="center" gap="xs">
          <Row gap="xs" align="center" wrap>
            <Badge tone="neutral">{record.envKind === 'git' ? 'Git 仓' : '日常目录'}</Badge>
            <Button
              size="xs"
              variant="outline"
              tone={statusMeta.tone}
              tooltip="点击切换会话状态（等你确认 / 已挂起待看 / 已交付可关）"
              onPress={() => void handleCycleStatus(record)}
            >
              {statusMeta.label}
            </Button>
          </Row>
          <IconButton
            icon="refresh"
            label="刷新速览"
            size="xs"
            variant="ghost"
            disabled={record.summarizing}
            onPress={() => void handleRefresh(record)}
          />
        </Row>

        {sessions.length > 1 ? (
          <Select
            label="切换本工作区会话"
            labelHidden
            value={record.key}
            options={sessions.map((s) => ({
              value: s.key,
              label: `${s.noteCount > 0 ? '📌 ' : ''}${s.label}`
            }))}
            onChange={(nextKey) => void loadState(nextKey)}
          />
        ) : null}
      </Stack>

      {/* 2. Human Notes Zone (Strictly separate & never overwritten by AI) */}
      <Box border="warning" background="warning" padding="sm" radius="md" gap="xs">
        <Row justify="between" align="center">
          <Text size="xs" weight="semibold" tone="warning">
            我的备注
          </Text>
          <Badge tone="warning">人工 · AI 不覆盖</Badge>
        </Row>

        {record.humanNotes.length > 0 ? (
          <Stack gap="xs">
            {record.humanNotes.map((note) => (
              <Row key={note.id} justify="between" align="center" gap="xs">
                <Checkbox
                  label={note.text}
                  checked={note.done}
                  onChange={() => void handleToggleNote(record, note.id)}
                />
                <IconButton
                  icon="close"
                  label="删除备注"
                  size="xs"
                  variant="ghost"
                  onPress={() => void handleDeleteNote(record, note.id)}
                />
              </Row>
            ))}
          </Stack>
        ) : null}

        <Row gap="xs" align="center">
          <Input
            label="添加备注"
            labelHidden
            value={draft}
            placeholder="记一句：为什么保留这个会话？回车保存"
            onChange={(val) => set(noteDraftAtom, val)}
            onSubmit={() => void handleAddNote(record)}
          />
          <Button size="xs" variant="outline" onPress={() => void handleAddNote(record)}>
            记一笔
          </Button>
        </Row>
      </Box>

      {/* 3. AI Rolling Brief */}
      <Box border background="muted" padding="sm" radius="md" gap="xs">
        <Row justify="between" align="center">
          <Text size="xs" weight="semibold">
            AI 态势速览
          </Text>
          {record.summarizing ? (
            <Row gap="xs" align="center">
              <Spinner label="总结中" labelHidden />
              <Text size="xs" muted>
                更新中…
              </Text>
            </Row>
          ) : record.aiBrief ? (
            <Text size="xs" muted>
              <RelativeTime at={record.aiBrief.updatedAt} format="short" muted />
              {` · 第 ${record.aiBrief.roundCount} 轮${formatDuration(record.aiBrief.lastDurationSec)}`}
            </Text>
          ) : (
            <Badge tone="neutral">待生成</Badge>
          )}
        </Row>

        {record.aiBrief ? (
          <Stack gap="xs">
            <Heading level={3}>{record.aiBrief.goal}</Heading>
            <Text size="xs" muted>
              {record.aiBrief.lastProgress}
            </Text>
          </Stack>
        ) : (
          <Stack gap="xs">
            <Text size="xs" muted>
              本轮对话结束后会自动生成速览，也可以点击右上角刷新按钮立即生成。
            </Text>
          </Stack>
        )}
      </Box>

      {/* 4. Context-Aware Block: Git Repo vs Daily Folder */}
      {record.envKind === 'git' ? (
        <Box border background="card" padding="sm" radius="md" gap="xs">
          <Row justify="between" align="center">
            <Text size="xs" weight="semibold">
              版本与提交态势
            </Text>
            <Badge tone="neutral">Git 自动采集</Badge>
          </Row>
          {record.gitSnapshot ? (
            <Stack gap="xs">
              <Row gap="xs" wrap>
                <Badge tone="accent">{record.gitSnapshot.branch}</Badge>
                <Badge tone={record.gitSnapshot.dirtyCount > 0 ? 'warning' : 'success'}>
                  {record.gitSnapshot.dirtyCount > 0
                    ? `${record.gitSnapshot.dirtyCount} 个文件未提交`
                    : '工作区干净'}
                </Badge>
                {record.gitSnapshot.hasUpstream && record.gitSnapshot.ahead > 0 ? (
                  <Badge tone="warning">{`领先远端 ${record.gitSnapshot.ahead} commits`}</Badge>
                ) : null}
                {record.gitSnapshot.hasUpstream && record.gitSnapshot.behind > 0 ? (
                  <Badge tone="danger">{`落后远端 ${record.gitSnapshot.behind} commits`}</Badge>
                ) : null}
              </Row>
              <Text size="xs" muted truncate>
                {record.aiBrief?.gitNote || `最近提交：${record.gitSnapshot.lastCommit}`}
              </Text>
            </Stack>
          ) : (
            <Text size="xs" muted>
              尚未采集到 Git 信息，点击刷新重试。
            </Text>
          )}
        </Box>
      ) : (
        <Box border background="card" padding="sm" radius="md" gap="xs">
          <Row justify="between" align="center">
            <Text size="xs" weight="semibold">
              材料与产出物
            </Text>
            <Badge tone="neutral">点击打开</Badge>
          </Row>
          {artifacts.length > 0 ? (
            <List label="材料与产出物列表">
              {artifacts.map((item) => (
                <ListItem
                  key={item.path}
                  icon={item.role === 'input' ? 'file-text' : 'file'}
                  title={item.name}
                  description={`${item.role === 'input' ? '输入' : '产出'} · ${item.kind}`}
                  onPress={() => void handleOpenArtifact(record, item.path)}
                />
              ))}
            </List>
          ) : (
            <Text size="xs" muted>
              暂未检测到近期输入材料或产出文件。
            </Text>
          )}
        </Box>
      )}

      {/* 5. Suggested Next Steps (1-3 actionable items with 1-click fill) */}
      {record.aiBrief && record.aiBrief.nextSteps.length > 0 ? (
        <Stack gap="xs">
          <Row justify="between" align="center">
            <Text size="xs" weight="semibold">
              下一步建议
            </Text>
            <Text size="xs" muted>
              填入当前会话输入框
            </Text>
          </Row>
          <Stack gap="xs">
            {record.aiBrief.nextSteps.map((step, idx) => (
              <Box key={`${idx}-${step.label}`} border background="card" padding="xs" radius="sm">
                <Row justify="between" align="center" gap="xs">
                  <Text size="xs">{step.label}</Text>
                  <Button
                    size="xs"
                    variant="solid"
                    onPress={() => void handleFillPrompt(record, step.prompt)}
                  >
                    填入
                  </Button>
                </Row>
              </Box>
            ))}
          </Stack>
        </Stack>
      ) : null}

      {/* 6. Collapsed Milestone History */}
      {record.aiBrief && record.aiBrief.milestones.length > 0 ? (
        <Collapsible
          title={`历史里程碑（最近 ${record.aiBrief.milestones.length} 轮）`}
          defaultOpen={false}
        >
          <Stack gap="xs">
            {record.aiBrief.milestones.map((m) => (
              <Text key={`${m.round}-${m.at}`} size="xs" muted>
                {`第 ${m.round} 轮：${m.summary}`}
              </Text>
            ))}
          </Stack>
        </Collapsible>
      ) : null}

      {record.lastError ? (
        <Callout tone="danger" title="上次总结遇到问题">
          <Text size="xs">{record.lastError}</Text>
        </Callout>
      ) : null}

      {feedback ? (
        <Text size="xs" muted>
          {feedback}
        </Text>
      ) : null}
    </Stack>
  )
}

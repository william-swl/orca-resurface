# Resurface Roadmap

## Goal

在 Orca 右侧栏里，帮用户对一个 Agent 会话“从一开始到现在”的历程建立简明理解，唤醒记忆：这个会话在做什么、一路问过什么、从哪里分出过支线、现在停在哪。

建模对象是**用户的心智**，不是数据流：用户记得的是“问过哪几件事、哪次回头追问了旧问题”，而不是终端输出的最后一屏。

## Scope

- 不做：
  - 下一步建议与“填入输入框”。输入框的预填是模型或 Orca 自己的能力，不是本插件目标。
  - 跨会话列表/总览。
  - 向终端发送任何内容；因此去掉 `terminal:send` 能力。
  - 写入仓库（数据只存插件存储目录）。

## 技术栈

Orca trusted-worker 插件，TypeScript + Orca components UI；本地 CLI 或 OpenAI 兼容 API 做摘要；设计源为 `.specs/prototype/`（Elyx）。

## 心智模型与数据

- **节点（Round）**：每轮一个。字段：编号、时间、一句话标题、用户提问（意图）、1~2 句结论、父节点编号、该节点备注（人工）。
- **分叉**：每轮结束时，把此前各轮的编号和一句话标题连同本轮对话交给 AI，输出“本轮接在第几轮之后”。多数是上一轮（直线）；用户回头追问旧问题时，父节点是更早的一轮，时间线上从那个节点拉出一条支线。
- **手动改挂**：AI 判错时，用户在节点上选「改挂到…」，从候选节点里重新选父节点。人工改挂优先于 AI，之后 AI 不再覆盖。
- **会话主题**：1 句话，AI 维护，随会话方向变化缓慢更新。
- **折叠**：轮数超过阈值时，最早一段由 AI 合并成“前面 N 轮 · 一句话概括”，点开可看全部。
- **人工内容**：会话级置顶备注 + 任意节点备注，AI 永不改写。

## 交互规格（原型 v3，已确认并已实现）

原型：`.specs/prototype/screens/SessionCard.elyx`，9 个屏：就绪、节点展开、改挂到、进行中、长会话（日常目录）、无记录、出错、无会话、状态菜单。画布默认中文，上排浅色、下排深色（`*Dark`）；英文用 `--context lang=en`。

### 信息层级（自上而下）

1. 头部：品牌 + 工作区/分支；右侧状态芯片（点击弹菜单）与刷新。
2. 会话主题（大标题）+ 一行“共 N 轮 · M 条线 · 最近更新”。
3. 置顶备注（琥珀色）。
4. **会话历程时间线**（主体）：每轮一个节点，标题 + “第 N 轮 · 时间”；有备注的节点带「备注」标签；分叉的节点在元信息里写明“接在第 K 轮后”（不只靠线形和位置表达）；当前轮以实心带环圆点和“现在”标出；进行中的一轮为空心圆点。

### 时间线交互

- 点节点：展开“你问 / 结论 / 我的备注”，并提供「改挂到…」「添加备注」。同一时刻只展开一个。
- 「改挂到…」：弹出节点列表（含当前父节点标记），提示“AI 判断有误时在这里更正”。
- 默认显示主线与最近的分叉，更早的内容折叠为一行概括。

### 状态模型

不设状态徽标，也不设手动标记（留下置顶备注本身就是“稍后再看”）。agent 执行中时，时间线末尾的节点换成旋转的进行中圆环（宿主 `Spinner`，与 Orca 自己的进行中动画同类），文字“第 N 轮 · 进行中…”；其余时间没有状态标识。

### 其他状态

- 无记录：卡片提示 + 「立即记录」；备注仍可用。
- 出错：红色提示卡 + 「重试」，时间线保留已有节点。
- 无会话：空状态 + 「重新检测」。

### 视觉

对齐 Orca 本体的中性 token：主色=前景色（主按钮为前景底、背景字，无彩色强调）；边框≈前景 16%、侧栏底≈前景 8%、次要文字≈前景 70%；浅色 `#fff/#0a0a0a`，深色 `#0a0a0a/#fafafa`；成功色 `#15803d/#86efac`。仅保留语义色：成功绿、备注琥珀、错误红；时间线轨道用独立的 `rail` 灰。

语言：原型默认中文；产品运行时默认语言按 AGENTS.md 为英文、可切换并持久化，实现阶段再定。

## 实现结论与偏差

- Orca 没有按轮对话接口；`agent.prompt.before` 钩子不会触发于人手输入的提问（文档明确）。因此“你问 / 结论”由 AI 从终端尾部（最近 200 行）还原，父节点判错由「改挂到…」兜底。
- AI 失败（且模式不是 off）时，这一轮保持待记录，面板红卡显示 CLI/API 的真实报错（前两行、至多 200 字）并提供重试；模式为 off 时只记终端最后一行。
- `resurface.record` 立即返回，进度（`summarizing`）和结果经 `resurface.updated` 推送，避免超过 Orca 的 30 秒请求超时；worker 重启后残留的 `summarizing` 在读取状态时清除。
- 已知环境限制：Orca 是图形应用，worker 拿不到用户 shell 里的代理变量；在需要代理才能访问 Anthropic 的网络里，`claude -p` 会得到 403 或超时。Orca 自身的代理设置没有向插件开放，因此插件提供全局设置 `proxyUrl`，只注入摘要 CLI 子进程的环境。
- 摘要运行选项为全局设置：`cliTool`、`cliModel`（空 = CLI 默认）、`cliEffort`（claude `--effort`、codex `model_reasoning_effort`、gemini 忽略）；`auto` 级联时同一组模型/努力程度传给每个 CLI。摘要调用带 `--no-session-persistence` / `--ephemeral`，不留会话。参数拼装见 `buildCliInvocation`（有单测）。
- 轮次始终完整存储，折叠只是给最早一段加一行显示摘要（超过 12 轮时，保留最近 8 轮展开）。
- 一个“结束的回合”只在“执行中 → 空闲”时产生，避免 waiting 再变 done 记成两轮。
- 并发：同一会话的所有读改写（含事件处理、面板请求、记录流程）经单个串行队列执行，否则记录中途结束的下一轮会被旧快照覆盖而丢失；记录用 `turnsSeen`（已处理到记录文件里的第几条提问），每轮重新读文件，所以记录期间结束的回合不会丢。
- 数据源：读 agent 自己的会话记录文件（Claude `~/.claude/projects/*/<sessionId>.jsonl`、Codex `~/.codex/sessions/**/rollout-*<sessionId>.jsonl`、Orca 里的 Antigravity `<userData>/agy-sessions/*/brain/<sessionId>/.system_generated/logs/transcript_full.jsonl`：`USER_INPUT`/`USER_EXPLICIT` 取 `<USER_REQUEST>` 内文为提问，最后一条有正文的 `PLANNER_RESPONSE` 为回复；`transcript.jsonl` 会截断正文，只作后备），只读当前会话；不再读终端（会话关联的终端常是普通 shell，不含对话）。每条提问一轮，不再有“短回合跳过”；仍在回答中的最后一条提问不记；首次接入的长会话只记最近 12 条；`blocked` 视为回合中途；启动时 Orca 上报的空闲会话不触发记录。其他 agent 暂不支持，面板显示原因。已去掉 `terminal:read` 能力。
- 面板不再显示状态徽标和底部环境行（分支/未提交文件数）；置顶备注输入框占满一行、无占位文字，「添加」按钮在最右。
- 不再请求 `terminal:send`、`workspace:write`；已删会话列表索引，旧版布局的记录视为无记录。
- 时间线轨道：Orca 的 `Code` 会吞掉换行，字符轨道不可用；`timeline.ts` 输出每个车道的格子（圆点、上下左右连线），面板用固定宽度 `Box` 画线（带色边框，`background` 只是淡色底）、文字字符 `●`/`○` 画点。已用 `orca plugin shot` 在浅/深色下对照原型验证。
- 时间显示用绝对时间（当天只显示时分，跨天带日期）：Orca 的 `RelativeTime` 跟随 Orca 界面语言而非插件语言，且闲置后会过时。
- 折叠行的摘要放在 `Collapsible` 的 `description` 里，才能换行。
- 面板跟随 Orca 原生 agent 会话标签页（`src/orca-focus.ts`）：插件 API 没有标签页焦点，`workspace.changed` 只在工作区或终端列表变化时发出，且不允许轮询。worker 只读打开 Orca 自己的状态库（`<userData>/profiles/<activeProfileId>/profile-state.db`：`activeWorktreeId` → `activeGroupIdByWorktree` → `tabGroups[].activeTabId` → `unifiedTabs[]`，`contentType: "agent-session"` 的 `entityId` 是 Orca 会话 id），再经 `<userData>/agent-session-domain.db` 的 `agent_session_records.adopted_native_id` 换成 agent 自己的会话 id（记录文件名），`provider` 为 agent 类型。焦点分三态：agent 会话、无会话（终端/浏览器/文件等标签页，或新会话的 agent 尚未启动，此时还没有 agent 会话 id）、读不到。只在同一工作区（文件夹相同，或 `agents.list` 里有它）时采用；文件夹工作区的 Orca id 是 `folder:<id>`，路径取自 `profile-state.db` 的 `folderWorkspaces` 文档。无会话时面板显示「没有活跃会话」，不再退到最近活动的会话；读不到（库缺失、结构不符）或焦点属于别的工作区（切工作区后 Orca 写盘前的约 1 秒）时沿用原逻辑（列表第一个终端，再退到最近有状态变化的 agent）。新会话的 agent 会话 id 写在 `agent-session-domain.db`，不在被监听的文件里，所以每次组装状态都重读焦点；agent 启动时的 `agent.status.changed` 会触发组装。按 Orca 1.4.316 的表结构实现。
- 监听方式：切换标签页写进 `profile-state.db-wal`。macOS 上目录监听（FSEvents）收不到 WAL 追加，所以直接监听 `-wal` 文件（kqueue），目录监听只负责 `-wal` 被重建时重新挂上；忽略 `-shm`（读库会碰它，会自我触发）。同一轮事件合并（`setTimeout 0`），结果变了才推送 `resurface.updated`。面板不再定时请求。
- 切换延迟实测（2026-12-22）：Orca 在点击约 1155ms 后才把标签页写盘（渲染进程去抖 150ms，主进程再延迟约 1s），插件侧（读库 + 组装 + 推送）约 4ms。剩下的延迟来自 Orca 写盘时机，插件无法消除。Orca 运行时的 `session.tabs.list` / `session.tabs.subscribe` 能拿到内存里的实时标签页，但订阅只开放给配对设备的流式通道，且需要 Orca 的主认证令牌（`orca-runtime.json`），会绕过插件权限体系，不采用。根治要靠 Orca 在插件 API 里提供聚焦标签页。
- 测试需要 Node ≥ 22.13（`node:sqlite`）：`orca plugin test` 用 PATH 里的 `node`（在空目录里探测，项目内的 mise 配置不生效），本机默认 Node 20 时用 `MISE_NODE_VERSION=22 orca plugin test .`（`check` 同理）。Orca 自己的运行时是 Node 24。

## 里程碑

- [x] 原型 v3：分叉时间线、节点展开、改挂、折叠、各状态，深浅色 + 中英文（已确认）
- [x] 实现：数据模型、分叉/折叠/状态规则（`src/timeline.ts`，有单元测试）、按轮摘要、worker、面板、i18n、测试
- [x] 真机渲染验证（`orca plugin shot`，浅/深，forkedSession / working / longSession / failed）
- [ ] CI（GitHub Actions）：测试依赖 Orca 自带的 `orca plugin test`/`check`/`types`，Linux runner 上没有；需要 Orca 提供可安装的类型包或 CLI 后再接入
- [ ] 产品语言与主题：语言走插件设置 `language`（默认 en）；主题由 Orca 组件跟随 Orca，无需额外实现


# Resurface Roadmap

## Goal

在 Orca 右侧栏里，帮用户对一个 Agent 会话“从一开始到现在”的历程建立简明理解，唤醒记忆：这个会话在做什么、一路问过什么、现在停在哪。

建模对象是**用户的心智**，不是数据流：用户记得的是“问过哪几件事、哪一轮要紧”，而不是终端输出的最后一屏。

## Scope

- 不做：
  - 下一步建议与“填入输入框”。输入框的预填是模型或 Orca 自己的能力，不是本插件目标。
  - 跨会话列表/总览。
  - 向终端发送任何内容；因此去掉 `terminal:send` 能力。
  - 写入仓库（数据只存插件存储目录）。

## 技术栈

Orca trusted-worker 插件，TypeScript；面板是 `html` 面板（纯 DOM，无框架，`src/panel.ts` + `src/panel-style.ts`，入口 `src/panel-main.ts`），面板测试用 happy-dom（仅开发依赖）；本地 CLI 或 OpenAI 兼容 API 做摘要；设计源为 `.specs/prototype/`（Elyx）。

## 心智模型与数据

- **轮次（Round）**：每轮一个，排成一条直线（v0.1.0 起不再判断父节点，也没有改挂）。字段：编号、时间、一句话标题、用户提问（意图）、1~2 句结论、表情、它记录的是记录文件里的第几条提问（`turn`，从 0 起）。
- **表情**：7 个，固定顺序 ❓问题 ❗重要 ✅完成 ❌否决 ❤️喜欢 🎉庆祝 ⭐收藏；一轮可多选，再点取消；人工所有，AI 不碰。轮次不再有文字备注。规则见 `toggleReaction`（`src/timeline.ts`，有单测）。
- **分支同步**：在 Orca 里「从此回复创建分支」后，新会话第一次建记录时复制父会话的历程，之后各自记录。规则（`branchFrom`，有单测）：
  - 分支点：`agent-session-domain.db` 里子会话记录的 `forkedFrom = { sessionId: 父会话的 Orca id, itemId: "claude:<父 agent 会话 id>:block%3A<消息 id>%3A0" }`；父会话的 agent 会话 id 由 `adopted_native_id` 得到（`readForkOrigin`）。
  - 分支点是第几轮：在子会话自己的记录文件里找这条回复消息 id 属于第几条提问 k（子会话的记录文件开头就是父会话到分支点为止的副本，`turnOfMessage`）。
  - 复制：父会话里 `turn ≤ k` 的轮次（带表情，编号不变）、置顶备注、主题；子会话 `turnsSeen = k + 1`，之后的提问照常逐轮记录；头部写“从「父主题」第 N 轮分出”（N 为复制的最后一轮）。
  - 例：父会话 3 轮（turn 0、1、2），在第 2 轮的回复处分支 → k = 1，复制第 1、2 轮；子会话里分支后问的新问题记为第 3 轮。
  - 不复制、从头记录的情况：父会话没有 Resurface 记录；分支点格式认不出（目前只见过 Claude 的格式，Codex / Antigravity 未见实例）；子会话记录文件里找不到这条消息。
- **会话主题**：1 句话，AI 维护，随会话方向变化缓慢更新。
- **不合并**：长会话的每一轮都单独一行，按时间往下排；不再让 AI 把最早一段合并成一行（2026-12-22 删除）。
- **人工内容**：会话级置顶备注 + 轮次表情，AI 永不改写。

## 交互规格（原型 v0.1.x，已确认并已实现）

原型：`.specs/prototype/screens/SessionCard.elyx`，10 个屏：就绪、悬停往下、悬停往上、进行中、分支会话、出错、无记录、无会话、长会话（滚动）、点开表情条。画布默认中文，上排浅色、下排深色（`*Dark`）；英文用 `--context lang=en`。

### 信息层级（自上而下）

1. 头部一行：左“工作区 / 分支”（过长截断），右小号灰字“Resurface v版本号”。
2. 会话主题（大标题，只有标题，没有“会话主题”标签和轮数/时间）；分支会话在标题下加一行“从「X」第 N 轮分出”。
3. 置顶备注（琥珀色）。
4. **会话历程时间线**（主体）：左侧竖线贯穿各行，轮次数字写在线上的 20px 小圆里；每轮一行：数字圆 + 单行概括（超长截断）+ 右侧“多久以前”；打过表情的轮次在第二行显示表情徽标。过去轮次是描边圆、灰色数字；当前轮是前景色实心圆、反色数字，概括加粗；进行中是转圈的圆环包着下一轮的数字，文字“进行中…”。

### 时间线交互

- 悬停一行（或键盘聚焦，Esc 关闭）：浮层显示在面板内（iframe 画不到面板外）。摘要卡（完整标题、你问、结论）从左侧铺开盖在列表上，鼠标穿透（`pointer-events: none`）：滚轮照常滚动列表，指针落到卡下哪一行就换成那一行。该行右端出现 28px 表情按钮（盖住并隐藏该行的时间），点开后 7 个表情开关从按钮向左横排，盖住该行摘要（与按钮同高，从行主体左边到按钮左侧 4px），点一下切换，再点按钮、换行或离开该行时收起；按钮和表情条上的滚轮转给列表。按钮和表情条用悬停行的颜色（`--rs-ring` 叠在 `--orca-card` 上，不透明以盖住摘要），无边框无阴影；按下的按钮和已选表情用面板底色。方向（`placeOverlay`，`src/overlay.ts`，有单测）：摘要卡优先往上（盖住已读过的上方几行），上方放不下就往下；两边都放不下时选空间大的一侧，并限制在可见区域内。指针从行移到按钮或表情条时保留（150ms 延迟），列表滚动时关闭。显隐用 `hidden` 属性，样式里有一条全局 `[hidden] { display: none !important }`，防止类上的 `display` 把它顶掉（表情曾因此一直显示、盖住按钮）。没有点击展开。
- 只有会话历程列表滚动，头部、主题、置顶备注、出错卡固定在上方；列表占满剩余高度。
- 定位：面板打开或切换到另一个会话（`record.key` 变化）时，列表滚到底，也就是当前轮次（有进行中的一轮就是那一行）。渲染完立即滚一次，下一帧再滚一次（页面隐藏或布局未定时）。同一会话里的更新不动用户的滚动位置。
- 右上角「Resurface v版本号」是链接，点击用 `orca.shell.openExternal` 打开 GitHub 仓库。
- 没有定位按钮、改挂。

### “多久以前”

插件自己按插件语言格式化（`ago`，`src/i18n.ts`，有单测），向下取整：不到 1 分钟“刚刚”，不到 1 小时“N 分钟前”，不到 1 天“N 小时前”，否则“N 天前”。每次渲染按当时时间计算；页面重新可见（`visibilitychange`）或鼠标移入面板时重绘一次，不用定时器。不用 Orca 的 `RelativeTime`：它跟随 Orca 界面语言而非插件语言。

### 其他状态

- 无记录：卡片提示 + 「立即记录」；置顶备注仍可用。
- 出错：红色提示卡 + 「重试」，时间线保留已有轮次。
- 无会话：空状态 + 「重新检测」。

### 视觉

字号对齐 Orca 侧栏（实测侧栏正文 12px、时间 11px；Orca 没有给插件界面字号的接口，只有编辑器字号）：主题 14px 半粗，轮次标题、备注、正文 12px，悬停摘要、标签、顶栏、时间、版本号 11px，编号 10px；粗体统一 600。对齐 Orca 本体的中性 token：主色=前景色（主按钮为前景底、背景字，无彩色强调）；边框≈前景 16%、侧栏底≈前景 8%、次要文字≈前景 70%；浅色 `#fff/#0a0a0a`，深色 `#0a0a0a/#fafafa`；成功色 `#15803d/#86efac`。仅保留语义色：成功绿、备注琥珀、错误红；时间线轨道用独立的 `rail` 灰。表情用 Twemoji 图片（jdecked/twemoji，图形 CC-BY 4.0，README 署名），各系统一致，不用系统 emoji 字体。

语言：原型默认中文；产品默认英文，插件设置 `language` 切换中文。

## 实现结论与偏差

- Orca 没有按轮对话接口；`agent.prompt.before` 钩子不会触发于人手输入的提问（文档明确）。因此“你问 / 结论”由 AI 从 agent 自己记录文件里的本轮提问和回复整理（见下方数据源）。
- AI 失败（且模式不是 off）时，这一轮保持待记录，面板红卡显示 CLI/API 的真实报错（前两行、至多 200 字）并提供重试；模式为 off 时只记终端最后一行。
- `resurface.record` 立即返回，进度（`summarizing`）和结果经 `resurface.updated` 推送，避免超过 Orca 的 30 秒请求超时；worker 重启后残留的 `summarizing` 在读取状态时清除。
- 已知环境限制：Orca 是图形应用，worker 拿不到用户 shell 里的代理变量；在需要代理才能访问 Anthropic 的网络里，`claude -p` 会得到 403 或超时。Orca 自身的代理设置没有向插件开放，因此插件提供全局设置 `proxyUrl`，只注入摘要 CLI 子进程的环境。
- 摘要运行选项为全局设置：`cliTool`、`cliModel`（空 = CLI 默认）、`cliEffort`（claude `--effort`、codex `model_reasoning_effort`、gemini 忽略）；`auto` 级联时同一组模型/努力程度传给每个 CLI。摘要调用带 `--no-session-persistence` / `--ephemeral`，不留会话。参数拼装见 `buildCliInvocation`（有单测）。
- 一个“结束的回合”只在“执行中 → 空闲”时产生，避免 waiting 再变 done 记成两轮。
- 并发：同一会话的所有读改写（含事件处理、面板请求、记录流程）经单个串行队列执行，否则记录中途结束的下一轮会被旧快照覆盖而丢失；记录用 `turnsSeen`（已处理到记录文件里的第几条提问），每轮重新读文件，所以记录期间结束的回合不会丢。
- 数据源：读 agent 自己的会话记录文件（Claude `~/.claude/projects/*/<sessionId>.jsonl`、Codex `~/.codex/sessions/**/rollout-*<sessionId>.jsonl`、Orca 里的 Antigravity `<userData>/agy-sessions/*/brain/<sessionId>/.system_generated/logs/transcript_full.jsonl`：`USER_INPUT`/`USER_EXPLICIT` 取 `<USER_REQUEST>` 内文为提问，最后一条有正文的 `PLANNER_RESPONSE` 为回复；`transcript.jsonl` 会截断正文，只作后备），只读当前会话；不再读终端（会话关联的终端常是普通 shell，不含对话）。每条提问一轮，不再有“短回合跳过”；仍在回答中的最后一条提问不记；首次接入的长会话只记最近 12 条；`blocked` 视为回合中途；启动时 Orca 上报的空闲会话不触发记录。其他 agent 暂不支持，面板显示原因。已去掉 `terminal:read` 能力。
- 面板不再显示状态徽标和底部环境行（分支/未提交文件数）；置顶备注输入框占满一行、无占位文字，「添加」按钮在最右。
- 不再请求 `terminal:send`、`workspace:write`；已删会话列表索引，旧版布局的记录视为无记录。v0.1.0 起轮次必须带 `reactions`，分叉版的记录（连同其置顶备注）也视为无记录，按记录文件重新记录（首次接入只记最近 12 条），不做迁移。
- 面板从 components 改为 html（2026-12-22，用户决定）：components 面板没有“滚动到某一行”的能力，滚动区打开时总在顶部。两种面板的执行级别要求、权限、审核相同；代价是主题和对比度自己负责，`orca/testing` 的 `mount` 与 `orca plugin check` 只支持 components，所以面板测试改用 happy-dom，check 场景删除，真机用 `orca plugin shot` 对照。
- html 面板实测（Orca 1.4.318）：`.ts` 入口和插件内相对 import 由 Orca 逐个转译加载（不能 import npm 包和 .css，样式写成字符串注入）；页面地址在 `src/` 下，资源写 `../assets/...`；`<html>` 带 `light`/`dark` class，共 22 个 `--orca-*` 变量（background、foreground、card、muted、border、primary、accent、ring、font-sans 等，没有 warning/success 色调）。宿主把 html 面板放在最深的 `--background` 上（深色 #0a0a0a），而 Orca 自己的侧栏面板（如「智能体会话历史」）和工作区是 card 色（浅色 #fff、深色 #171717，实测取色），所以页面底色用 `--orca-card`，悬停摘要卡同样用 `--orca-card`，只靠边框和阴影区分（表情按钮和表情条融入悬停行，见上）；空状态卡、备注输入框用 `--orca-background`（与原型 `card` token 相同）；轨道颜色由 `--orca-muted-foreground` 调淡得到，随 Orca 主题走；备注琥珀、出错红没有对应变量，用原型 token（`panel-style.ts`，深浅各一套）。滚动条在右侧 12px 留白里，不压文字。`whenHidden: "keep"` 需要 `engines.orca >= 1.4.291`。滚动容器末尾的 padding 不一定算进可滚动高度，底部留白用 `::after` 占位。
- 时间线轨道用 CSS 画：每行左侧 20px 栏，数字圆在行内 6px 处，`up`/`down` 两段竖线连在圆之间（首行无上半段、末行无下半段）；竖线用次要文字色 35%，圆的描边 55%（Orca 的 `--orca-border` 在深色下太淡，看不见线）；进行中的圆环只有弧在转，数字不转。表情用 `assets/emoji/` 里的 Twemoji PNG（72px）：徽标 14px，表情条开关 16px，开关是 `button[aria-pressed]`，图片 `alt` 为表情名。
- 版本号：每次提交由 `.githooks/pre-commit` 把 `orca-plugin.json` 的 patch 加 1，并同步 `src/version.ts`（面板右上角显示）；这次提交已经手动改过版本号就保留手动的版本，version.ts 照样同步。每个克隆执行一次 `git config core.hooksPath .githooks`。amend 也算一次提交。规则有测试（`src/version.test.ts`，在临时仓库里跑钩子）。
- 面板跟随 Orca 原生 agent 会话标签页（`src/orca-focus.ts`）：插件 API 没有标签页焦点，`workspace.changed` 只在工作区或终端列表变化时发出，且不允许轮询。worker 只读打开 Orca 自己的状态库（`<userData>/profiles/<activeProfileId>/profile-state.db`：`activeWorktreeId` → `activeGroupIdByWorktree` → `tabGroups[].activeTabId` → `unifiedTabs[]`，`contentType: "agent-session"` 的 `entityId` 是 Orca 会话 id），再经 `<userData>/agent-session-domain.db` 的 `agent_session_records.adopted_native_id` 换成 agent 自己的会话 id（记录文件名），`provider` 为 agent 类型。焦点分三态：agent 会话、无会话（终端/浏览器/文件等标签页，或新会话的 agent 尚未启动，此时还没有 agent 会话 id）、读不到。只在同一工作区（文件夹相同，或 `agents.list` 里有它）时采用；文件夹工作区的 Orca id 是 `folder:<id>`，路径取自 `profile-state.db` 的 `folderWorkspaces` 文档。无会话时面板显示「没有活跃会话」，不再退到最近活动的会话；读不到（库缺失、结构不符）或焦点属于别的工作区（切工作区后 Orca 写盘前的约 1 秒）时沿用原逻辑（列表第一个终端，再退到最近有状态变化的 agent）。新会话的 agent 会话 id 写在 `agent-session-domain.db`，不在被监听的文件里，所以每次组装状态都重读焦点；agent 启动时的 `agent.status.changed` 会触发组装。按 Orca 1.4.316 的表结构实现。
- 监听方式：切换标签页写进 `profile-state.db-wal`。macOS 上目录监听（FSEvents）收不到 WAL 追加，所以直接监听 `-wal` 文件（kqueue），目录监听只负责 `-wal` 被重建时重新挂上；忽略 `-shm`（读库会碰它，会自我触发）。同一轮事件合并（`setTimeout 0`），结果变了才推送 `resurface.updated`。面板不再定时请求。
- 切换延迟实测（2026-12-22）：Orca 在点击约 1155ms 后才把标签页写盘（渲染进程去抖 150ms，主进程再延迟约 1s），插件侧（读库 + 组装 + 推送）约 4ms。剩下的延迟来自 Orca 写盘时机，插件无法消除。Orca 运行时的 `session.tabs.list` / `session.tabs.subscribe` 能拿到内存里的实时标签页，但订阅只开放给配对设备的流式通道，且需要 Orca 的主认证令牌（`orca-runtime.json`），会绕过插件权限体系，不采用。根治要靠 Orca 在插件 API 里提供聚焦标签页。
- 测试需要 Node ≥ 22.13（`node:sqlite`）和 `npm install`（happy-dom）：`orca plugin test` 用 PATH 里的 `node`（在空目录里探测，项目内的 mise 配置不生效），本机默认 Node 20 时用 `MISE_NODE_VERSION=22 orca plugin test .`。Orca 自己的运行时是 Node 24。

## 里程碑

- [x] 原型 v3：分叉时间线、节点展开、改挂、折叠、各状态，深浅色 + 中英文（已被 v0.1.0 取代）
- [x] v0.1.0：线性时间线、每轮一行（方框编号 + 单行概括 + 多久以前）、轮次表情（Twemoji）、分支同步；原型已确认；模型/面板/worker/i18n 有测试；真机深色截图对照原型（浅色需 Orca 窗口最小化才能截，未截）
- [x] v0.1.x：html 面板，只有会话历程滚动、切换会话时定位到当前轮次；头部一行带版本号；主题区只留标题；每次提交自动加 patch 版本；原型 8 屏已确认；面板 DOM 测试与钩子测试；真机深色截图对照（浅色同样未截）
- [x] 数字圆点、品牌链接、悬停摘要卡与表情列（去掉点击展开）；原型已确认；浮层方向有单测，面板 DOM 测试覆盖悬停、聚焦、Esc、表情切换
- [x] 摘要卡鼠标穿透、悬停只出表情按钮（点开后表情横排盖住该行摘要，配色融入悬停行）、浮层与面板同色、字号降到 Orca 侧栏的 12px；原型已确认，测试覆盖穿透、按钮开合、滚轮转发
- [ ] 真机验证分支同步：在 Orca 里「从此回复创建分支」，确认新会话带上分支点之前的轮次、表情和置顶备注
- [ ] CI（GitHub Actions）：测试依赖 Orca 自带的 `orca plugin test`/`types`，Linux runner 上没有；需要 Orca 提供可安装的类型包或 CLI 后再接入
- [ ] 产品语言与主题：语言走插件设置 `language`（默认 en）；主题由 html 面板经 `--orca-*` 变量和 `light`/`dark` class 跟随 Orca

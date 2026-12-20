# 会话时间线（实现计划）

前置：用户确认 `.specs/prototype/screens/SessionCard.elyx`。确认前不动 `src/`。

## Goal

把面板从“最后一轮快照 + 下一步建议”改为“分叉会话时间线”，数据模型和界面都以每轮节点为中心。

## Scope

`src/types.ts`、`src/protocol.ts`、`src/summarizer.ts`、`src/worker.ts`、`src/panel.tsx`、`src/*.test.*`、`orca-plugin.json`（去掉 `terminal:send`）、README。

## 检查单

- [ ] 摸底：确认 Orca API 能否按轮取到用户提问与回答；结论写回 roadmap 的“已知风险”
- [ ] types/protocol：`Round`（编号、时间、标题、提问、结论、父节点、人工改挂标记、备注）、`Session.topic`、折叠段；删 `NextStep`、`fillPrompt`、旧 `Milestone`
- [ ] summarizer：每轮输出标题/提问/结论/父节点编号；超阈值时生成折叠概括；测试用固定输入验证 JSON 解析与父节点回退（解析失败→上一轮）
- [ ] worker：每轮结束追加节点；改挂、节点备注的请求；手动标记在 agent 再次工作时清除；删除 `fillPrompt` 与 `terminal:send` 能力
- [ ] panel：按原型重写（时间线、展开、改挂、折叠、各状态）
- [ ] i18n：文案进语言资源文件，中英 key 同步测试；语言与主题持久化
- [ ] 测试：父节点判定、改挂优先于 AI、折叠、备注不被 AI 覆盖、状态清除
- [ ] 完成后把结论并入 roadmap，删除本文件

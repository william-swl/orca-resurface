# Resurface

**Session memory for Orca.** When you juggle several agent tabs, or come back hours later, the agent still has its context but you do not. Resurface keeps a calm, forked timeline of the whole session in Orca's right sidebar, so you can recall what you asked, what came out of it, and where you branched off.

## Features

- **Round timeline**: every finished turn becomes one node with a one-line title. Expand it to see what you asked and the result.
- **Forks**: when you come back to an older question, the new round branches off that earlier round instead of continuing the last one. The AI picks the parent each round; if it is wrong, use **Re-parent…** on the round.
- **Long sessions**: the oldest rounds fold into one line ("Earlier 8 rounds · …") and open on demand.
- **Human notes, never overwritten by AI**: a pinned note for the whole session, plus a note on any round.
- **No status badge**: while the agent works, the last timeline node shows Orca's spinner. There are no manual marks; a pinned note is how you flag a session for later.
- **Zero-config summarizer**: reuses your signed-in local CLI (`claude`, `gemini`, or `codex`) in headless mode, with optional OpenAI-compatible API settings. With the summarizer off, a round records your question and the agent's reply as they are.
- **Summarizer settings (global)**: choose the CLI (`cliTool`), its model (`cliModel`, empty = CLI default) and effort (`cliEffort`, claude/codex only), and a proxy URL (`proxyUrl`) applied only to the CLI child process. Summarizer runs do not leave sessions behind (`claude --no-session-persistence`, `codex --ephemeral`).
- **Language**: English by default; set `language` to `zh` in the plugin settings for Chinese.

Data stays in Orca's plugin storage; nothing is written to your repository, and Resurface never sends text to your terminals.

## How rounds are recorded

Orca does not expose a per-turn transcript, so Resurface reads the agent's own session file (read-only, only the current session): `~/.claude/projects/*/<sessionId>.jsonl` for Claude, `~/.codex/sessions/**/rollout-*<sessionId>.jsonl` for Codex. Every question you asked is one round. When a turn ends, the new question and the agent's reply go to the summarizer for a title, what you asked, the result, and which earlier round this continues. A session met for the first time only records its latest 12 questions. If no summarizer answers, nothing is lost: the panel shows why and offers **Retry**. Other agents are not supported yet.

## Local Development & Testing

```bash
# Validate manifest and run tests
orca plugin validate .
orca plugin test .
orca plugin check .

# Load directly into Orca for live use / development
orca plugin dev load .
orca plugin open resurface
```

## Publishing to GitHub / Orca Directory

1. Push this repo to GitHub and add the `orca-plugin` topic (`gh repo edit --add-topic orca-plugin`).
2. Tag a release matching `orca-plugin.json`: `git tag v0.1.0 && git push origin v0.1.0`.
3. Install anywhere via `orca plugin install <owner>/orca-resurface`.

# Resurface

**Session memory for Orca.** When you juggle several agent tabs, or come back hours later, the agent still has its context but you do not. Resurface keeps a calm timeline of the whole session in Orca's right sidebar, so you can recall what you asked and what came out of it.

## Features

- **Round timeline**: a straight line, one row per finished turn: its number, a one-line summary and how long ago. Press a row to see what you asked and the result.
- **Reactions**: mark any round with ❓ ❗ ✅ ❌ ❤️ 🎉 ⭐ from its opened row; they show as small badges under the summary.
- **Branches follow along**: after you branch from a reply in Orca, the new session starts with the rounds up to that reply (reactions included) and the pinned notes, then records on its own. The header says which session and round it came from (Claude sessions).
- **Long sessions**: the oldest rounds fold into one line ("1–8 · …") and open on demand.
- **Human notes, never overwritten by AI**: a pinned note for the whole session.
- **No status badge**: while the agent works, the last timeline node shows Orca's spinner. There are no manual marks; a pinned note is how you flag a session for later.
- **Zero-config summarizer**: reuses your signed-in local CLI (`claude`, `gemini`, or `codex`) in headless mode, with optional OpenAI-compatible API settings. With the summarizer off, a round records your question and the agent's reply as they are.
- **Summarizer settings (global)**: choose the CLI (`cliTool`), its model (`cliModel`, empty = CLI default) and effort (`cliEffort`, claude/codex only), and a proxy URL (`proxyUrl`) applied only to the CLI child process. Summarizer runs do not leave sessions behind (`claude --no-session-persistence`, `codex --ephemeral`).
- **Language**: English by default; set `language` to `zh` in the plugin settings for Chinese.

Data stays in Orca's plugin storage; nothing is written to your repository, and Resurface never sends text to your terminals.

## How rounds are recorded

Orca does not expose a per-turn transcript, so Resurface reads the agent's own session file (read-only, only the current session): `~/.claude/projects/*/<sessionId>.jsonl` for Claude, `~/.codex/sessions/**/rollout-*<sessionId>.jsonl` for Codex. Every question you asked is one round. When a turn ends, the new question and the agent's reply go to the summarizer for a title, what you asked and the result. A session met for the first time only records its latest 12 questions. If no summarizer answers, nothing is lost: the panel shows why and offers **Retry**. Other agents are not supported yet.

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

## Credits

Reaction emoji are [Twemoji](https://github.com/jdecked/twemoji) graphics, © Twitter, Inc. and other contributors, licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/). They ship as PNGs in `assets/emoji/` so they look the same on every system.

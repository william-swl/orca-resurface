# Resurface

**Session memory for Orca.** When you juggle several agent tabs, or come back hours later, the agent still has its context but you do not. Resurface keeps a calm timeline of the whole session in Orca's right sidebar, so you can recall what you asked and what came out of it.

## Features

- **Round timeline**: a straight line, one row per finished turn: its number in a small circle on the line, a one-line summary and how long ago. Hover a row (or focus it with the keyboard) to see what you asked and the result.
- **Reactions**: hovering a row also shows an emoji button at its right end; click it and ❓ ❗ ✅ ❌ ❤️ 🎉 ⭐ open in a strip over the row's summary; press one to mark the round. They show as small badges under the summary. The summary card lets the pointer through, so the wheel keeps scrolling the list.
- **Branches follow along**: after you branch from a reply in Orca, the new session starts with the rounds up to that reply (reactions included) and the pinned notes, then records on its own. The header says which session and round it came from (Claude sessions).
- **Long sessions**: every round keeps its own row; nothing is merged. Only the timeline scrolls (the header, topic and notes stay put), and it opens at the current round whenever you switch sessions.
- **Human notes, never overwritten by AI**: a pinned note for the whole session.
- **No status badge**: while the agent works, the last timeline node shows a spinner. There are no manual marks; a pinned note is how you flag a session for later.
- **Zero-config summarizer**: reuses your signed-in local CLI (`claude`, `gemini`, or `codex`) in headless mode, with optional OpenAI-compatible API settings. With the summarizer off, a round records your question and the agent's reply as they are.
- **Summarizer settings (global)**: choose the CLI (`cliTool`), its model (`cliModel`, empty = CLI default) and effort (`cliEffort`, claude/codex only), and a proxy URL (`proxyUrl`) applied only to the CLI child process. Summarizer runs do not leave sessions behind (`claude --no-session-persistence`, `codex --ephemeral`).
- **Language**: English by default; set `language` to `zh` in the plugin settings for Chinese.

Data stays in Orca's plugin storage; nothing is written to your repository, and Resurface never sends text to your terminals.

## How rounds are recorded

Orca does not expose a per-turn transcript, so Resurface reads the agent's own session file (read-only, only the current session): `~/.claude/projects/*/<sessionId>.jsonl` for Claude, `~/.codex/sessions/**/rollout-*<sessionId>.jsonl` for Codex. Every question you asked is one round. When a turn ends, the new question and the agent's reply go to the summarizer for a title, what you asked and the result. A session met for the first time only records its latest 12 questions. If no summarizer answers, nothing is lost: the panel shows why and offers **Retry**. Other agents are not supported yet.

## Local Development & Testing

The panel is an `html` panel (`src/panel-main.ts`), tested in a real DOM with [happy-dom](https://github.com/capricorn86/happy-dom), a test-only dependency the plugin does not need at runtime.

```bash
# Once per clone: test dependency, and the hook that versions every commit
npm install
git config core.hooksPath .githooks

# Validate manifest and run tests (Node 22)
orca plugin validate .
orca plugin test .

# Load directly into Orca for live use / development
orca plugin dev load .
orca plugin open resurface
```

**Versions**: every commit raises the patch version (`0.1.4` → `0.1.5`) in `orca-plugin.json` and `src/version.ts`, shown at the top right of the panel. For a minor or major release, change the version in `orca-plugin.json` yourself; that commit keeps it. Amending a commit counts as another commit.

## Publishing to GitHub / Orca Directory

1. Push this repo to GitHub and add the `orca-plugin` topic (`gh repo edit --add-topic orca-plugin`).
2. Tag a release matching `orca-plugin.json`: `git tag v0.1.5 && git push origin v0.1.5`.
3. Install anywhere via `orca plugin install <owner>/orca-resurface`.

## Credits

Reaction emoji are [Twemoji](https://github.com/jdecked/twemoji) graphics, © Twitter, Inc. and other contributors, licensed under [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/). They ship as PNGs in `assets/emoji/` so they look the same on every system.

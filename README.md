# Resurface

**2-second context recovery for Orca sessions.**

When you juggle multiple agent tabs or return hours later to a long-running task, the AI still has its prompt cache—but your working memory is gone. **Resurface** keeps a calm, high-level session brief in Orca's right sidebar so you immediately know where you left off, why you kept the tab open, and what to do next.

## Features

- **Pinned Human Notes (AI never overwrites)**: Jot down why you kept a tab open or what to verify later. Stored in a strictly separate section from AI summaries.
- **Automatic Rolling Brief**: Listens to `agent.status.changed` and silently updates a concise, high-level brief after meaningful turns—stored in Orca's plugin storage directory (zero workspace/repo pollution).
- **Context-Aware**:
  - **Git repositories**: Automatically collects branch, uncommitted changes, ahead/behind status, and latest commit (0 tokens), paired with AI version/test notes.
  - **Daily folders**: Highlights input materials and deliverables (PPT, images, reports, scripts) with one-click open in Orca.
- **One-Click Resume**: Suggested next steps can be filled directly into the active session's terminal input (`enter: false`, so you always review before sending).
- **Zero-Config Local CLI Summarizer**: Reuses your already signed-in local CLI (`claude`, `gemini`, or `codex`) in headless mode by default, with optional OpenAI-compatible API settings.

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

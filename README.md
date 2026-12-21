# Resurface

**Session memory for Orca.** When you juggle several agent tabs, or come back hours later, the agent still has its context but you do not. Resurface keeps a calm, forked timeline of the whole session in Orca's right sidebar, so you can recall what you asked, what came out of it, and where you branched off.

## Features

- **Round timeline**: every finished turn becomes one node with a one-line title. Expand it to see what you asked and the result.
- **Forks**: when you come back to an older question, the new round branches off that earlier round instead of continuing the last one. The AI picks the parent each round; if it is wrong, use **Re-parent…** on the round.
- **Long sessions**: the oldest rounds fold into one line ("Earlier 8 rounds · …") and open on demand.
- **Human notes, never overwritten by AI**: a pinned note for the whole session, plus a note on any round.
- **Status**: *working* and *awaiting you* come from agent events. You can mark a session *check later* or *OK to close*; the mark clears itself when the agent starts working again.
- **One environment line**: Git branch and uncommitted files, or the number of recently changed files in a plain folder.
- **Zero-config summarizer**: reuses your signed-in local CLI (`claude`, `gemini`, or `codex`) in headless mode, with optional OpenAI-compatible API settings. With the summarizer off, a round records the last terminal line.
- **Summarizer settings (global)**: choose the CLI (`cliTool`), its model (`cliModel`, empty = CLI default) and effort (`cliEffort`, claude/codex only), and a proxy URL (`proxyUrl`) applied only to the CLI child process. Summarizer runs do not leave sessions behind (`claude --no-session-persistence`, `codex --ephemeral`).
- **Language**: English by default; set `language` to `zh` in the plugin settings for Chinese.

Data stays in Orca's plugin storage; nothing is written to your repository, and Resurface never sends text to your terminals.

## How rounds are recorded

Orca does not expose a per-turn transcript, and prompts you type yourself are not hooked. When a turn ends, Resurface reads the end of the terminal and asks the summarizer for a title, what you asked, the result, and which earlier round this continues. If no summarizer answers, the turn stays pending and the panel offers **Retry**.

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

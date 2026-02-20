# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm start        # Run the app
npm run dev      # Run with DevTools open (passes --dev flag to Electron)
```

There is no build step, no linter, and no test suite.

## Architecture

This is an Electron desktop app that provides a chat UI for locally-running [Ollama](https://ollama.com) models. There are three processes/layers:

**Main process (`main.js`)** — Node.js/Electron entry point. Responsible only for:
- Creating the `BrowserWindow`
- Chat persistence: reads/writes `chats.json` to Electron's `userData` directory via `fs`
- Exposing three IPC handlers: `chats:load-all`, `chats:save`, `chats:delete`

**Preload script (`preload.js`)** — Runs in a privileged context and bridges main ↔ renderer via `contextBridge.exposeInMainWorld('electronAPI', ...)`. Exposes:
- `electronAPI.chats.{loadAll, save, delete}` — IPC wrappers
- `electronAPI.parseMarkdown(text)` — uses `marked` (the only npm dependency besides Electron)

**Renderer (`src/renderer.js`)** — Vanilla JS, no framework. Handles all UI and chat logic:
- Fetches available models from `http://localhost:11434/api/tags`
- Sends messages to `http://localhost:11434/api/chat` with `stream: true` and reads the NDJSON response incrementally via `ReadableStream`
- Manages in-memory state: `messages[]` (conversation history), `chatList[]` (sidebar mirror), `currentChatId`, `currentModel`, `isStreaming`
- Calls `window.electronAPI` for persistence and markdown rendering

**CSP (`src/index.html`)** — The Content Security Policy explicitly allows `connect-src http://localhost:11434` and nothing else for network access. Any new external endpoints must be added here.

**Styling (`src/styles.css`)** — Dark GitHub-like theme. All colours are CSS custom properties defined on `:root` (e.g. `--accent`, `--bg-surface`, `--border`). Use these variables for any new UI elements.

## Key data shapes

Chat object (persisted to `chats.json` and held in `chatList[]`):
```js
{ id, title, model, messages: [{role, content}], createdAt, updatedAt }
```

Ollama streaming response: newline-delimited JSON where each line has `{ message: { content } }`.

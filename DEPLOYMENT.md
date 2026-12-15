# DaveEase AI — compiled preview package

This project uses a dependency-free Node.js backend and static frontend.

## Build

Requires Node.js 18 or newer.

```bash
npm run build
```

The command creates `dist/` containing:
- `dist/src/server.js` — runnable backend API
- `dist/public/` — frontend website assets
- `dist/data/` — runtime storage directory

## Run the built project

```bash
npm start
```

Open `http://localhost:8080`. The health endpoint is `http://localhost:8080/api/v1/health`.

## Live OpenAI responses

Set `OPENAI_API_KEY` in the server environment. Optionally set `DAVEEASE_CHAT_MODEL` (defaults to `gpt-4o`). Without a key, the app responds in demo mode. Never put the API key in frontend files or commit it to Git.

## Render deployment

- Build command: `npm install && npm run build`
- Start command: `npm start`
- Add `OPENAI_API_KEY` as a secret environment variable if live AI is required.
- Attach persistent storage for the `dist/data` directory if conversation history must survive redeploys. Configure a disk mounted at `/opt/render/project/src/dist/data` only if that is the actual runtime path for your Render service; verify the mount path in Render settings.

## Scope and production note

This is a compiled, runnable preview build, not a fully production-hardened service. It currently uses local JSON storage and does not implement user authentication, per-user authorization, rate limiting, or database-backed persistence. Do not expose private conversations or real user data until those controls are implemented.

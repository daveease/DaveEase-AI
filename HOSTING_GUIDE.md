# DaveEase AI — Hosting Package

This package is configured for a Render Node.js Web Service. The frontend and
backend run together in one service.

## Render settings

This repository includes `render.yaml`. In Render, choose **New → Blueprint**
and connect the GitHub repository containing these files. Render will read the
service configuration automatically.

If creating a Web Service manually, use:

- Runtime: Node
- Build command: `npm install && npm run build`
- Start command: `npm start`
- Health check path: `/api/v1/health`

## Enable live OpenAI responses

The service starts in demo mode so it can be tested without a secret. In the
Render dashboard, open the service's Environment settings and add:

- `OPENAI_API_KEY` = your private OpenAI API key
- `DAVEEASE_DEMO_MODE` = `false`
- `DAVEEASE_CHAT_MODEL` = `gpt-4o` (or another model available to your API account)

Never put the API key in frontend files, source control, or a public repository.

## Test after deployment

Open the service URL to load the website. Then visit:

`https://YOUR-SERVICE.onrender.com/api/v1/health`

A healthy service returns JSON containing `"status":"ok"`.

## Important limitations before public launch

This is a deployable demo/starter, not a production-secured SaaS application.
It currently has no user login, per-user authorization, or request rate limiting.
Its conversation data is stored in a local JSON file. On Render's free web
service, local files are ephemeral and can be lost on restart/redeploy.

Do not add real users or expose private conversations until authentication,
authorization, abuse/rate controls, and persistent database storage are added.
For persistent data, integrate a managed database (for example PostgreSQL) and
update the application to use it; the included SQL schema is only a starting
point and is not currently connected to the backend.

## Local build test

Requires Node.js 20 or newer:

```bash
npm install
npm run build
npm start
```

Then open `http://localhost:8080`.

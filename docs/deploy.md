# Deploying Forest Survival

Two free services, both deploying automatically from your GitHub repository (design doc §2).
Nothing here costs money.

| Part | Service | Config in this repo |
|---|---|---|
| Game server (Colyseus) | Render, free web service | `render.yaml` |
| Website (the game) | Vercel | `vercel.json` |

You do the sign-ups and the GitHub connections yourself; nothing here needs a password or key
in the code.

## 1. Put the project in your own GitHub repository

This folder's `origin` remote still points at the studio template
(`Donchitos/Claude-Code-Game-Studios`). Create an empty repository of your own on GitHub, then:

```bash
git remote rename origin template
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

## 2. Game server on Render

1. Sign in at render.com with GitHub.
2. **New → Blueprint**, pick your repository. Render reads `render.yaml` and creates
   `forest-survival-server` on the free plan.
   It asks for `ALLOWED_ORIGINS`: leave it empty for now (you get the website address in step 3).
3. When it is live, open `https://<your-service>.onrender.com/health`. It should show `{"ok":true}`.
4. Note the address: the game connects to `wss://<your-service>.onrender.com`.

## 3. Website on Vercel

1. Sign in at vercel.com with GitHub and **Add New → Project**, pick the same repository.
2. Vercel reads `vercel.json` (Vite, `npm run build`, output `dist`).
3. Under **Environment Variables** add
   `VITE_SERVER_URL` = `wss://<your-service>.onrender.com` (no trailing slash).
4. Deploy. Every push to `main` redeploys both the website and the server.
5. Back on Render, open the service → **Environment**, set `ALLOWED_ORIGINS` to your website
   address (for example `https://forest-survival.vercel.app`, no trailing slash) and save.
   Now only your website can create and join rooms.

## 4. Play

Open the Vercel address, press **Create Game**, and send the room code to your friends.
The first visit after a quiet spell shows "Starting the game server, please wait…" for about
30–60 seconds, then the buttons appear by themselves.

## Server settings

All set as environment variables on the server (Render → service → **Environment**):

| Variable | What it does | Default |
|---|---|---|
| `PORT` | Port to listen on. Render sets it for you. | 2567 |
| `ALLOWED_ORIGINS` | Website addresses allowed to use the server, comma-separated. Empty or `*` = any site. | any site |
| `MAX_ROOMS` | Rooms at once. When full, Create Game shows "All game servers are busy". Running games are never affected. | 6 |

`MAX_ROOMS` = 6 fits Render's free server with headroom (load test, 2026-12-06: about 5–8 full
night rooms). Raise it only on a stronger server.

## Moving to another server later

The server is plain Node.js with no Render-only features. On any machine with Node.js 22+
(for example Oracle Cloud Always Free):

```bash
npm ci --include=dev
PORT=2567 MAX_ROOMS=20 ALLOWED_ORIGINS=https://<your-site> npm start
```

Put it behind HTTPS (for example Caddy), then change `VITE_SERVER_URL` on Vercel to the new
`wss://` address and redeploy the website.

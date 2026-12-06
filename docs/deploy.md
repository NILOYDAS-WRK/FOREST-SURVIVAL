# Deploying Forest Survival for testing with friends

Two free services, both deploying automatically from your GitHub repository (design doc §2):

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
3. When it is live, open `https://<your-service>.onrender.com/health`. It should show `{"ok":true}`.
4. Note the address: the game connects to `wss://<your-service>.onrender.com`.

## 3. Website on Vercel

1. Sign in at vercel.com with GitHub and **Add New → Project**, pick the same repository.
2. Vercel reads `vercel.json` (Vite, `npm run build`, output `dist`).
3. Under **Environment Variables** add
   `VITE_SERVER_URL` = `wss://<your-service>.onrender.com` (no trailing slash).
4. Deploy. Every push to `main` redeploys both the website and the server.

## 4. Play

Open the Vercel address, press **Create Game**, and send the room code to your friends.
The first visit after a quiet spell shows "Waking up the server…" for about a minute.

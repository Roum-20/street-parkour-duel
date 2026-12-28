# Street Parkour Duel

A playable 1v1 isometric 3D ability brawler prototype built as a TypeScript monorepo:

- **`shared/` (`@spd/shared`)** — Pure TypeScript types, physics/combat constants (30Hz tick, 24m × 24m rooftop, cooldowns, speeds), arena collision/grapple helpers, and Colyseus `Schema` definitions.
- **`server/` (`@spd/server`)** — Node.js + Express + Colyseus `0.16` + `@dimforge/rapier3d-compat` authoritative 3D physics server (`ws://localhost:2567`).
- **`client/` (`@spd/client`)** — Vite + TypeScript + Three.js isometric frontend with client-side movement prediction, remote state interpolation, visual ability telegraphs, and an HTML/CSS HUD overlay (`http://localhost:5173`).

## Prerequisites

- **Node.js >= 20** (with `npm` or `pnpm`)

## Install & Run Locally

```bash
cd /Users/roumyaranjanswain/.gemini/antigravity/scratch/street-parkour-duel

# 1. Install workspace dependencies (choose npm or pnpm)
npm install
# or: pnpm install

# 2. Build the shared package (required before first dev/start)
npm run build:shared

# 3A. Run shared watch + server + client together
npm run dev
```

Or run server and client in separate terminals:

```bash
# Terminal 1 — Authoritative physics & Colyseus server (http://localhost:2567/health)
npm run build:shared
npm run dev:server

# Terminal 2 — Vite + Three.js client (http://localhost:5173)
npm run dev:client
```

To play a 1v1 match locally, open **`http://localhost:5173`** in **two browser tabs** and click **FIND DUEL** in both.

### Production Build & Typecheck

```bash
npm run typecheck
npm run build
npm run start --workspace=@spd/server
npm run preview --workspace=@spd/client
```

### Deploy Online (Single URL: Frontend + WebSocket Server)

In production (`NODE_ENV=production`), `server/dist/index.js` serves the built Vite frontend from `client/dist` alongside the Colyseus WebSocket endpoint on the same port, and the client automatically connects via `wss://` to the same host.

- **Railway:** Connect `Roum-20/street-parkour-duel` in Railway; it detects [railway.json](railway.json) and [Dockerfile](Dockerfile) automatically and exposes a public `https://*.up.railway.app` URL.
- **Render:** Create a **Blueprint** or **Web Service (Docker)** pointing at `Roum-20/street-parkour-duel`; it detects [render.yaml](render.yaml) and [Dockerfile](Dockerfile) automatically.
- **Docker (self-host anywhere):**
  ```bash
  docker build -t street-parkour-duel .
  docker run -p 2567:2567 street-parkour-duel
  ```

### Custom Server URL

Set `VITE_SERVER_URL` when running or building the client to point at a remote Colyseus server:

```bash
VITE_SERVER_URL=ws://your-host:2567 npm run dev:client
```

## Controls & Courier Kit

| Action | Input | Details |
| :--- | :--- | :--- |
| Move | `WASD` / Arrow Keys | Screen-aligned to the 45° isometric camera |
| Aim | Mouse Cursor | Raycast onto the `Y = 0` plane for 360° rotation |
| **Strap Swing** (Basic) | `Left Click` | 120° arc, 2.2m range, 0.35s CD, 12 dmg; every 3rd consecutive hit deals 18 dmg + light knockback |
| **Vault Dash** (Ability 1) | `Space` / `Shift` | 5m dash (4s CD); intersecting a 1.0m low obstacle auto-vaults over it and grants +30% speed for 1.5s |
| **Wall-Kick Reflex** (Passive) | `Space` after dash contact | Touching any obstacle during Vault Dash opens a 0.8s window to kick off toward the cursor & reset Vault Dash CD (6s internal CD) |
| **Parcel Sling** (Ability 2) | `E` | Fast linear projectile (6s CD, 20 dmg), shoves enemy back 3.5m; slamming into a 3.5m tall pillar stuns 0.6s + 10 bonus dmg |
| **Rush-Hour Shortcut** (Ult) | `R` (at 100%) | Charges via dealing/taking damage; grapples up to 10m to an obstacle and triggers a 3m landing shockwave (25 dmg + brief pop-up) |

## Match Rules

- Automatically pairs 2 connected players into a `duel_room`.
- **Best of 3** rounds, **60 seconds** per round.
- Win a round by reducing opponent HP (`100 -> 0`), knocking them off the 24m × 24m rooftop edge (**ring-out** when `y < -2`), or holding higher HP when the clock hits `0`.

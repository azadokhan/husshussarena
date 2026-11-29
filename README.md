# HUSSS HUSS ARENA

A browser third-person multiplayer melee arena brawler. React, Vite, Three.js (R3F), TypeScript, Node/Express, Socket.IO, PostgreSQL. No guns.

## Run locally
```bash
npm install
npm run dev:server   # :3001, server-authoritative 30 Hz simulation
npm run dev:client   # :5173, proxies /socket.io to the server
# npm run build:server → client for the Node server; npm run build → standalone bots-only site
```
Open several tabs to see real multiplayer: everyone who queues for the same mode within 8 seconds joins one match, and AI bots fill the empty slots.
Headless test client: `npx tsx scripts/sim-client.ts royale 60`

## Deploy to Cloudflare (single-player vs bots)
Workers & Pages → Create → connect this repo. Defaults work: build command `npm run build`, deploy command `npx wrangler deploy`.
`npm run build` produces the standalone site in `standalone/`, and `wrangler.jsonc` deploys that folder as a static-assets Worker.

This build runs the authoritative match simulation in the browser against AI bots (no server needed). Online multiplayer needs the Node server below.

## Deploy to Render
Push to GitHub, then on Render choose **New → Blueprint** and point it at the repo. `render.yaml` creates one Node web service (serves the built client and the Socket.IO server on one origin) plus a Postgres database. Without `DATABASE_URL`, profiles are kept in memory.

## Controls
WASD move · Mouse camera · Shift hold sprint / tap dash (air dodge in the air) · Space jump / double jump / wall jump (jump when touching a wall) · Ctrl or C slide (while moving) · Running into ledges about 1.3 m high vaults you up · LMB light attack (combo chain; in the air it's a spike attack) · RMB heavy · R block (from the front) · Q/E abilities · F pick up / swap weapon · Tab scoreboard

## Structure
- `shared/` – weapon/ability/movement tuning, deterministic maps, network types (used by both sides)
- `server/` – `index.ts` (sockets, matchmaking, parties, profiles), `match.ts` (authoritative sim: movement, hit cones, combos, blocking, knockback, abilities, zone, eliminations), `physics.ts` (AABB collision, raycasts), `bots.ts` (AI with easy/normal/hard), `db.ts` (Postgres/in-memory, shop)
- `client/src/` – `game/` (R3F scene, interpolation, procedural character animation, effects, input), `ui/` (menu, locker, shop, party, lobby, HUD, results)

## Graphics (overhaul)
- Characters: rigged, animated KayKit Adventurers models (CC0, Kay Lousberg) — see `client/src/models/CREDITS.txt`. 5 fighters share one skeleton and one slimmed animation file (40 clips); textures are remapped onto the brand palette at load; toon shading, inverted-hull outlines, rim light.
- Animation: crossfaded state machine (`client/src/game/Character.tsx`); attack clips are time-scaled to each weapon's server windup/active/recovery so swings land on the real hit window. Hit-stop, hit flash, procedural lean, flips, slide crouch, dash afterimages, weapon trails.
- Effects: per-weapon impact signatures, particles (dust, sparks, debris, energy), ground rings — all client-side presentation; damage, hitboxes and cooldowns are untouched.
- Settings (gear icon): graphics quality Low / Medium / High, mouse sensitivity, FOV, camera shake.
- `npm run build:standalone` inlines the models into the JS for single-page hosting.

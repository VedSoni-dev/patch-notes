# PATCH NOTES: architecture

Status 2026-12-25, v2: three floors, eleven mobs, five bosses, adaptive difficulty, bring-your-own AI, co-op and a landing page, all live. Not done: touch controls, a test on an ordinary laptop, co-op between two different networks, and Codex (not installed here, so its adapter is untested).

Run `npm run dev`, then open http://127.0.0.1:5190. Type-check with `npm run check`. When testing, use `npm run dev:test`: AI requests it has seen before are answered from `data/answers/` for free, and identical requests from several tabs share one answer.

Test switches (add `?dev` first): `play` skips the title, `bot` lets the harness bot play, `god` ignores damage, `stress=100` keeps that many enemies alive, `seed=7` fixes the layout, `room=3` starts in a later room. In the console, `await pn.attack("infinite loop")` runs a hostile build from `tests/attacks.ts`.

The protocol tables below are the plan. What exists today is in `protocol/messages.ts`; `requestState` and `state` arrive with saves.

## Hosting

Live at https://patch-notes-game-swart.vercel.app (Vercel project `patch-notes-game`). Deploy with `npm run deploy`, which type-checks, bundles the server into `api/index.mjs` and uploads.

- Anyone can play. Writing rules needs the access code, which can also arrive in the link as `#code=...`. It's `PATCH_CODE` on the server.
- At the Publik address (`protocol/sites.ts`) everyone signs in with Publik first (`host/publik.ts`), and patches run on their account (`server/people.ts`, `server/publik.server.ts`). The owner's key, access code and passes are never used there. It needs `PUBLIK_APP_TOKEN` and `PUBLIK_INSTALL_SECRET`.
- Calm mode (`host/calm.ts`, `game/core/gentle.ts`) is checked in the camera, box batch, particles, arcs and numbers, so patches can't get around it.
- Friends write patches too (`host/crew.ts`). They only send words. The host's browser makes and tests everything, one patch at a time.
- Prepaid passes (`server/passes.ts`) are links with their own total, outside the daily cap. `npm run pass -- new|add|show <name> [dollars]` makes, tops up or checks one, with no redeploy. `patch-notes-duo.vercel.app` is the same deployment at a second address, so saves there are separate.
- `PATCH_DAILY_CAP` is $25 a day, shared by everyone. To stop all spending, change `PATCH_CODE` or set the cap to 0, then redeploy.
- Each AI call is logged as one small private blob whose name carries its cost, because hosted servers share no memory.

## Layers

```
Browser page (HOST, trusted)                    Server (trusted, holds the API key)
  menus, HUD, patch editor, saves                 plan -> questions -> code -> repair
  input capture, audio output                     type-check + bundle (TypeScript, esbuild)
  sandbox manager, watchdog, rollback             rate limit, spend cap, cost log
        | postMessage, validated both ways
        v
  <iframe sandbox="allow-scripts">  opaque origin, CSP blocks all network
        | relays one MessagePort, runs no game code itself
        v
  Web Worker (GAME, untrusted): Three.js + OffscreenCanvas + all game source
```

- One `SandboxManager` creates every sandbox: the live game, the look previews, and the hidden test run. Same code, same limits.
- The server returns a compiled bundle as text. The host never evaluates it. It passes the text into the iframe, which starts the worker from a blob.
- Restarting means throwing away the whole iframe and making a new canvas, because a canvas can only be handed to a worker once.

Iframe CSP: `default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; img-src blob: data:; connect-src 'none'`.

## Renderer: Three.js instead of PixiJS

The chosen look needs real blocks, lights and shadows, which PixiJS (2D) doesn't do. Movement and combat stay on a flat plane, so game logic is still 2D.

Tested 2026-12-24 with three@0.186.0 in a sandboxed iframe + worker + OffscreenCanvas under the CSP above: 100 enemies of 6 animated boxes each, with shadows, at 1280x720 ran at about 135 fps on the M6 Mac mini. `fetch` and `new Function` were both blocked. This had no AI, particles, bloom or textures, and wasn't a laptop, so it shows the approach works, not that the 60 fps target is met.

- Characters are jointed box rigs drawn with instancing. Textures are made in code, since image loaders need the page.
- Readable text lives in the host HUD. Input comes from the host.

## What a patch looks like

Each patch cuts out a chunk of the dungeon and slots in mismatched blocks. Acid yellow seams are the player's, hot coral are the boss's. Costs show as missing blocks with cold light below. Block textures must be our own designs, not copies of Minecraft's.

## In-game model

Publik, `publik-smart` by default, set by the server's config. Publik chooses what serves that name: on 2026-12-24 it was `openai/gpt-6-sol`. The server logs the `x-publik-model` and `x-publik-charge-micros` headers for every patch. The key stays on the server.

## Files

```
host/      page, HUD, patch screen, sandbox manager, saves, audio
protocol/  message types and validators, shared
game/      everything the in-game AI may read and edit
  main.ts  player/  enemies/  weapons/  loot/  rooms/  boss/  rules/
  anim/    rigs, easing, squash, springs, trails, particles, shaders, hit-stop, shake
server/    AI pipeline, compiler, spend log
harness/   bot player and checks. The AI cannot edit this.
```

A version is `{ id, parent, author, title, note, cost, diff, files, tests }`. Rollback, undo and the patch-deleting endgame all use this list. Removing a patch from the middle of the stack can't just reverse its diff, since later patches may touch the same lines. Those cases go back through the AI pipeline and its tests.

## Rooms

- **Room kinds** are in `rooms/kinds/`: nine of them plus the plain courtyard, each with its own shape (drawn on a `Plan`), palette, scenery and gadgets. `kinds/index.ts` says which floor each belongs to, and `kindFor(seed, depth)` deals two different ones per floor. Boss arenas take the colours of the room before them. Calm runs (tests, previews) always use the courtyard.
- **Gadgets** (`rooms/gadgets.ts`) are anything in a room that can be hit, used or stood on. Swords and arrows reach them through `hit()`. `rooms/curios.ts` has the wishing well and cursed chest, which turn up in about 70% of rooms.
- `Plan.finish()` always adds the way in, the gate steps, and fills any pit nobody could climb out of. On 2026-12-25 a bot cleared 1,800 out of 1,800 rooms across 300 seeds.
- `rooms/layout.ts` decides shape, heights and ground types. `rooms/room.ts` builds it and answers movement questions. `rooms/dress.ts` holds the set dressing, `rooms/props.ts` the breakables, `rooms/themes.ts` the colours and light.
- Floors have height in half-block steps. Walking up more than 0.6 needs stairs; dropping down is always allowed. Aim and hits are still flat, with a height limit.
- Effects take a height above the local floor, unless marked `world: true`.
- Textures are original, painted in code in `gfx/atlas.ts`. No Minecraft assets.

## Message protocol

Every message is `{ v: 1, sid, seq, type, ...payload }`. `sid` is a random id per sandbox, so messages from a killed one are ignored.

Host to game:

| type | payload |
|---|---|
| `boot` | `code`, `canvas` (transferred), `width`, `height`, `dpr`, `seed`, `mode: live / preview / test`, `state?` |
| `input` | `moveX`, `moveY`, `aimX`, `aimY`, `down[]`, `pressed[]` (named actions, not raw keys) |
| `resize` | `width`, `height`, `dpr` |
| `pause` / `resume` | none |
| `requestState` | `reqId` |

Game to host:

| type | payload | limit |
|---|---|---|
| `ready` | `buildId` | once |
| `heartbeat` | `tick`, `fps`, `entities` | 4 per second |
| `hud` | `hp`, `maxHp`, `gold`, `room`, `boss?`, `items[]`, `buffs[]` | 15 per second |
| `audio` | `sound` (known name or short synth recipe), `gain`, `pitch`, `pan` | 40 per second |
| `run` | `roomCleared / looted / died / bossDefeated`, plus fight stats for the boss | 20 per second |
| `state` | `reqId`, `data` (JSON) | 256 KB |
| `error` | `message`, `stack` | 10 per second |

Rules for anything coming from the game:
- Check the shape, clamp numbers, cap string lengths, drop unknown types. Over the limit means dropped, and sustained flooding means killed.
- Text is shown with `textContent`, never as HTML.
- The game can say "the player died". It can never ask the host to save, spend money, or call the AI.

## Watchdog

Restore the last good version when: no heartbeat for 2 s, 5 errors within 3 s, no `ready` within 5 s, or more than 20k entities reported. A frozen worker can't report its own entity count, so the heartbeat is the real backstop. A second failure of the restored version falls back to v1.0.

## Patch pipeline (built)

`server/patcher.ts` runs it, `server/prompts.ts` is everything the AI is told, `host/patch-screen.ts` is what the player sees.

1. `/api/plan`: rule in; title, cost, files to read and 1 to 3 look questions out. About 3 seconds.
2. `/api/previews`: one small looping scene per option, played by `runtime/preview.ts` in its own sandbox. About 10 seconds, all questions at once.
3. `/api/patch`: the model gets the files that matter in full and an outline of the rest, and returns edits, new files and tests. Edits are applied, type-checked and bundled in memory. Nothing is written to disk or run on the server.
4. `runtime/tester.ts` in throwaway sandboxes: the AI's own tests (each in a fresh sandbox, so nothing leaks between them), then an honest bot for 60 game seconds, then a bot that can't die has to clear a room, and beat the boss with the starting weapon. Checks crashes, NaN, frame time, object count and winnability.
5. Problems go back for repair, at most 2 in total, whether they came from the type checker or the bots. After that the old version stays.

A version stores the full text of every changed file, so undo and rollback never depend on reversing a diff. Saves live in the browser (IndexedDB).

If a patched version crashes while being played, that patch is removed and the one before it loads.

Settings: `PATCH_MODEL` (default `publik-smart`), `PATCH_DAILY_CAP` in dollars (default 25). Every call is logged with its cost in `data/spend.jsonl`. Costs are the model's reported cost times 2, which is what Publik charged when measured.

The server listens on this machine only, takes requests only from its own page, and refuses source paths and imports outside the game.

Known limits: the bots show a room can be won in the runs they play, not in every run. Older patches' tests aren't re-run when a new patch lands.

**Keeping it cheap.** Most of the cost is the AI reading the game. A coding request has parts, from what changes least to most: the rules, the unpatched game in outline, the full files that matter, the wish. Each is marked with `cache_control`, and a marked part that was sent before in the last 30 minutes costs a tenth. Measured on Publik: without the marks, only a request identical from start to end gets the discount. A repair repeats the first request word for word (`first` in the order) and adds the changed parts and the problem. So don't put anything that varies in `CODE_SYSTEM` or the outline part. Edits whose surroundings moved are merged by `merge()` in `server/source.ts` instead of going back to the AI. The spend log records `cached` tokens and, locally, `why` each repair happened.

Measured 2026-12-25, one player patch and one boss patch with one repair each: $0.92 before, $0.60 after.

## The run

Three floors of two rooms and a boss, then The Maintainer in room 10. `game/rules/roster.ts` lists every enemy with its cost and first floor, drafts waves from a budget, and picks the floor bosses. New enemies extend `Scripted` (`game/enemies/scripted.ts`), where an attack is a generator that yields seconds to wait. Enemy bullets are in `game/rules/bullets.ts`. Elites carry a trait (`game/enemies/traits.ts`).

**Difficulty** is `w.threat`: how strong the build is (`host/power.ts`, measured from the test runs), plus times he's been beaten, plus `w.heat`, which moves room by room on how close the player came to dying. It scales health, damage, speed, wave budgets and elites. Healing gets weaker the more of it there is at once, and one hit never takes more than a third of a health bar.

**His patches** are counters: he sees the player's patches, habits and power, and usually arms some enemies against the strongest one. **Beating him** takes nothing away. He comes back at a higher threat.

**Legendary lines**: weapons with a `uid` have one blank line, coded in the background and swapped in between waves or at a doorway. Written lines turn up again: one is guaranteed after room 1 of later runs.

**Saves** remember which base game they were made for (`base`, a hash of `game/`). When the game changes, `upgrade()` in `host/main.ts` re-applies each patch in order and asks the AI only where one no longer fits. The old save is backed up first, and nothing is dropped over a network or budget problem. That is only for big changes, marked by raising `ERA` in `server/compile.ts`. After any smaller change to `game/`, `carryOver()` moves saves without the AI: a three-way merge between the old release, the new one and the patched files (`/api/move`). It needs the old release's source, which `npm run pack` keeps in `releases/`, so don't delete those. If a patch and the update changed the same lines, the patched files are kept as they were, and the AI is only asked if that doesn't compile.

## Co-op

`host/party.ts`. The host's browser runs the only copy of the game. Friends get live video straight from the sandbox's canvas over WebRTC, plus their HUD and sounds, and send back validated controls. So any patch works in co-op, and friends never run patched code or see a key. Rooms are found through PeerJS's free public broker, with public STUN and no relay, so strict networks can't connect.

In the game, `w.heroes` is everyone. `w.hero` is whoever is being updated, or whoever the current enemy is after.

## Choosing an AI

`host/brain.ts` keeps the choice and key in localStorage. The key goes with each request in the `x-ai` header and `server/providers.ts` uses it for that request only; it is never logged or stored. Custom addresses must be public https on the hosted site.

Claude Code and Codex run through ACP (`server/acp.ts`) on the player's own computer. On the site that needs the helper: `npx -y <site>/helper-<base>.tgz`, built by `server/helper.ts`. It listens on localhost only and accepts requests from the site's origin only.


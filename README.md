# MidDVP

A browser arcade racer on the real Don Valley Parkway in Toronto, at 1 AM in pouring rain.
Weave through traffic, split lanes to fill your nitro, and race north to Highway 401.

## Play it

```sh
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

| Key | Action |
| --- | --- |
| W / ↑ | Gas |
| S / ↓ | Brake |
| A D / ← → | Steer |
| Space or Shift | Nitro (needs a quarter tank) |
| C | Change camera |
| R / P / M | Restart / pause / mute |

A gamepad works too. Add `?demo` to the address to watch it drive itself.

## Layout

| Folder | What is in it |
| --- | --- |
| `client/` | Vite + Three.js + TypeScript game |
| `server/` | Node + Socket.IO placeholder (multiplayer is next) |
| `shared/` | The simulation: road, car physics, traffic, splitting, nitro |
| `tools/` | Scripts that build the road data from OpenStreetMap |

## Built for multiplayer

- The simulation runs at a fixed 60 Hz in `shared/`, with no rendering code.
- Each tick takes plain `InputFrame`s and updates a plain JSON `GameState`.
- Traffic is a pure function of (seed, time), so every client sees the same cars without syncing them.

## Commands

```sh
npm test            # simulation tests
npm run typecheck
npm run build       # production build in client/dist
npm run server      # placeholder server on :3001
```

Rebuild the road data (already committed, so this is optional):

```sh
cd tools && npm install && npm run fetch && npm run build
```

## Credits

Map data © OpenStreetMap contributors (ODbL). Terrain from AWS Terrain Tiles.

# MIDNIGHT DVP

A browser multiplayer arcade racer on the real Don Valley Parkway in Toronto, at 1 AM in pouring rain.
Race southbound from Highway 401 to the Richmond Street exit, splitting lanes to fill your nitro.

## Run it

```sh
npm run build   # installs everything and builds the game
npm start       # serves game + multiplayer on http://localhost:3001
```

## Multiplayer on the same Wi-Fi (2–4 players)

1. On the host laptop run `npm run build && npm start`.
2. The terminal prints a line like `Same Wi-Fi players:  http://192.168.1.23:3001`.
3. Everyone else opens that address. If macOS asks whether `node` may accept connections, click **Allow**.
4. One person picks **Create Lobby** and reads out the 4-letter code; the others pick **Join with Code**.
5. Everyone presses **Ready**, then the host presses **Start Race**.

Some venue and school networks block devices from reaching each other. Use the online deployment or a phone hotspot there.

## Deploy on Render

`render.yaml` is included. On render.com choose **New → Blueprint**, connect this repository and deploy.
Pushes to `main` redeploy automatically. Free services sleep when idle, so open the page a minute before you need it.

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Gas (also pulls you off the shoulder at the start) |
| S / ↓ | Brake |
| A D / ← → | Steer |
| Shift (hold) | Nitro |
| R | Reset your car into a clear lane |
| V | Chase / first-person cockpit |
| C | Hood camera |
| , . | Radio station (MID FM, your MP3s, off) |
| / | Skip track |
| + − | Radio volume |
| Esc / P | Pause menu: resume, restart, settings, main menu (online, the race carries on) |
| M / Q | Mute / quality |

Gamepad: RT gas, LT brake, left stick steer, A or RB nitro, Y view, LB radio, X skip.

Your own MP3s: drag them onto the page or use **Add my MP3s**. They stay in your browser and are never uploaded.

## Phones

Play in landscape. Tapping **Play** asks for motion access (iPhone) and goes fullscreen where the browser allows it.

| Touch | Action |
| --- | --- |
| Tilt the phone like a wheel | Steer (the angle you hold at the start is straight) |
| Hold the top half | Gas |
| Hold the bottom half | Brake |
| Double-tap and hold the top half | Nitro |
| ❚❚ button | Pause: resume, restart, recalibrate tilt, settings, main menu |
| ◀♪ ♪▶ buttons | Radio station |

If tilt is refused or missing, on-screen arrows appear. Tilt needs a secure `https` address, so it works on the
online deployment but not over a local `http` Wi-Fi address. Tilt sensitivity is in **Settings**.
Phones get lighter graphics automatically, and step down further if the frame rate drops.

## How you earn nitro and cash

- **Lane split**: pass between two vehicles side by side.
- **Near miss**: pass one vehicle very closely.
- **Chain**: several within 3 seconds raises the multiplier. The cash banks after 3 quiet seconds and is lost if you hit something.
- **Slipstream**: sit behind a truck or bus.

## Developing

```sh
npm install
npm run server      # terminal 1: game server on :3001
npm run dev         # terminal 2: live-reloading client (address is printed)
npm test            # simulation and traffic tests
npm run typecheck
```

Add `?demo` to the address to watch the car drive itself.

| Folder | What is in it |
| --- | --- |
| `client/` | Vite + Three.js + TypeScript game |
| `server/` | Node + Socket.IO: serves the build, runs lobbies |
| `shared/` | The simulation: road, car, scoring, traffic |
| `tools/` | Builds the road data from OpenStreetMap |

Each player's own car is simulated in their browser and relayed by the server. Traffic is simulated from a
shared seed in fixed ticks, so every player sees the same cars without them being sent. Player cars do not
collide with each other.

## Credits

Map data © OpenStreetMap contributors (ODbL). Terrain from AWS Terrain Tiles.

import * as THREE from 'three';
import {
  DT,
  LEFT_EDGE,
  SHOULDER_L,
  PLAYER_WIDTH,
  MAX_SPEED,
  loadRoute,
  type Road,
  TRAFFIC_KINDS,
  TrafficSim,
  chainMultiplier,
  createGame,
  step,
  type GameState,
  type RoadFrame,
} from '@middvp/shared';
import { Sound } from './audio.ts';
import { Radio } from './radio.ts';
import { autopilot } from './autopilot.ts';
import { loadRoadData, type RoadData } from './data.ts';
import { Input, type Action } from './input.ts';
import { Mobile, isMobile, vibrate } from './mobile.ts';
import { PlayerCar, TrafficFleet } from './render/cars.ts';
import { Particles, Rain } from './render/fx.ts';
import { Skyline } from './render/skyline.ts';
import { Trails } from './render/trails.ts';
import { MAX_LIGHTS, buildCarriageway, roadUniforms, type RoadUniforms } from './render/road.ts';
import { buildBridges, buildCity, buildSigns, buildSky, buildValley } from './render/scenery.ts';
import { LAMP_D, LAMP_HEIGHT, LAMP_SPACING, shared } from './render/shaders.ts';
import { Stage } from './render/stage.ts';
import { Hud } from './ui/hud.ts';
import { Cockpit } from './ui/cockpit.ts';
import { Menu } from './ui/menu.ts';
import { Multiplayer, type RaceStart } from './multiplayer.ts';
import { loadSettings, saveSettings } from './settings.ts';

type Mode = 'title' | 'countdown' | 'racing' | 'paused' | 'finished';
const ME = 'p1';
const params = new URLSearchParams(location.search);
const BEST_KEY = 'middvp.best.south';

function start(data: RoadData) {
  const { road, oncoming: south } = loadRoute(data);
  const stage = new Stage(document.getElementById('game')!, isMobile);
  const { scene, camera } = stage;

  const northUniforms = roadUniforms();
  const southUniforms = roadUniforms();
  const bridgeAt = data.bridges.map((b) => b.s);
  const southBridgePoints = bridgeAt.map((s) => road.toWorld(s, -20));
  scene.add(
    buildSky(),
    buildCarriageway(road, northUniforms, (s) => bridgeAt.some((b) => Math.abs(b - s) < 22)),
    buildCarriageway(south, southUniforms, (s) => {
      const p = south.toWorld(s, 0);
      return southBridgePoints.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 28);
    }),
    buildValley(data, road, south, isMobile ? 180 : 460),
    buildBridges(data, road, south),
    buildSigns(data, road),
    buildCity(data),
  );

  const player = new PlayerCar(0xc8141c);
  const trails = new Trails();
  const skyline = new Skyline(data.landmarks);
  scene.add(trails.object, trails.streaks.object, skyline.group);
  const fleet = new TrafficFleet();
  const rain = new Rain(isMobile ? 2800 : 9000);
  const flames = new Particles(260, 0.38, 0, 0.2);
  scene.add(flames.object);
  const spray = new Particles(isMobile ? 300 : 900, 0.9, 5, 0.55);
  const sparks = new Particles(200, 0.22, 14, 0.5);
  scene.add(player.group, fleet.group, rain.object, spray.object, sparks.object);

  const hud = new Hud(data, road);
  // the menu fly-by cruises the last stretch, where the skyline is biggest
  const viaduct = data.bridges.find((b) => b.kind === 'viaduct')?.s ?? 11000;
  const sound = new Sound();
  // split juice: a blink of slow motion, a flash and a camera kick
  let hitStop = 0;
  let pulse = 0;
  const ahead = new Set<number>();
  const settings = loadSettings();
  const cockpit = new Cockpit();
  const radio = new Radio();
  const wake = () => {
    sound.start();
    radio.start(sound.context);
  };
  window.addEventListener('pointerdown', wake);
  window.addEventListener('keydown', wake);
  // some phones only unlock sound when the finger lifts
  window.addEventListener('touchend', wake);
  window.addEventListener('click', wake);
  let low = settings.quality === 'low';
  stage.setQuality(low);
  sound.volume = settings.volume;

  let seed = Number(params.get('seed')) || 1000 + Math.floor(Math.random() * 9000);
  let state: GameState = createGame(seed, [ME], road);
  let prev = { s: 0, d: 0 };
  let traffic = new TrafficSim(road, seed);
  let oncomingTraffic = new TrafficSim(south, seed + 77);
  let mode: Mode = 'title';
  let countdown = 0;
  let accumulator = 0;
  let renderTime = 0;
  let cameraMode: number = settings.camera;
  let menuTime = 0;
  let shake = 0;
  let hitFlash = 0;
  let boostBlend = 0;
  let flash = 0;
  let nextLightning = 6;
  let steerVisual = 0;
  const camPos = new THREE.Vector3();
  const camVelocity = new THREE.Vector3();
  const lastCam = new THREE.Vector3();
  let camD = 0;
  let baseFov = 62;
  let southS = 0;

  // multiplayer: where we start, and when the shared race clock began
  let raceAt = 0;
  let mySlot = 0;
  const reset = () => {
    menuTime = 0; // the title fly-by's traffic starts afresh, with nothing to catch up on
    state = createGame(seed, [ME], road, mySlot);
    traffic = new TrafficSim(road, seed);
    oncomingTraffic = new TrafficSim(south, seed + 77);
    const car = state.cars[ME];
    prev = { s: car.s, d: car.d };
    camD = car.d;
    accumulator = 0;
  };
  reset();

  const begin = () => {
    if (!online.active) mySlot = 0;
    sound.start();
    pauseOpen = false;
    menu.unpause();
    menu.show(false);
    (document.activeElement as HTMLElement | null)?.blur();
    reset();
    hud.showDrive();
    phone?.calibrate();
    phone?.hints();
    mode = 'countdown';
    countdown = 3;
    ahead.clear();
    sound.countdown();
  };

  let pauseOpen = false;
  let resumeMode: Mode = 'racing';

  /** Solo play stops; online the race carries on without our input. */
  function openPause() {
    pauseOpen = true;
    if (!online.active) {
      resumeMode = mode;
      mode = 'paused';
    }
    const restart = online.active
      ? online.isHost ? () => online.again() : null
      : () => {
          resume();
          seed++;
          begin();
        };
    menu.pause({ resume, restart, mainMenu: toMenu, recalibrate: phone ? () => phone.calibrate() : undefined }, online.active);
  }

  function resume() {
    pauseOpen = false;
    if (mode === 'paused') mode = resumeMode;
    menu.unpause();
    input.read(); // forget keys tapped while paused
  }

  /** Abandon the race (and any lobby) and go back to the title screen. */
  function toMenu() {
    pauseOpen = false;
    menu.unpause();
    online.leave();
    mode = 'title';
    mySlot = 0;
    player.setColor(0xc8141c);
    hud.countdown('');
    hud.hide();
    reset();
    menu.main();
  }

  const onAction = (action: Action) => {
    if (action === 'restart' && mode === 'finished') {
      if (online.active) online.again();
      else {
        seed++;
        begin();
      }
    } else if (action === 'pause') {
      if (pauseOpen) resume();
      else if (mode === 'racing' || mode === 'countdown') openPause();
    } else if (action === 'quality') {
      low = !low;
      stage.setQuality(low);
      settings.quality = low ? 'low' : 'high';
      saveSettings(settings);
      hud.popup(low ? 'QUALITY: LOW' : 'QUALITY: HIGH', '', 'minor');
    } else if (action === 'camera') cameraMode = cameraMode === 2 ? 0 : 2;
    else if (action === 'view') cameraMode = cameraMode === 1 ? 0 : 1;
    else if (action === 'mute') sound.toggleMute();
    else if (action === 'prev') radio.change(-1);
    else if (action === 'next') radio.change(1);
    else if (action === 'skip') radio.skip();
    else if (action === 'louder') radio.adjust(0.1);
    else if (action === 'quieter') radio.adjust(-0.1);
  };
  hud.onRestart = () => onAction('restart');
  hud.onMenu = () => toMenu();
  const input = new Input(onAction);
  const phone = isMobile
    ? new Mobile({ pause: () => onAction('pause'), radio: (step) => (wake(), radio.change(step)) })
    : null;
  if (phone) phone.sensitivity = settings.tilt;
  /** Keyboard and gamepad, plus tilt and touch on a phone. */
  const controls = () => {
    const keys = input.read();
    if (!phone) return keys;
    const touch = phone.read();
    return {
      throttle: Math.max(keys.throttle, touch.throttle),
      brake: Math.max(keys.brake, touch.brake),
      steer: keys.steer || touch.steer,
      nitro: keys.nitro || touch.nitro,
      reset: keys.reset,
    };
  };
  const menu = new Menu(
    settings,
    {
      solo: () => begin(),
      createLobby: () => online.create(),
      joinLobby: (code) => online.join(code),
      sound: (kind) => (kind === 'hover' ? sound.hover() : sound.click()),
      settingsChanged: () => {
        low = settings.quality === 'low';
        stage.setQuality(low);
        cameraMode = settings.camera;
        if (phone) phone.sensitivity = settings.tilt;
        sound.start();
        sound.setVolume(settings.volume);
      },
    },
    data.credit,
  );
  // the multiplayer race clock follows the wall clock so everyone stays together
  const online = new Multiplayer(menu, scene, {
    start: (race: RaceStart) => {
      seed = race.seed;
      mySlot = race.slot;
      player.setColor(race.color);
      begin();
      countdown = (race.delay - 1000) / 1000;
      raceAt = performance.now() + race.delay - 1000;
    },
    results: (list) => {
      if (mode !== 'finished') return;
      const car = state.cars[ME];
      const place = list.filter((p) => p.time !== null && p.time < car.time - 0.01).length + 1;
      hud.standings(list, place, online.isHost);
    },
    stop: () => {
      pauseOpen = false;
      menu.unpause();
      hud.countdown('');
      mode = 'title';
      mySlot = 0;
      player.setColor(0xc8141c);
      hud.hide();
      reset();
    },
  });
  // radio picker, shown under the menu and the lobby
  menu.extra.innerHTML = `<div class="radiobar"><span class="now"></span>
    <button class="btn" data-r="prev">◀ STATION</button><button class="btn" data-r="next">STATION ▶</button>
    <button class="btn" data-r="skip">SKIP</button><button class="btn" data-r="add">ADD MY MP3s</button>
    <input type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" multiple hidden /></div>`;
  const picker = menu.extra.querySelector('input')!;
  picker.onchange = () => picker.files && void radio.add(picker.files);
  for (const button of menu.extra.querySelectorAll<HTMLElement>('[data-r]')) {
    button.onclick = () => {
      wake();
      const act = button.dataset.r;
      if (act === 'add') picker.click();
      else if (act === 'skip') radio.skip();
      else radio.change(act === 'next' ? 1 : -1);
    };
  }
  radio.onChange = () => {
    menu.extra.querySelector('.now')!.textContent = `📻 ${radio.status} · ${radio.trackCount} USB tracks, kept on this ${isMobile ? 'phone' : 'computer'}`;
  };
  radio.onChange();
  hud.hide();
  // lift the loading screen once the first frame is up
  requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('loading')?.remove()));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'racing') onAction('pause');
  });

  const demo = params.has('demo');

  function tick() {
    const car = state.cars[ME];
    prev = { s: car.s, d: car.d };
    const frameInput = pauseOpen ? { throttle: 0, brake: 0, steer: 0, nitro: false, reset: false } : demo ? autopilot(state, car, road, traffic) : controls();
    throttleNow = frameInput.throttle;
    if (frameInput.nitro && !nitroWas && car.nitro <= 0 && !car.finished) {
      sound.empty();
      hud.flashEmpty();
    }
    nitroWas = frameInput.nitro;
    brakingNow = frameInput.brake > 0.1;
    steerVisual += (frameInput.steer - steerVisual) * 0.15;
    car.underdog = online.active && online.others().length > 0 && online.others().every((o) => o.s > car.s);
    step(state, { [ME]: frameInput }, road, traffic);

    for (const e of state.events) {
      if (e.type === 'split' || e.type === 'nearmiss') {
        const title = car.chain > 1 ? `${car.chain} IN A ROW` : e.type === 'split' ? 'LANE SPLIT!' : 'NEAR MISS';
        const chain = car.chain > 1 ? `CHAIN x${chainMultiplier(car.chain)} ` : '';
        hud.popup(title, `${chain}+$${e.value}`, e.type === 'split' ? 'punch' : car.chain > 1 ? '' : 'minor');
        if (e.type === 'split') {
          sound.split(car.chain);
          radio.punch();
          hitStop = 0.08;
          vibrate(25);
          pulse = 1;
        } else sound.nearMiss(car.chain, e.side ?? 1);
      } else if (e.type === 'bank') {
        hud.popup('BANKED', `$${e.value}`, 'minor');
        sound.bank();
      } else if (e.type === 'lost') {
        hud.popup('CHAIN LOST', `-$${e.value}`, 'bad');
        sound.lost();
      } else if (e.type === 'hit') {
        sound.hit();
        shake = 0.5 + e.value * 0.5;
        hitFlash = 1;
        burstSparks(50);
      } else if (e.type === 'respawn') {
        hud.popup('RESPAWNING', '', 'minor');
        sound.countdown();
      } else if (e.type === 'crash') {
        hud.popup('CRASH!', '', 'bad');
        sound.crash();
        vibrate([90, 40, 120]);
        shake = 1.5;
        hitFlash = 1;
        burstSparks(170);
        for (let i = 0; i < 90; i++) {
          point.copy(player.group.position).y += 1;
          velocity.set((Math.random() - 0.5) * 14, 2 + Math.random() * 6, (Math.random() - 0.5) * 14).addScaledVector(camVelocity, 0.6);
          sparks.emit(point, velocity, 4, 1.2, 1.8, 2.2); // glass
        }
      } else if (e.type === 'scrape') {
        shake = Math.max(shake, 0.25);
        burstSparks(18);
      } else if (e.type === 'boost') {
        vibrate(45);
        shake = Math.max(shake, 0.35);
      } else if (e.type === 'finish') {
        mode = 'finished';
        pauseOpen = false;
        menu.unpause();
        sound.fanfare();
        let best = Infinity;
        try {
          best = Number(localStorage.getItem(BEST_KEY)) || Infinity;
          if (car.time < best) localStorage.setItem(BEST_KEY, String(car.time));
        } catch {
          // private browsing: no saved best time
        }
        hud.showFinish(car, 1, 1, Math.min(best, car.time), car.time < best);
        if (online.active) online.finish(car.time, car.cash);
      }
    }
  }

  const point = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  function burstSparks(n: number) {
    for (let i = 0; i < n; i++) {
      point.copy(player.group.position).y += 0.5;
      velocity.set((Math.random() - 0.5) * 9, 3 + Math.random() * 4, (Math.random() - 0.5) * 9).addScaledVector(camVelocity, 0.8);
      sparks.emit(point, velocity, 3, 4, 2, 0.5);
    }
  }

  const f = {} as RoadFrame;

  /** Puts a car on the road and returns its heading. */
  function pose(r: Road, s: number, d: number, relHeading: number, out: THREE.Vector3) {
    r.frame(s, f);
    out.set(f.x - f.tz * d, f.y, f.z + f.tx * d);
    const c = Math.cos(relHeading);
    const k = Math.sin(relHeading);
    return Math.atan2(f.tx * c - f.tz * k, f.tz * c + f.tx * k);
  }

  function nearestSouth(p: THREE.Vector3) {
    const dist = (s: number) => {
      south.frame(s, f);
      return (f.x - p.x) ** 2 + (f.z - p.z) ** 2;
    };
    // walk from the last answer; search everywhere if that has drifted
    if (dist(southS) > 200 ** 2) {
      for (let s = 0; s < south.length; s += 50) if (dist(s) < dist(southS)) southS = s;
    }
    for (const stepSize of [50, 10, 2, 0.5]) {
      while (southS + stepSize <= south.length && dist(southS + stepSize) < dist(southS)) southS += stepSize;
      while (southS - stepSize >= 0 && dist(southS - stepSize) < dist(southS)) southS -= stepSize;
    }
    return southS;
  }

  type Light = [number, number, number, number, number, number, number]; // s, d, h, width, r, g, b
  function setLights(u: RoadUniforms, lights: Light[], camS: number) {
    lights.sort((a, b) => Math.abs(a[0] - camS) - Math.abs(b[0] - camS));
    // every light is per-pixel work on the wet road, so phones get fewer
    const n = Math.min(isMobile ? (stage.tier >= 2 ? 8 : 14) : MAX_LIGHTS, lights.length);
    for (let i = 0; i < n; i++) {
      const l = lights[i];
      u.uLights.value[i].set(l[0], l[1], l[2], l[3]);
      u.uColors.value[i].set(l[4], l[5], l[6]);
    }
    u.uCount.value = n;
  }

  function draw(dt: number, alpha: number) {
    const lite = low || isMobile; // fewer trails and particles
    const car = state.cars[ME];
    const title = mode === 'title';
    if (title) menuTime += dt;
    const flyS = viaduct - 700 + ((menuTime * 22) % 2200);
    const s = title ? flyS : prev.s + (car.s - prev.s) * alpha;
    const d = title ? 1.9 : prev.d + (car.d - prev.d) * alpha;
    const time = Math.max(0, state.tick - 1 + alpha) * DT;
    const driving = mode === 'racing' || mode === 'finished';
    renderTime += dt;
    shared.uTime.value = renderTime;

    // --- lightning ---
    nextLightning -= dt;
    if (nextLightning < 0) {
      nextLightning = 18 + Math.random() * 30;
      flash = 1;
      sound.thunder();
    }
    flash = Math.max(0, flash - dt * 2.2);
    shared.uFlash.value = flash * (Math.sin(renderTime * 55) > -0.3 ? 0.35 : 0.08);

    // --- player ---
    const heading = Math.atan2(car.latV, Math.max(car.speed, 14)) * 1.15;
    const yaw = pose(road, s, d, heading, player.group.position);
    const frameSlope = road.frame(s, f).slope;
    player.group.rotation.set(-Math.atan(frameSlope), yaw, 0, 'YXZ');
    const braking = driving && car.speed > 1 && brakingNow;
    player.showHeadlights(cameraMode === 0);
    player.update(renderTime, braking, car.boosting, steerVisual, car.speed, car.hitTimer > 0);

    hitStop = Math.max(0, hitStop - dt);
    pulse = Math.max(0, pulse - dt * 4);
    stage.pulse(pulse);

    // --- camera ---
    boostBlend = car.boost;
    // how wild the trails and particles get
    const fx = title ? 0 : Math.min(1.4, Math.pow(Math.max(0, car.speed - 32) / 55, 1.2) + car.boost * 0.5);
    shake = Math.max(0, shake - dt * 1.8);
    hitFlash = Math.max(0, hitFlash - dt * 2);
    camD += (d - camD) * Math.min(1, dt * 7);
    const quick = Math.min(1, car.speed / MAX_SPEED);
    const lookTarget = new THREE.Vector3();
    let camS: number;
    let camLat: number;
    let camH: number;
    if (mode === 'title') {
      // slow cinematic drift above the lanes, looking toward downtown
      const sway = Math.sin(menuTime * 0.11);
      camS = s;
      camLat = 2 + sway * 7;
      camH = 6.5 + Math.sin(menuTime * 0.07) * 3.5;
      pose(road, camS, camLat, 0, camPos);
      camPos.y += camH;
      pose(road, s + 70, -sway * 3, 0, lookTarget);
      lookTarget.y += 5;
    } else {
      const back = [7.4, 0.15, -0.35][cameraMode] + (cameraMode === 0 ? boostBlend * 1.4 : 0);
      camS = s - back;
      camLat = cameraMode === 0 ? camD : cameraMode === 1 ? d - 0.38 : d;
      camH = [2.5, 1.22, 1.32][cameraMode];
      pose(road, camS, camLat, 0, camPos);
      camPos.y += camH;
      pose(road, s + 16, camLat + (d - camLat) * 0.3 + car.latV * 0.25, 0, lookTarget);
      lookTarget.y += cameraMode === 0 ? 0.9 : cameraMode === 1 ? 0.75 : 1.0;
    }
    camera.position.copy(camPos);
    const jitter = shake * 0.22 + boostBlend * 0.035 + quick * quick * 0.008;
    camera.position.x += (Math.random() - 0.5) * jitter;
    camera.position.y += (Math.random() - 0.5) * jitter;
    camera.lookAt(lookTarget);
    if (!title) camera.rotateZ(-car.latV * 0.0025);
    const fov = mode === 'title' ? 56 : 58 + quick * 14 + boostBlend * 18;
    baseFov += (fov - baseFov) * Math.min(1, dt * 4);
    camera.fov = baseFov - pulse * pulse * 5; // the kick
    camera.updateProjectionMatrix();
    camVelocity.subVectors(camera.position, lastCam).divideScalar(Math.max(dt, 1e-3));
    if (camVelocity.length() > 120) camVelocity.set(0, 0, 0);
    lastCam.copy(camera.position);

    // --- traffic ---
    const lights: Light[] = [];
    const southLights: Light[] = [];
    fleet.begin();
    trails.streaks.begin();
    const trafficTick = title ? Math.floor(menuTime / DT) : state.tick;
    traffic.advanceTo(trafficTick);
    oncomingTraffic.advanceTo(trafficTick);
    const lag = title ? 0 : (alpha - 1) * DT;
    const blinkOn = trafficTick % 40 < 22;
    for (const t of traffic.near(s - (isMobile ? 50 : 90), s + (isMobile ? 300 : 480))) {
      const ts = t.s + t.speed * lag;
      const y = pose(road, ts, t.d, t.yaw, point);
      fleet.add(t.kind, t.color, point.x, point.y, point.z, y, Math.atan(f.slope), t.braking, blinkOn ? t.signal : 0);
      // whoosh as we draw level with someone
      if (ts > s) ahead.add(t.id);
      else if (ahead.delete(t.id) && mode === 'racing' && car.speed - t.speed > 8 && Math.abs(t.d - d) < 9) {
        sound.pass(Math.sign(t.d - d), t.kind >= 3, 1 - Math.abs(t.d - d) / 12);
      }
      const kind = TRAFFIC_KINDS[t.kind];
      const side = kind.width / 2 - 0.36;
      const red = t.braking ? 3 : 1.3;
      lights.push([ts - kind.length / 2, t.d - side, 0.8, 0.14, red, 0.03, 0.04]);
      lights.push([ts - kind.length / 2, t.d + side, 0.8, 0.14, red, 0.03, 0.04]);
      if (blinkOn && t.signal) lights.push([ts - kind.length / 2, t.d + t.signal * (side + 0.3), 0.8, 0.2, 2.2, 0.9, 0.02]);
      const streak = Math.max(0, car.speed - t.speed - 12) * 0.16 * fx;
      if (!lite && streak > 0.5 && Math.abs(ts - s) < 140) {
        for (const k of [-side, side]) trails.streaks.add(road, ts - kind.length / 2, t.d + k, 0.78, -streak, 1.6, 0.06, 0.05);
      }
      if (Math.abs(ts - s) < 45) emitSpray(road, ts - kind.length / 2, t.d, t.speed, 0.35);
    }

    // oncoming traffic across the median
    const here = nearestSouth(camera.position);
    for (const t of oncomingTraffic.near(here - (isMobile ? 220 : 420), here + (isMobile ? 80 : 160))) {
      const ts = t.s + t.speed * lag;
      const y = pose(south, ts, t.d, t.yaw, point);
      fleet.add(t.kind, t.color, point.x, point.y, point.z, y, Math.atan(f.slope), t.braking, blinkOn ? t.signal : 0);
      const front = ts + TRAFFIC_KINDS[t.kind].length / 2;
      const flare = fx * car.speed * 0.09;
      if (!lite && flare > 0.6 && Math.abs(ts - here) < 140) trails.streaks.add(south, front, t.d, 0.65, flare, 0.9, 1.0, 1.3);
      southLights.push([front, t.d, 0.7, 0.7, 0.9, 1.0, 1.2]);
    }
    // slipstream: faint air streaks pulling past the car
    if (car.slipstream) {
      for (let i = 0; i < 10; i++) {
        const side = (i % 2 ? 1 : -1) * (1 + ((i * 0.37) % 0.9));
        trails.streaks.add(road, s + 12 - ((renderTime * 40 + i * 7.3) % 22), d + side, 0.4 + (i % 4) * 0.4, 4, 0.25, 0.4, 0.6);
      }
    }
    fleet.end();
    // street lamps smear into lines
    const smear = fx * car.speed * 0.08;
    if (!lite && smear > 1) {
      for (let k = Math.ceil((s - 20) / LAMP_SPACING); k * LAMP_SPACING < s + 260; k++) {
        trails.streaks.add(road, k * LAMP_SPACING, LAMP_D, LAMP_HEIGHT - 0.15, -smear, 1.6, 0.8, 0.25);
      }
    }
    trails.streaks.end();

    // own tail lights and boost glow shine on the road too
    for (const side of [-0.6, 0.6]) {
      lights.push([s - 2.25, d + side, 0.75, 0.12, braking ? 1.8 : 0.7, 0.02, 0.03]);
      if (car.boosting) lights.push([s - 3, d + side * 0.8, 0.35, 0.3, 0.08, 0.35, 1.1]);
    }
    for (const o of online.others()) {
      lights.push([o.s - 2.25, o.d - 0.6, 0.75, 0.12, 1, 0.02, 0.03], [o.s - 2.25, o.d + 0.6, 0.75, 0.12, 1, 0.02, 0.03]);
    }
    setLights(northUniforms, lights, s);
    northUniforms.uDir.value = 1;
    southUniforms.uDir.value = 1;
    setLights(southUniforms, southLights, here);
    northUniforms.uCam.value.set(camS, camLat, camH);
    northUniforms.uHead.value.set(s + 2.2, d, title ? 0 : 1, 0);
    south.frame(here, f);
    const sideways = (camera.position.x - f.x) * -f.tz + (camera.position.z - f.z) * f.tx;
    southUniforms.uCam.value.set(here, sideways, camH);
    southUniforms.uHead.value.set(0, 0, 0, 0);

    // --- effects ---
    const tail = Math.min(1, fx * 1.3);
    trails.update(player.group, time, title ? 0 : tail, car.boost, lite);
    rain.stretch = lite ? 0 : Math.min(1, fx);
    // flame trail and sparks under nitro
    if (car.boost > 0.2 && driving) {
      const n = lite ? 1 : 4;
      for (let i = 0; i < n; i++) {
        point.set((i % 2 ? 0.5 : -0.5), 0.4, -2.4).applyMatrix4(player.group.matrixWorld);
        velocity.copy(camVelocity).multiplyScalar(0.72);
        flames.emit(point, velocity, 1.2, 0.06, 0.22, 0.9);
        if (Math.random() < 0.12) {
          velocity.y += 2;
          sparks.emit(point, velocity, 9, 3, 2.2, 1);
        }
      }
    }
    flames.update(dt);
    if (car.speed > 8 && !title) emitSpray(road, s - 1.6, d, car.speed, 1);
    const slow = car.crashTimer > 0 ? 0.3 : hitStop > 0 ? 0.2 : 1;
    spray.update(dt * slow);
    sparks.update(dt * slow);
    rain.update(dt * slow, camera, camVelocity);

    // the player's own car is not part of the menu shot, and is hidden from the inside
    player.group.visible = player.group.visible && !title && cameraMode !== 1;
    trails.object.visible = cameraMode === 0;
    const inside = !title && cameraMode === 1;
    cockpit.show(inside);
    if (inside) cockpit.draw(dt, car.speed, steerVisual, car.boost);

    radio.update(dt, car.boost, car.crashTimer > 0, sound.isMuted);
    const leftWall = LEFT_EDGE - SHOULDER_L + PLAYER_WIDTH / 2;
    const rightWall = road.rightEdge(car.s) + road.shoulder(car.s) - PLAYER_WIDTH / 2;
    const scraping = car.speed > 5 && (car.d <= leftWall + 0.03 || car.d >= rightWall - 0.03);
    const skid = car.speed > 25 ? Math.max(brakingNow ? 0.8 : 0, (Math.abs(car.latV) - 8) / 4) : 0;
    sound.update(car.speed, throttleNow, car.boosting, driving, scraping, skid);
    online.update(road, camera, renderTime, lite);
    online.send(car, brakingNow);
    if (mode !== 'title') {
      const others = online.others();
      const place = 1 + others.filter((o) => o.s > car.s).length;
      hud.update(car, others, place);
    }
    stage.render(renderTime, boostBlend, car.speed / MAX_SPEED, hitFlash, mode === 'paused' || title ? 0 : Math.min(1, fx));
    skyline.update(camera, road, s, renderTime, dt);
  }

  function emitSpray(r: Road, s: number, d: number, speed: number, strength: number) {
    if (Math.random() > Math.min(1, speed / 40)) return;
    for (const side of [-0.8, 0.8]) {
      pose(r, s, d + side, 0, point);
      point.y += 0.25;
      // spray trails along behind the wheel that threw it
      velocity.set(f.tx * speed * 0.7, 0.6, f.tz * speed * 0.7);
      spray.emit(point, velocity, 1.6, 0.07 * strength, 0.085 * strength, 0.11 * strength);
    }
  }

  let throttleNow = 0;
  let nitroWas = false;
  let brakingNow = false;
  let last = performance.now();
  // phones: measure the frame rate every few seconds and drop detail if it sags
  let frames = 0;
  let since = performance.now();
  let settled = false;
  const watchFrameRate = (now: number) => {
    frames++;
    const span = now - since;
    if (span < 3000) return;
    // skip the first window (loading) and any gap from being in the background
    if (settled && span < 4500 && (frames * 1000) / span < 45) stage.degrade();
    settled = true;
    frames = 0;
    since = now;
  };
  stage.renderer.setAnimationLoop((now) => {
    if (isMobile) watchFrameRate(now);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    input.poll();
    menu.poll();
    if (phone) {
      // the phone was turned upright mid-race
      if (mode === 'racing' && !pauseOpen && window.innerHeight > window.innerWidth) openPause();
      phone.show((mode === 'racing' || mode === 'countdown') && !pauseOpen);
    }
    if (mode === 'finished') hud.poll();

    if (mode === 'countdown') {
      const before = Math.ceil(countdown);
      countdown = online.active ? (raceAt - performance.now()) / 1000 : countdown - dt;
      if (countdown <= 0) {
        phone?.calibrate();
        mode = 'racing';
        hud.countdown('GO!');
        setTimeout(() => hud.countdown(''), 800);
        sound.go();
      } else {
        hud.countdown(String(Math.ceil(countdown)));
        if (Math.ceil(countdown) !== before) sound.countdown();
      }
    }
    if (online.active && (mode === 'racing' || mode === 'finished')) {
      // catch up to the shared clock, even after the tab was in the background
      const due = (performance.now() - raceAt) / 1000;
      for (let n = 0; state.tick < Math.floor(due / DT) && n < 600; n++) tick();
      accumulator = Math.min(DT, Math.max(0, due - state.tick * DT));
    } else if (mode === 'racing' || mode === 'finished') {
      accumulator += dt * (hitStop > 0 ? 0.25 : 1);
      while (accumulator >= DT) {
        tick();
        accumulator -= DT;
      }
    }
    draw(mode === 'paused' ? 0 : dt, mode === 'racing' || mode === 'finished' || mode === 'paused' ? accumulator / DT : 1);
  });

  if (demo) begin();
  if (import.meta.env.DEV) Object.assign(window, {
    __middvp: {
      state: () => state,
      traffic: () => traffic,
      road,
      stage,
      Raycaster: THREE.Raycaster,
      Vector3: THREE.Vector3,
      /** Dev shortcut: jump to a distance along the parkway. */
      jump: (s: number) => (state.cars[ME].s = s),
    },
  });
}

loadRoadData()
  .then(start)
  .catch((error) => {
    console.error(error);
    const note = document.querySelector('#loading .status') ?? document.getElementById('hud')!;
    note.textContent = `Midnight DVP could not start: ${error.message}`;
  });

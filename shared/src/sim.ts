// The whole game rules: state + inputs + road + traffic -> next state. No rendering.
import {
  BOOST_SPEED,
  CRUISE_SPEED,
  DT,
  LEFT_EDGE,
  MAX_SPEED,
  NITRO_SECONDS,
  PLAYER_LENGTH,
  PLAYER_WIDTH,
  SHOULDER_L,
  laneCenter,
} from './constants.ts';
import type { Road, RoadFrame } from './road.ts';
import { TRAFFIC_KINDS, isHeavy, type TrafficCar, type TrafficSim } from './traffic.ts';
import type { CarState, GameState, InputFrame, SimEventType } from './types.ts';

const CHAIN_TIME = 3;
/** Widest gap between two vehicles that still counts as splitting them. */
const SPLIT_GAP = 3.7;
const NEAR_GAP = 1.1;
const RESPAWN_FREEZE = 1;
const GHOST_AFTER = 2;

/** Cars start parked side by side in the lay-by on the right shoulder. */
export function createGame(seed: number, playerIds: string[], road: Road, firstSlot = 0): GameState {
  const cars: Record<string, CarState> = {};
  playerIds.forEach((id, i) => {
    cars[id] = {
      id,
      s: road.startS,
      d: road.rightEdge(road.startS) + 1.3 + (i + firstSlot) * 2.2,
      speed: 0,
      latV: 0,
      nitro: 0.5,
      boosting: false,
      boost: 0,
      slipstream: false,
      chain: 0,
      chainTimer: 0,
      chainCash: 0,
      bestChain: 0,
      cash: 0,
      splits: 0,
      hits: 0,
      hitTimer: 0,
      crashTimer: 0,
      crashSpeed: 0,
      freezeTimer: 0,
      graceTimer: 0,
      used: [],
      underdog: false,
      time: 0,
      topSpeed: 0,
      finished: false,
    };
  });
  return { tick: 0, seed, cars, events: [] };
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const NO_INPUT: InputFrame = { throttle: 0, brake: 0, steer: 0, nitro: false, reset: false };
const frame = {} as RoadFrame;

/** Advance the game by one fixed tick, in place. */
export function step(state: GameState, inputs: Record<string, InputFrame>, road: Road, traffic: TrafficSim): void {
  state.tick++;
  state.events.length = 0;
  traffic.advanceTo(state.tick);
  for (const id in state.cars) stepCar(state, state.cars[id], inputs[id] ?? NO_INPUT, road, traffic);
}

function stepCar(state: GameState, car: CarState, input: InputFrame, road: Road, traffic: TrafficSim) {
  const emit = (type: SimEventType, value = 0) => state.events.push({ type, carId: car.id, value });
  const finished = car.finished;
  if (finished) input = { throttle: 0, brake: 0.35, steer: 0, nitro: false, reset: false };
  else car.time += DT;
  const gain = car.underdog ? 1.3 : 1;

  // a crash plays out for half a second, then the car is put back in a clear lane
  if (car.crashTimer > 0) {
    car.crashTimer = Math.max(0, car.crashTimer - DT);
    car.s += car.speed * DT;
    car.boosting = false;
    car.boost = 0;
    if (car.crashTimer === 0) {
      respawn(car, road, traffic, car.crashSpeed);
      car.speed = 0;
      car.freezeTimer = RESPAWN_FREEZE;
      emit('respawn');
    }
    return;
  }
  if (car.freezeTimer > 0) {
    // held in the lane, ghosted, for one second
    car.freezeTimer = car.freezeTimer > DT * 1.5 ? car.freezeTimer - DT : 0;
    car.hitTimer = GHOST_AFTER;
    car.boosting = false;
    car.boost = 0;
    if (car.freezeTimer === 0) {
      car.speed = car.crashSpeed;
      car.graceTimer = 4;
    }
    return;
  }
  if (input.reset && !finished) respawn(car, road, traffic, Math.min(car.speed, 30));

  // --- nitro: burns only while held ---
  const wasBoosting = car.boosting;
  car.boosting = input.nitro && car.nitro > 0 && input.brake < 0.5 && !finished;
  if (car.boosting) {
    car.nitro = Math.max(0, car.nitro - DT / NITRO_SECONDS);
    if (!wasBoosting) emit('boost');
  }
  car.boost = clamp(car.boost + (car.boosting ? DT / 0.6 : -DT / 0.35), 0, 1);

  // --- speed ---
  // quick up to cruising pace, gentle to the top, and a very slow coast so speed is easy to hold
  const pull = car.speed < CRUISE_SPEED ? 15 : 3;
  let accel = input.throttle * (car.speed < MAX_SPEED ? pull : 0) - (1 - input.throttle) * (0.7 + car.speed * 0.008);
  // above the normal limit (after nitro) ease back down smoothly
  if (car.speed > MAX_SPEED) accel = -7 * (1 - car.boost);
  if (car.speed < BOOST_SPEED) accel += car.boost * 22;
  accel -= input.brake * 38;
  car.speed = clamp(car.speed + accel * DT, 0, BOOST_SPEED);

  const nearby = traffic.near(car.s - 25, car.s + 40 + car.speed);

  // --- steering (wet road: a touch of lag, more grip the faster you go) ---
  const grip = Math.min(1, car.speed / 14);
  // less sideways travel the faster you go, so weaving stays precise
  let wantLat = input.steer * (8.2 - car.speed * 0.04) * grip;
  const gap = findGap(nearby, car);
  if (gap !== null && Math.abs(input.steer) < 0.35 && car.speed > 30) {
    const help = 2.2 + car.speed * 0.025;
    wantLat += clamp((gap - car.d) * (3 + car.speed * 0.03), -help, help);
  }
  car.latV += (wantLat - car.latV) * (1 - Math.exp(-8.5 * DT));

  road.frame(car.s, frame);
  const along = Math.sqrt(Math.max(0, car.speed * car.speed - car.latV * car.latV));
  car.s = Math.min(road.length - 5, car.s + (along / Math.max(0.5, 1 - frame.curvature * car.d)) * DT);
  const prevD = car.d;
  car.d += car.latV * DT;

  // --- barriers ---
  const lo = LEFT_EDGE - SHOULDER_L + PLAYER_WIDTH / 2;
  const hi = road.rightEdge(car.s) + road.shoulder(car.s) - PLAYER_WIDTH / 2;
  if (car.d < lo || car.d > hi) {
    car.d = clamp(car.d, lo, hi);
    if (Math.abs(car.latV) > 1.5) emit('scrape', Math.abs(car.latV));
    car.latV = 0;
    car.speed *= 1 - 0.12 * DT;
  }

  // --- traffic: contact, splits, near misses, slipstream ---
  car.hitTimer = Math.max(0, car.hitTimer - DT);
  // never turn solid with a vehicle right on top of us
  car.graceTimer = Math.max(0, car.graceTimer - DT);
  if (car.graceTimer > 0 && car.hitTimer < 0.1) {
    const crowded = nearby.some((t) => {
      const ds = t.s - car.s;
      const room = 6 + Math.max(0, car.speed - t.speed) * 0.8;
      return Math.abs(t.d - car.d) < 2.4 && ds > -8 && ds < room;
    });
    if (crowded) car.hitTimer = 0.2;
  }
  car.slipstream = false;
  for (const t of nearby) {
    const kind = TRAFFIC_KINDS[t.kind];
    const ds = t.s - car.s;
    const dd = t.d - car.d;
    const reach = (kind.length + PLAYER_LENGTH) / 2;
    const width = (kind.width + PLAYER_WIDTH) / 2;

    if (Math.abs(ds) < reach && Math.abs(dd) < width && car.hitTimer === 0 && !finished) {
      const sideSwipe = Math.abs(t.d - prevD) >= width;
      const closing = car.speed - t.speed;
      car.hits++;
      if (car.chainCash > 0) emit('lost', car.chainCash);
      car.chain = 0;
      car.chainCash = 0;
      car.hitTimer = 1.4;
      car.boosting = false;
      if (!sideSwipe && closing > 16) {
        emit('crash', closing);
        car.crashTimer = 0.5;
        car.crashSpeed = Math.max(22, car.speed * 0.6);
        car.speed = t.speed * 0.6;
        car.latV = 0;
        return;
      }
      if (sideSwipe) {
        const away = Math.sign(prevD - t.d) || 1;
        car.d = t.d + away * (width + 0.05);
        car.latV = away * 5;
        car.speed *= 0.92;
      } else {
        car.speed = Math.min(car.speed, t.speed * 0.9);
        car.latV = (dd > 0 ? -1 : 1) * 6;
      }
      emit('hit', sideSwipe ? 0.4 : 0.8);
    }

    if (isHeavy(t.kind) && ds > reach && ds < reach + 24 && Math.abs(dd) < 1.4 && car.speed > 15 && !finished) {
      car.slipstream = true;
      car.nitro = Math.min(1, car.nitro + 0.07 * gain * DT);
    }

    // did we just draw level with this one?
    const closing = car.speed - t.speed;
    if (ds <= 0 && ds + closing * DT > 0 && closing > 8 && !finished && car.hitTimer === 0 && !car.used.includes(t.id)) {
      const clear = Math.abs(dd) - width;
      const mate = nearby.find((o) => {
        const od = o.d - car.d;
        return (
          o !== t &&
          od * dd < 0 &&
          Math.abs(o.s - car.s) < (TRAFFIC_KINDS[o.kind].length + PLAYER_LENGTH) / 2 + 3 &&
          Math.abs(od - dd) - (TRAFFIC_KINDS[o.kind].width + kind.width) / 2 < SPLIT_GAP
        );
      });
      const kmh = car.speed * 3.6;
      if (mate) {
        reward(car, 'split', 40 + kmh * 0.4, emit);
        car.splits++;
        car.nitro = Math.min(1, car.nitro + 0.28 * gain);
        car.used.push(t.id, mate.id);
      } else if (clear >= 0 && clear < NEAR_GAP) {
        reward(car, 'nearmiss', 12 + kmh * 0.1, (type, value) => state.events.push({ type, carId: car.id, value: value ?? 0, side: Math.sign(dd) }));
        car.nitro = Math.min(1, car.nitro + 0.08 * gain);
        car.used.push(t.id);
      }
      if (car.used.length > 8) car.used.splice(0, car.used.length - 8);
    }
  }

  // --- the chain banks once things have been quiet ---
  car.chainTimer = Math.max(0, car.chainTimer - DT);
  if (car.chain && car.chainTimer === 0) bank(car, emit);

  if (!finished) {
    car.topSpeed = Math.max(car.topSpeed, car.speed);
    if (car.s >= road.finishS) {
      bank(car, emit);
      car.finished = true;
      emit('finish', car.time);
    }
  }
}

type Emit = (type: SimEventType, value?: number) => void;

function reward(car: CarState, type: 'split' | 'nearmiss', base: number, emit: Emit) {
  car.chain++;
  car.chainTimer = CHAIN_TIME;
  car.bestChain = Math.max(car.bestChain, car.chain);
  const cash = Math.round(base * chainMultiplier(car.chain));
  car.chainCash += cash;
  emit(type, cash);
}

export const chainMultiplier = (chain: number) => Math.min(3, 1 + 0.25 * Math.max(0, chain - 1));

function bank(car: CarState, emit: Emit) {
  if (car.chainCash > 0) {
    car.cash += car.chainCash;
    emit('bank', car.chainCash);
  }
  car.chain = 0;
  car.chainCash = 0;
}

/** Put the car back in the nearest lane that will still be clear when it moves off. */
function respawn(car: CarState, road: Road, traffic: TrafficSim, speed: number) {
  const nearby = traffic.near(car.s - 70, car.s + 160);
  const count = Math.floor(road.frame(car.s, frame).lanes + 0.15);
  const lanes = Array.from({ length: count }, (_, i) => laneCenter(i)).sort((a, b) => Math.abs(a - car.d) - Math.abs(b - car.d));
  // distance to the closest vehicle ahead in a lane, allowing for where it will be after the freeze
  const room = (d: number) =>
    nearby.reduce((best, t) => {
      if (Math.abs(t.d - d) > 2.5) return best;
      const ds = t.s + t.speed * RESPAWN_FREEZE - car.s;
      return ds < -12 ? best : Math.min(best, Math.max(0, ds));
    }, 1000);
  const needed = 25 + speed * 0.9;
  car.d = lanes.find((d) => room(d) > needed) ?? [...lanes].sort((a, b) => room(b) - room(a))[0];
  car.speed = speed;
  car.latV = 0;
  car.hitTimer = GHOST_AFTER;
  car.graceTimer = 4;
}

/** Lateral centre of the nearest side-by-side gap ahead that the car is lined up with. */
function findGap(nearby: TrafficCar[], car: CarState): number | null {
  for (const a of nearby) {
    const ds = a.s - car.s;
    if (ds < -6 || ds > 25 + car.speed * 0.5 || a.d > car.d) continue;
    for (const b of nearby) {
      if (b.d - a.d < 3 || b.d - a.d > 5.2 || Math.abs(b.s - a.s) > 5) continue;
      const mid = (a.d + b.d) / 2;
      if (Math.abs(mid - car.d) < 1.1) return mid;
    }
  }
  return null;
}

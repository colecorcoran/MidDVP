// The whole game rules: state + inputs + road -> next state. No rendering, no randomness outside the seed.
import {
  BOOST_SPEED,
  DT,
  LEFT_EDGE,
  MAX_SPEED,
  NITRO_SECONDS,
  PLAYER_LENGTH,
  PLAYER_WIDTH,
  SHOULDER_L,
} from './constants.ts';
import type { Road, RoadFrame } from './road.ts';
import { TRAFFIC_KINDS, TRAFFIC_SPEED, trafficInRange, type TrafficCar } from './traffic.ts';
import type { CarState, GameState, InputFrame, SimEventType } from './types.ts';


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
      nitro: 0.35,
      bestChain: 0,
      cash: 0,
      boosting: false,
      boost: 0,
      splitting: false,
      lastSplitId: 0,
      combo: 0,
      comboTimer: 0,
      score: 0,
      splits: 0,
      hits: 0,
      hitTimer: 0,
      lastNearId: 0,
      time: 0,
      topSpeed: 0,
      finished: false,
    };
  });
  return { tick: 0, seed, cars, events: [] };
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const NO_INPUT: InputFrame = { throttle: 0, brake: 0, steer: 0, nitro: false };
const frame = {} as RoadFrame;

/** Advance the game by one fixed tick, in place. */
export function step(state: GameState, inputs: Record<string, InputFrame>, road: Road): void {
  state.tick++;
  state.events.length = 0;
  const time = state.tick * DT;
  for (const id in state.cars) {
    stepCar(state, state.cars[id], inputs[id] ?? NO_INPUT, road, time);
  }
}

function stepCar(state: GameState, car: CarState, input: InputFrame, road: Road, time: number) {
  const emit = (type: SimEventType, value = 0) => state.events.push({ type, carId: car.id, value });
  const finished = car.finished;
  if (finished) input = { throttle: 0, brake: 0.35, steer: 0, nitro: false };
  else car.time += DT;

  // --- nitro: burns only while held ---
  const wasBoosting = car.boosting;
  car.boosting = input.nitro && car.nitro > 0 && input.brake < 0.5 && !finished;
  if (car.boosting) {
    car.nitro = Math.max(0, car.nitro - DT / NITRO_SECONDS);
    if (!wasBoosting) emit('boost');
  }
  car.boost = clamp(car.boost + (car.boosting ? DT / 0.6 : -DT / 0.35), 0, 1);

  // --- speed ---
  const k = car.speed / MAX_SPEED;
  let accel = input.throttle * 17 * Math.max(0, 1 - k * k * 0.9) - (1 - input.throttle) * (2 + 3 * k);
  if (car.speed > MAX_SPEED) accel = Math.min(accel, -9) * (1 - car.boost);
  if (car.speed < BOOST_SPEED) accel += car.boost * 26;
  accel -= input.brake * 38;
  car.speed = clamp(car.speed + accel * DT, 0, BOOST_SPEED);

  // --- steering (wet road: a touch of lag) ---
  const grip = Math.min(1, car.speed / 14);
  let wantLat = input.steer * (5.5 + Math.min(car.speed, 105) * 0.07) * grip;

  const traffic = trafficInRange(state.seed, time, car.s - 20, car.s + 90, road.length);

  // gentle assist: when lined up with a gap between two cars, ease into the middle
  const gap = findGap(traffic, car);
  if (gap !== null && Math.abs(input.steer) < 0.35 && car.speed > TRAFFIC_SPEED) {
    const help = 2.2 + car.speed * 0.025;
    wantLat += clamp((gap - car.d) * (3 + car.speed * 0.03), -help, help);
  }
  car.latV += (wantLat - car.latV) * (1 - Math.exp(-(9 + car.speed * 0.06) * DT));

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

  // --- traffic: hits, splits, near misses ---
  car.hitTimer = Math.max(0, car.hitTimer - DT);
  let left: TrafficCar | null = null;
  let right: TrafficCar | null = null;
  for (const t of traffic) {
    const kind = TRAFFIC_KINDS[t.kind];
    const ds = t.s - car.s;
    const dd = t.d - car.d;
    const reach = (kind.length + PLAYER_LENGTH) / 2;
    const width = (kind.width + PLAYER_WIDTH) / 2;
    if (Math.abs(ds) < reach && Math.abs(dd) < width && car.hitTimer === 0) {
      const sideSwipe = Math.abs(t.d - prevD) >= width;
      if (sideSwipe) {
        const away = Math.sign(prevD - t.d);
        car.d = t.d + away * (width + 0.05);
        car.latV = away * 5;
        car.speed *= 0.88;
      } else {
        car.speed = Math.min(car.speed, TRAFFIC_SPEED * 0.8);
        car.latV = (dd > 0 ? -1 : 1) * 6;
      }
      car.hitTimer = 1.4;
      car.hits++;
      car.combo = 0;
      car.boosting = false;
      car.nitro = Math.max(0, car.nitro - 0.15);
      emit('hit', sideSwipe ? 0.5 : 1);
    }
    if (Math.abs(ds) < reach && car.hitTimer === 0) {
      if (dd <= -width && dd > -2.9) left = t;
      if (dd >= width && dd < 2.9) right = t;
      if (
        Math.abs(dd) < width + 0.7 &&
        ds < 0 &&
        t.id !== car.lastNearId &&
        car.speed > TRAFFIC_SPEED + 12
      ) {
        car.lastNearId = t.id;
        car.nitro = Math.min(1, car.nitro + 0.035);
        car.score += 50;
        emit('nearmiss', 50);
      }
    }
  }

  const fast = car.speed > TRAFFIC_SPEED + 6;
  car.splitting = !finished && fast && left !== null && right !== null;
  if (car.splitting) {
    if (!car.boosting) car.nitro = Math.min(1, car.nitro + 0.5 * DT);
    if (left!.slot !== car.lastSplitId) {
      car.lastSplitId = left!.slot;
      car.combo++;
      car.comboTimer = 6;
      car.splits++;
      const points = 250 * Math.min(car.combo, 8);
      car.score += points;
      if (!car.boosting) car.nitro = Math.min(1, car.nitro + 0.2);
      emit('split', points);
    }
  }
  car.comboTimer = Math.max(0, car.comboTimer - DT);
  if (car.comboTimer === 0) car.combo = 0;

  if (!finished) {
    car.score += car.speed * DT * (car.boosting ? 2 : 1);
    car.topSpeed = Math.max(car.topSpeed, car.speed);
    if (car.s >= road.finishS) {
      car.finished = true;
      emit('finish', car.time);
    }
  }
}

/** Lateral centre of the nearest side-by-side gap ahead that the car is lined up with. */
function findGap(traffic: TrafficCar[], car: CarState): number | null {
  for (let i = 0; i < traffic.length - 1; i++) {
    const a = traffic[i];
    const b = traffic[i + 1];
    if (a.slot !== b.slot) continue;
    const ds = (a.s + b.s) / 2 - car.s;
    const mid = (a.d + b.d) / 2;
    if (ds > -6 && ds < 25 + car.speed * 0.5 && Math.abs(mid - car.d) < 1.1) return mid;
  }
  return null;
}

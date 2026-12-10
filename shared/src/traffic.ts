// Traffic is its own little world, advanced in fixed ticks from a seed.
// It never looks at players, and it only uses exact arithmetic, so every client gets identical cars.
import { DT, LANE_W, laneCenter } from './constants.ts';
import type { Road } from './road.ts';

export interface TrafficKind {
  length: number;
  width: number;
}
/** sedan, suv, van, truck, bus */
export const TRAFFIC_KINDS: TrafficKind[] = [
  { length: 4.6, width: 1.75 },
  { length: 4.8, width: 1.85 },
  { length: 5.4, width: 1.9 },
  { length: 11, width: 2.15 },
  { length: 11.5, width: 2.15 },
];
export const isHeavy = (kind: number) => kind >= 3;

export interface TrafficCar {
  id: number;
  s: number;
  d: number;
  speed: number;
  kind: number;
  color: number;
  /** Heading relative to the road while changing lanes, radians (positive = right). */
  yaw: number;
  braking: boolean;
  /** -1 left blinker, 1 right, 0 off. */
  signal: number;
}

interface Vehicle extends TrafficCar {
  u: number; // position on the loop
  lane: number;
  target: number; // lane being moved to, or -1
  phase: number; // seconds spent in the current signal/move
  moving: boolean;
  factor: number; // personal cruising speed
  wait: number; // seconds until it next wants to change lanes
  brakeHold: number;
  rolls: number; // how many random numbers this vehicle has drawn
}

const SIGNAL_TIME = 1.7;
const MOVE_TIME = 2.5;
const MARGIN = 300; // traffic loops this far beyond both ends

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x27d4eb2d, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15) ^ c, 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth -1..1 wobble built from arithmetic only. */
function wave(x: number): number {
  const t = x - Math.floor(x);
  const k = t < 0.5 ? t * 2 : 2 - t * 2;
  return k * k * (3 - 2 * k) * 2 - 1;
}

/** Typical speed of a stretch, m/s: some sections crawl, others flow. */
export const sectionSpeed = (s: number) => 24 + 4.5 * wave(s / 3100 + 0.15) + 2 * wave(s / 1150 + 0.6);

export class TrafficSim {
  private cars: Vehicle[] = [];
  private tick = 0;
  private readonly loop: number;

  constructor(
    private readonly road: Road,
    readonly seed: number,
  ) {
    this.loop = road.length + MARGIN * 2;
    this.reset();
  }

  private random(v: Vehicle) {
    return hash(this.seed, v.id, ++v.rolls);
  }

  private reset() {
    this.tick = 0;
    this.cars = [];
    let id = 1;
    for (let lane = 0; lane < 5; lane++) {
      let u = hash(this.seed, lane, 7) * 60;
      while (u < this.loop - 60) {
        const s = u - MARGIN;
        const v = { id, rolls: 0 } as Vehicle;
        // denser where traffic is slow, with plenty of room to weave
        const gap = 46 + (sectionSpeed(s) - 18) * 4 + this.random(v) * 34 + (lane > 2 ? 40 : 0);
        u += gap;
        if (!this.laneExists(s, lane)) continue;
        const r = this.random(v);
        const rightSide = lane >= Math.floor(this.road.laneCount(s)) - 2;
        v.kind = rightSide && r < 0.2 ? (r < 0.14 ? 3 : 4) : r < 0.62 ? 0 : r < 0.86 ? 1 : 2;
        v.color = Math.floor(this.random(v) * 8);
        v.factor = (isHeavy(v.kind) ? 0.84 : 0.9 + this.random(v) * 0.2) * (1.05 - lane * 0.025);
        v.u = u;
        v.s = s;
        v.lane = lane;
        v.target = -1;
        v.phase = 0;
        v.moving = false;
        v.wait = 3 + this.random(v) * 35;
        v.brakeHold = 0;
        v.speed = sectionSpeed(s) * v.factor;
        v.d = laneCenter(lane);
        v.yaw = 0;
        v.signal = 0;
        v.braking = false;
        this.cars.push(v);
        id++;
      }
    }
  }

  private laneExists(s: number, lane: number) {
    return lane >= 0 && (lane < 3 || this.road.laneCount(s) >= lane + 0.85);
  }

  advanceTo(tick: number) {
    if (tick < this.tick) this.reset();
    while (this.tick < tick) this.update();
  }

  /** Distance from a to b going forward round the loop, in (-loop/2, loop/2]. */
  private ahead(a: number, b: number) {
    let d = b - a;
    if (d > this.loop / 2) d -= this.loop;
    else if (d <= -this.loop / 2) d += this.loop;
    return d;
  }

  private update() {
    this.tick++;
    const time = this.tick * DT;
    // a vehicle changing lanes occupies both lanes
    const lanes: Vehicle[][] = [[], [], [], [], [], []];
    for (const v of this.cars) {
      lanes[v.lane].push(v);
      if (v.target >= 0) lanes[v.target].push(v);
    }
    for (const list of lanes) list.sort((a, b) => a.u - b.u || a.id - b.id);

    // slow down for whoever is in front
    const limit = new Map<Vehicle, number>();
    for (const list of lanes) {
      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        const lead = list[(i + 1) % list.length];
        if (lead === v) continue;
        const dist = this.ahead(v.u, lead.u);
        if (dist < 0) continue;
        const gap = dist - (TRAFFIC_KINDS[v.kind].length + TRAFFIC_KINDS[lead.kind].length) / 2;
        const safe = 7 + v.speed * 0.8;
        if (gap > safe * 2) continue;
        const speed = Math.max(0, lead.speed + (gap - safe) * 0.35);
        limit.set(v, Math.min(limit.get(v) ?? 99, speed));
      }
    }

    for (const v of this.cars) {
      const cruise = sectionSpeed(v.s) * v.factor * (1 + 0.07 * wave(time / (9 + (v.id % 11)) + v.id * 0.137));
      const held = limit.get(v) ?? 99;
      const merging = v.lane > 0 && !this.laneExists(v.s + 90, v.lane);
      const want = Math.min(cruise, held, merging ? cruise * 0.75 : 99);
      const accel = Math.max(-7, Math.min(2.2, (want - v.speed) * 0.9));
      v.speed = Math.max(3, v.speed + accel * DT);
      v.brakeHold = accel < -0.9 ? 0.5 : Math.max(0, v.brakeHold - DT);
      v.braking = v.brakeHold > 0;
      v.u += v.speed * DT;
      if (v.u >= this.loop) {
        v.u -= this.loop;
        this.maybeUseRamp(v);
      }
      v.s = v.u - MARGIN;
      this.changeLanes(v, lanes, merging, held < cruise * 0.92);
    }
  }

  /** Some vehicles come back in from an on-ramp rather than the top of the road. */
  private maybeUseRamp(v: Vehicle) {
    const ramps = this.road.ramps;
    if (!ramps.length || v.target >= 0 || this.random(v) > 0.45) return;
    const s = ramps[Math.floor(this.random(v) * ramps.length)];
    const shoulder = Math.floor(this.road.laneCount(s) + 0.15);
    if (shoulder > 5) return;
    v.u = s + MARGIN;
    v.lane = shoulder;
    v.wait = 0;
    v.speed = sectionSpeed(s) * 0.8;
    v.d = laneCenter(shoulder);
  }

  private safe(v: Vehicle, list: Vehicle[], urgent: boolean) {
    for (const o of list) {
      if (o === v) continue;
      const dist = this.ahead(v.u, o.u);
      const gap = Math.abs(dist) - (TRAFFIC_KINDS[v.kind].length + TRAFFIC_KINDS[o.kind].length) / 2;
      const closing = dist < 0 ? o.speed - v.speed : v.speed - o.speed;
      const need = (urgent ? 3 : 9) + (urgent ? 0.2 : 0.4) * v.speed + Math.max(0, closing) * 3;
      if (gap < need) return false;
    }
    return true;
  }

  private changeLanes(v: Vehicle, lanes: Vehicle[][], merging: boolean, blocked: boolean) {
    if (v.target >= 0) {
      v.phase += DT;
      if (!v.moving) {
        if (v.phase < SIGNAL_TIME) return;
        if (!this.safe(v, lanes[v.target], merging)) return this.cancel(v, 2);
        v.moving = true;
        v.phase = 0;
      }
      const k = Math.min(1, v.phase / MOVE_TIME);
      const from = laneCenter(v.lane);
      const span = (v.target - v.lane) * LANE_W;
      v.d = from + span * k * k * (3 - 2 * k);
      v.yaw = (span * 6 * k * (1 - k)) / MOVE_TIME / Math.max(v.speed, 8);
      if (k === 1) {
        v.lane = v.target;
        this.cancel(v, 15 + this.random(v) * 25);
      }
      return;
    }

    v.wait -= DT;
    // stuck behind someone slower: think about passing sooner
    if (blocked && v.wait > 6 && v.id % 3 === 0) v.wait = 1 + this.random(v) * 4;
    if (merging && v.wait > 0.5) v.wait = 0.5;
    if (v.wait > 0) return;

    const count = Math.floor(this.road.laneCount(v.s) + 0.15);
    let dir = this.random(v) < 0.5 ? -1 : 1;
    if (merging || v.lane >= count || blocked) dir = -1;
    else if (isHeavy(v.kind)) dir = v.lane < count - 2 ? 1 : this.random(v) < 0.3 ? dir : 1;
    let target = v.lane + dir;
    if (!merging && (target < 0 || !this.laneExists(v.s + 150, target) || target >= count)) target = v.lane - dir;
    const allowed =
      target >= 0 &&
      this.laneExists(v.s + 60, target) &&
      (target < count || merging) &&
      (!isHeavy(v.kind) || target >= count - 2 || v.lane < target);
    if (!allowed || !this.safe(v, lanes[target], merging)) {
      v.wait = merging ? 0.3 : 2 + this.random(v) * 5;
      return;
    }
    v.target = target;
    v.signal = target < v.lane ? -1 : 1;
    v.phase = 0;
    v.moving = false;
    lanes[target].push(v); // claim the space so nobody else takes it this tick
  }

  private cancel(v: Vehicle, wait: number) {
    v.target = -1;
    v.signal = 0;
    v.moving = false;
    v.yaw = 0;
    v.d = laneCenter(v.lane);
    v.wait = wait;
  }

  /** Vehicles with s in [from, to] right now. */
  near(from: number, to: number): TrafficCar[] {
    return this.cars.filter((v) => v.s >= from && v.s <= to);
  }
}

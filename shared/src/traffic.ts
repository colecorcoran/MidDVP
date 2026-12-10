// Placeholder traffic: a pure function of (seed, time), so it never needs syncing.
import { laneCenter } from './constants.ts';

export const TRAFFIC_SPEED = 25; // m/s, about 90 km/h
const SLOT = 68;

export interface TrafficKind {
  length: number;
  width: number;
}
/** sedan, suv, van, truck */
export const TRAFFIC_KINDS: TrafficKind[] = [
  { length: 4.6, width: 1.8 },
  { length: 4.8, width: 1.9 },
  { length: 5.4, width: 1.95 },
  { length: 11, width: 2.1 },
];

export interface TrafficCar {
  id: number;
  /** Cars sharing a slot drive side by side. */
  slot: number;
  s: number;
  d: number;
  kind: number;
  color: number;
}

function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x27d4eb2d, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15) ^ c, 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** All traffic with s in [from, to] at the given time. Traffic loops around the road. */
export function trafficInRange(
  seed: number,
  time: number,
  from: number,
  to: number,
  roadLength: number,
): TrafficCar[] {
  const slots = Math.ceil((roadLength + 600) / SLOT);
  const loop = slots * SLOT;
  const shift = time * TRAFFIC_SPEED;
  const out: TrafficCar[] = [];
  for (let n = Math.floor((from - shift) / SLOT) - 1; n <= Math.ceil((to - shift) / SLOT) + 1; n++) {
    const k = ((n % slots) + slots) % slots;
    // keep the start line clear
    const home = k * SLOT;
    if (home < 150 || home > loop - 60) continue;
    const roll = hash(seed, k, 1);
    if (roll < 0.12) continue;
    const pair = roll > 0.56;
    const first = Math.floor(hash(seed, k, 2) * (pair ? 2 : 3));
    const jitter = (hash(seed, k, 3) - 0.5) * 10;
    for (let j = 0; j < (pair ? 2 : 1); j++) {
      const lane = first + j;
      const r = hash(seed, k, 10 + j);
      const kind = r < 0.5 ? 0 : r < 0.76 ? 1 : r < 0.91 ? 2 : 3;
      const s = n * SLOT + shift + jitter + (pair ? (hash(seed, k, 20 + j) - 0.5) * 2 : 0);
      if (s < from || s > to) continue;
      // pairs lean apart slightly, leaving a gap worth threading
      const lean = pair ? (j === 0 ? -0.22 : 0.22) : (hash(seed, k, 30) - 0.5) * 0.3;
      out.push({
        id: k * 4 + j + 1,
        slot: k + 1,
        s,
        d: laneCenter(lane) + lean,
        kind,
        color: Math.floor(hash(seed, k, 40 + j) * 8),
      });
    }
  }
  return out;
}

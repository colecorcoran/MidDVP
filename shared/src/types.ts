// Everything here is plain JSON so it can be sent over the network unchanged.

/** One player's controls for one tick. */
export interface InputFrame {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 left .. 1 right
  nitro: boolean;
  reset: boolean;
}

export interface CarState {
  id: string;
  s: number;
  d: number;
  speed: number;
  /** Sideways velocity in road coordinates, m/s. */
  latV: number;
  nitro: number; // 0..1
  boosting: boolean;
  /** Boost ramps in and out, 0..1. */
  boost: number;
  slipstream: boolean;
  /** Splits and near misses in a row, and the cash riding on them. */
  chain: number;
  chainTimer: number;
  chainCash: number;
  bestChain: number;
  cash: number;
  splits: number;
  hits: number;
  /** While positive the car cannot be hit again. */
  hitTimer: number;
  crashTimer: number;
  crashSpeed: number;
  /** Held still after a respawn. */
  freezeTimer: number;
  /** Ghosting may stretch this long until the way ahead is clear. */
  graceTimer: number;
  /** Traffic already rewarded, so one pass pays once. */
  used: number[];
  /** In last place: nitro fills a little faster. */
  underdog: boolean;
  time: number;
  topSpeed: number;
  finished: boolean;
}

export type SimEventType = 'split' | 'nearmiss' | 'hit' | 'crash' | 'scrape' | 'boost' | 'bank' | 'lost' | 'respawn' | 'finish';

export interface SimEvent {
  type: SimEventType;
  carId: string;
  value: number;
  /** For near misses: -1 passed on the left, 1 on the right. */
  side?: number;
}

export interface GameState {
  tick: number;
  seed: number;
  cars: Record<string, CarState>;
  /** Events raised during the latest tick only. */
  events: SimEvent[];
}

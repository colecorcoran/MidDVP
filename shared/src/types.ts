// Everything here is plain JSON so it can be sent over the network unchanged.

/** One player's controls for one tick. */
export interface InputFrame {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 left .. 1 right
  nitro: boolean;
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
  splitting: boolean;
  /** Traffic pair already rewarded, so one gap pays once. */
  lastSplitId: number;
  combo: number;
  comboTimer: number;
  score: number;
  splits: number;
  hits: number;
  /** While positive the car cannot be hit again. */
  hitTimer: number;
  lastNearId: number;
  time: number;
  topSpeed: number;
  bestChain: number;
  cash: number;
  finished: boolean;
}

export type SimEventType = 'split' | 'nearmiss' | 'hit' | 'scrape' | 'boost' | 'finish';

export interface SimEvent {
  type: SimEventType;
  carId: string;
  value: number;
}

export interface GameState {
  tick: number;
  seed: number;
  cars: Record<string, CarState>;
  /** Events raised during the latest tick only. */
  events: SimEvent[];
}

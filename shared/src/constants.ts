export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const LANE_W = 3.8;
/** Lateral position of the left (median side) lane edge. Positive d is to the driver's right. */
export const LEFT_EDGE = -1.5 * LANE_W;
export const SHOULDER_L = 0.9;
export const SHOULDER_R = 2.0;

export const PLAYER_LENGTH = 4.4;
export const PLAYER_WIDTH = 1.56; // collision width, a bit forgiving

export const MAX_SPEED = 62; // m/s, about 223 km/h
export const BOOST_SPEED = 87; // m/s, about 313 km/h
export const NITRO_MIN = 0.25;

export const laneCenter = (lane: number) => LEFT_EDGE + (lane + 0.5) * LANE_W;

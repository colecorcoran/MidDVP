export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const LANE_W = 4.1;
/** Lateral position of the left (median side) lane edge. Positive d is to the driver's right. */
export const LEFT_EDGE = -1.5 * LANE_W;
export const SHOULDER_L = 0.9;
export const SHOULDER_R = 2.0;

export const PLAYER_LENGTH = 4.4;
export const PLAYER_WIDTH = 1.56; // collision width, a bit forgiving

export const CRUISE_SPEED = 44.4; // m/s, about 160 km/h: quick up to here, gentle after
export const MAX_SPEED = 55.6; // m/s, about 200 km/h
export const BOOST_SPEED = 78; // m/s, about 280 km/h
/** A full tank lasts this long when held. */
export const NITRO_SECONDS = 7;

export const laneCenter = (lane: number) => LEFT_EDGE + (lane + 0.5) * LANE_W;

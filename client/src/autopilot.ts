// Drives by itself: used for the title screen demo link (?demo) and for testing.
import { DT, laneCenter, trafficInRange, type CarState, type GameState, type InputFrame, type Road } from '@middvp/shared';

export function autopilot(state: GameState, car: CarState, road: Road): InputFrame {
  const ahead = trafficInRange(state.seed, state.tick * DT, car.s + 3, car.s + 100, road.length);
  const first = ahead.sort((a, b) => a.s - b.s)[0];
  let target = car.d;
  if (first) {
    const mate = ahead.find((t) => t !== first && t.slot === first.slot);
    if (mate) target = (first.d + mate.d) / 2;
    else {
      const free = [0, 1, 2].map(laneCenter).filter((x) => ahead.every((t) => Math.abs(t.d - x) > 2.2));
      free.sort((a, b) => Math.abs(a - car.d) - Math.abs(b - car.d));
      target = free[0] ?? laneCenter(2) + 3.8;
    }
  }
  const steer = Math.max(-1, Math.min(1, (target - car.d) * 0.7 - car.latV * 0.08));
  return { throttle: 1, brake: 0, steer, nitro: car.nitro > 0.05 };
}

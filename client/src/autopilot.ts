// Drives by itself: used for the title screen demo link (?demo) and for testing.
import { laneCenter, type TrafficSim, type CarState, type GameState, type InputFrame, type Road } from '@middvp/shared';

export function autopilot(_state: GameState, car: CarState, _road: Road, traffic: TrafficSim): InputFrame {
  const ahead = traffic.near(car.s + 3, car.s + 100).sort((a, b) => a.s - b.s);
  // prefer threading a lane line next to the nearest cars, else the emptiest lane
  const clear = (x: number, room: number) => ahead.every((t) => Math.abs(t.d - x) > room);
  const lines = [laneCenter(0) + 2.05, laneCenter(1) + 2.05].filter((x) => clear(x, 1.8));
  const free = [0, 1, 2, 3].map(laneCenter).filter((x) => clear(x, 2.2));
  const options = lines.length ? lines : free;
  options.sort((a, b) => Math.abs(a - car.d) - Math.abs(b - car.d));
  const target = options[0] ?? laneCenter(3);
  const steer = Math.max(-1, Math.min(1, (target - car.d) * 0.7 - car.latV * 0.08));
  return { throttle: 1, brake: 0, steer, nitro: car.nitro > 0.05, reset: false };
}

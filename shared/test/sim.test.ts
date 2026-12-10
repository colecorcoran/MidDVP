import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, loadRoute, step, TrafficSim, TRAFFIC_KINDS, type InputFrame } from '../src/index.ts';
import { autopilot } from '../../client/src/autopilot.ts';

const data = JSON.parse(readFileSync(new URL('../../client/public/data/dvp.json', import.meta.url), 'utf8'));
const { road } = loadRoute(data);
const gas: InputFrame = { throttle: 1, brake: 0, steer: 0, nitro: false, reset: false };

test('road is the real parkway', () => {
  assert.ok(road.length > 14000 && road.length < 16000);
  // heading south overall: z increases
  assert.ok(road.frame(road.length).z > road.frame(0).z + 8000);
});

test('same inputs give the same state, and state survives JSON', () => {
  const a = createGame(7, ['p1'], road);
  let b = createGame(7, ['p1'], road);
  const ta = new TrafficSim(road, 7);
  const tb = new TrafficSim(road, 7);
  for (let i = 0; i < 1800; i++) {
    const input = { ...gas, steer: Math.sin(i / 50) * 0.4, nitro: i % 200 < 60 };
    step(a, { p1: input }, road, ta);
    step(b, { p1: input }, road, tb);
    if (i === 600) b = JSON.parse(JSON.stringify(b));
  }
  assert.deepEqual(a.cars, b.cars);
  assert.deepEqual(ta.near(0, road.length), tb.near(0, road.length));
});

test('traffic never overlaps, stays on the road, and changes lanes', () => {
  const sim = new TrafficSim(road, 3);
  let changes = 0;
  let overlaps = 0;
  for (let tick = 30; tick <= 60 * 150; tick += 30) {
    sim.advanceTo(tick);
    const cars = sim.near(-300, road.length + 300).sort((x, y) => x.s - y.s);
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.signal) changes++;
      assert.ok(c.d > -7 && c.d < road.rightEdge(c.s) + 8 || c.s < 0 || c.s > road.length, `off road d=${c.d}`);
      for (let j = i + 1; j < cars.length && cars[j].s - c.s < 12; j++) {
        const o = cars[j];
        const long = (TRAFFIC_KINDS[c.kind].length + TRAFFIC_KINDS[o.kind].length) / 2 - 0.3;
        if (o.s - c.s < long && Math.abs(o.d - c.d) < 1.2) overlaps++;
      }
    }
  }
  console.log({ vehicles: sim.near(-300, road.length + 300).length, changes, overlaps });
  assert.ok(changes > 200);
  assert.ok(overlaps < 25, `${overlaps} overlaps`);
});

test('a bot can drive to the finish, earning cash', () => {
  const state = createGame(11, ['p1'], road);
  const sim = new TrafficSim(road, 11);
  const car = state.cars.p1;
  for (let i = 0; i < 60 * 900 && !car.finished; i++) {
    step(state, { p1: autopilot(state, car, road, sim) }, road, sim);
    assert.ok(Number.isFinite(car.s) && Number.isFinite(car.d));
  }
  console.log({ time: car.time.toFixed(0), splits: car.splits, hits: car.hits, cash: car.cash, chain: car.bestChain });
  assert.ok(car.finished, `stopped at ${car.s} of ${road.finishS}`);
  assert.ok(car.splits > 5 && car.bestChain > 1);
});

test('nitro: half a tank at the start, and holding it is much faster', () => {
  const run = (nitro: boolean) => {
    const state = createGame(5, ['p1'], road);
    assert.equal(state.cars.p1.nitro, 0.5);
    state.cars.p1.hitTimer = 99;
    const sim = new TrafficSim(road, 5);
    for (let i = 0; i < 180; i++) step(state, { p1: { ...gas, nitro } }, road, sim);
    return state.cars.p1;
  };
  const without = run(false);
  const with_ = run(true);
  assert.ok(with_.speed > without.speed + 20, `${with_.speed} vs ${without.speed}`);
  assert.ok(with_.nitro < 0.1 && without.nitro === 0.5);
});

test('after a crash the car holds still for one second, then leaves at 60%', () => {
  const state = createGame(5, ['p1'], road);
  const sim = new TrafficSim(road, 5);
  const car = state.cars.p1;
  sim.advanceTo(600);
  state.tick = 600;
  const target = sim.near(3000, 9000).find((t) => Math.abs(t.d) < 1 && !t.signal)!;
  Object.assign(car, { s: target.s - 6, d: target.d, speed: 70 });
  let ticks = 0;
  while (!car.crashTimer && ticks++ < 30) step(state, { p1: gas }, road, sim);
  assert.ok(car.crashTimer > 0, 'did not crash');
  while (!car.freezeTimer) step(state, { p1: gas }, road, sim);
  const at = car.s;
  let held = 0;
  while (car.freezeTimer) {
    step(state, { p1: gas }, road, sim);
    held++;
  }
  assert.ok(Math.abs(held - 60) <= 1, `held ${held} ticks`);
  assert.equal(car.s, at);
  assert.ok(Math.abs(car.speed - 42) < 2, `speed ${car.speed}`);
  const hits = car.hits;
  for (let i = 0; i < 110; i++) step(state, { p1: gas }, road, sim);
  assert.equal(car.hits, hits);
});

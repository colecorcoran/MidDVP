import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DT, Road, createGame, finishLine, step, trafficInRange, TRAFFIC_KINDS, PLAYER_WIDTH, type InputFrame } from '../src/index.ts';

const data = JSON.parse(readFileSync(new URL('../../client/public/data/dvp.json', import.meta.url), 'utf8'));
const road = new Road(data.north, data.spacing);
const gas: InputFrame = { throttle: 1, brake: 0, steer: 0, nitro: false };

test('road is the real parkway', () => {
  assert.ok(road.length > 14000 && road.length < 16000);
  // heading north overall: z decreases
  assert.ok(road.frame(road.length).z < road.frame(0).z - 8000);
});

test('same inputs give the same state, and state survives JSON', () => {
  const a = createGame(7, ['p1']);
  let b = createGame(7, ['p1']);
  for (let i = 0; i < 1200; i++) {
    const input = { ...gas, steer: Math.sin(i / 50), nitro: i % 200 === 0 };
    step(a, { p1: input }, road);
    step(b, { p1: input }, road);
    if (i === 600) b = JSON.parse(JSON.stringify(b));
  }
  assert.deepEqual(a.cars, b.cars);
});

test('side-by-side pairs leave a gap the player fits through', () => {
  const cars = trafficInRange(3, 0, 0, 8000, road.length);
  let pairs = 0;
  for (let i = 0; i < cars.length - 1; i++) {
    const [a, b] = [cars[i], cars[i + 1]];
    if (a.slot !== b.slot) continue;
    pairs++;
    const clear = b.d - a.d - (TRAFFIC_KINDS[a.kind].width + TRAFFIC_KINDS[b.kind].width) / 2;
    assert.ok(clear > PLAYER_WIDTH + 0.3, `gap ${clear}`);
  }
  assert.ok(pairs > 40);
});

test('a bot can drive to the finish, splitting and boosting on the way', () => {
  const state = createGame(11, ['p1']);
  const car = state.cars.p1;
  let target = car.d;
  for (let i = 0; i < 60 * 900 && !car.finished; i++) {
    // aim for the next gap, otherwise the emptiest lane
    const ahead = trafficInRange(state.seed, state.tick * DT, car.s + 4, car.s + 70, road.length);
    const pair = ahead.find((t, k) => ahead[k + 1]?.slot === t.slot);
    if (pair) target = (pair.d + ahead[ahead.indexOf(pair) + 1].d) / 2;
    else if (ahead.some((t) => Math.abs(t.d - target) < 2)) target = 7.6;
    const steer = Math.max(-1, Math.min(1, (target - car.d) * 0.8));
    step(state, { p1: { ...gas, steer, nitro: true } }, road);
    assert.ok(Number.isFinite(car.s) && Number.isFinite(car.d));
  }
  console.log({ time: car.time.toFixed(0), splits: car.splits, hits: car.hits, score: Math.round(car.score) });
  assert.ok(car.finished, `stopped at ${car.s} of ${finishLine(road)}`);
  assert.ok(car.splits > 5);
});

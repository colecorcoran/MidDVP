// Turn raw OpenStreetMap + elevation data into the compact file the game loads.
// Output: client/public/data/dvp.json
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { overpass } from './overpass.mjs';

const read = async (n) => JSON.parse(await readFile(new URL(`./.cache/${n}.json`, import.meta.url), 'utf8'));
const roads = await read('roads');
const junctions = await read('junctions');

// ---------- projection: local metres, x = east, z = south ----------
const LAT0 = 43.705;
const LON0 = -79.35;
const MLAT = 111_132;
const MLON = 111_320 * Math.cos((LAT0 * Math.PI) / 180);
const project = (p) => [(p.lon - LON0) * MLON, -(p.lat - LAT0) * MLAT];
const unproject = ([x, z]) => ({ lat: LAT0 - z / MLAT, lon: LON0 + x / MLON });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r1 = (v) => Math.round(v * 10) / 10;

// ---------- chain the two carriageways ----------
const dvp = roads.elements.filter((w) => w.tags?.name === 'Don Valley Parkway' && w.tags.oneway === 'yes');

function chains() {
  const byStart = new Map(dvp.map((w) => [w.nodes[0], w]));
  const ends = new Set(dvp.map((w) => w.nodes.at(-1)));
  const out = [];
  for (const head of dvp.filter((w) => !ends.has(w.nodes[0]))) {
    const pts = [];
    const nodes = [];
    for (let w = head, seen = new Set(); w && !seen.has(w.id); w = byStart.get(w.nodes.at(-1))) {
      seen.add(w.id);
      const lanes = Number(w.tags.lanes) || 3;
      w.geometry.forEach((g, i) => {
        if (pts.length && i === 0) return;
        pts.push([...project(g), lanes]);
        nodes.push(w.nodes[i]);
      });
    }
    const length = pts.reduce((s, p, i) => (i ? s + dist(p, pts[i - 1]) : 0), 0);
    out.push({ pts, nodes, length });
  }
  return out.sort((a, b) => b.length - a.length);
}

const all = chains();
const north = all.find((c) => c.pts.at(-1)[1] < c.pts[0][1]);
const south = all.find((c) => c.pts.at(-1)[1] > c.pts[0][1]);
// The player drives southbound; northbound is the oncoming side.
if (!north || !south) throw new Error('Could not find both carriageways');
console.log('northbound', Math.round(north.length), 'm, southbound', Math.round(south.length), 'm');

// ---------- resample evenly and smooth ----------
function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = dist(a, b);
    let t = step - carry;
    while (t <= len) {
      const k = t / len;
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, b[2]]);
      t += step;
    }
    carry = (carry + len) % step;
  }
  return out;
}

function smooth(values, radius, passes = 2) {
  let v = values.slice();
  for (let p = 0; p < passes; p++) {
    v = v.map((_, i) => {
      const r = Math.min(radius, i, v.length - 1 - i);
      let sum = 0;
      for (let j = i - r; j <= i + r; j++) sum += v[j];
      return sum / (2 * r + 1);
    });
  }
  return v;
}

const SPACING = 5;
function carriageway(chain) {
  const pts = resample(chain.pts, SPACING);
  const x = smooth(pts.map((p) => p[0]), 4);
  const z = smooth(pts.map((p) => p[1]), 4);
  const lanes = smooth(pts.map((p) => Math.min(5, Math.max(3, p[2]))), 12);
  return pts.map((_, i) => ({ x: x[i], z: z[i], lanes: lanes[i] }));
}
const nb = carriageway(south); // the road being raced
const sb = carriageway(north); // oncoming

// ---------- elevation (public "terrarium" terrain tiles) ----------
const ZOOM = 14;
const tiles = new Map();
async function tile(tx, ty) {
  const key = `${tx}-${ty}`;
  if (!tiles.has(key)) {
    const file = new URL(`./.cache/dem-${key}.png`, import.meta.url);
    let buf;
    try {
      buf = await readFile(file);
    } catch {
      const res = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${tx}/${ty}.png`);
      if (!res.ok) throw new Error(`terrain tile ${key}: HTTP ${res.status}`);
      buf = Buffer.from(await res.arrayBuffer());
      await writeFile(file, buf);
    }
    tiles.set(key, PNG.sync.read(buf));
  }
  return tiles.get(key);
}
async function elevation(p) {
  const { lat, lon } = unproject(p);
  const n = 2 ** ZOOM;
  const fx = ((lon + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const png = await tile(Math.floor(fx), Math.floor(fy));
  const i = (Math.floor((fy % 1) * 256) * 256 + Math.floor((fx % 1) * 256)) * 4;
  return png.data[i] * 256 + png.data[i + 1] + png.data[i + 2] / 256 - 32768;
}

async function profile(way) {
  const raw = [];
  for (const p of way) raw.push(await elevation([p.x, p.z]));
  return smooth(raw, 30, 3);
}
const nbY = await profile(nb);
const base = Math.min(...nbY);
nb.forEach((p, i) => (p.y = nbY[i] - base));

// Nearest northbound sample (used to place everything relative to the road).
const grid = new Map();
const cell = (x, z) => `${Math.floor(x / 100)},${Math.floor(z / 100)}`;
nb.forEach((p, i) => {
  const k = cell(p.x, p.z);
  if (!grid.has(k)) grid.set(k, []);
  grid.get(k).push(i);
});
function nearest(x, z, reach = 4) {
  let best = { i: -1, d: Infinity };
  for (let a = -reach; a <= reach; a++)
    for (let b = -reach; b <= reach; b++)
      for (const i of grid.get(cell(x + a * 100, z + b * 100)) ?? []) {
        const d = Math.hypot(nb[i].x - x, nb[i].z - z);
        if (d < best.d) best = { i, d };
      }
  return best;
}
// The two directions sit side by side, so the southbound lanes share northbound heights.
const sbRaw = await profile(sb);
sb.forEach((p, i) => {
  const n = nearest(p.x, p.z);
  p.y = n.d < 60 ? nb[n.i].y : sbRaw[i] - base;
});
// Keep the southbound lanes clear of the northbound ones (the game's lanes are a bit wide).
const MIN_GAP = 16;
const push = sb.map((p) => {
  const n = nearest(p.x, p.z);
  if (n.d > 45) return [0, 0];
  const a = nb[Math.max(0, n.i - 1)];
  const b = nb[Math.min(nb.length - 1, n.i + 1)];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const rx = -(b.z - a.z) / len;
  const rz = (b.x - a.x) / len;
  const off = (p.x - nb[n.i].x) * rx + (p.z - nb[n.i].z) * rz;
  const k = off > -MIN_GAP ? -MIN_GAP - off : 0;
  return [rx * k, rz * k];
});
const pushX = smooth(push.map((v) => v[0]), 8);
const pushZ = smooth(push.map((v) => v[1]), 8);
sb.forEach((p, i) => {
  p.x += pushX[i];
  p.z += pushZ[i];
});
const sbYs = smooth(sb.map((p) => p.y), 6);
sb.forEach((p, i) => (p.y = sbYs[i]));

// ---------- terrain strip: heights sideways from the road every 20 m ----------
const OFFSETS = [-320, -220, -150, -100, -65, -42, -28, 28, 42, 65, 100, 150, 220, 320];
const terrain = [];
for (let i = 0; i < nb.length; i += 4) {
  const a = nb[Math.max(0, i - 1)];
  const b = nb[Math.min(nb.length - 1, i + 1)];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const rx = -(b.z - a.z) / len;
  const rz = (b.x - a.x) / len;
  const row = [];
  for (const o of OFFSETS) {
    const x = nb[i].x + rx * o;
    const z = nb[i].z + rz * o;
    const near = nearest(x, z);
    const road = near.i < 0 ? nb[i] : nb[near.i];
    // flat verge beside both carriageways, then the real valley walls
    const limit = Math.max(0, Math.min(near.d, 400) - (o < 0 ? 55 : 30)) * 0.55;
    const h = (await elevation([x, z])) - base;
    row.push(r1(Math.max(road.y - limit, Math.min(road.y + limit, h)) - nb[i].y));
  }
  terrain.push(row);
}

// ---------- things around the road ----------
const line = nb.filter((_, i) => i % 40 === 0).map((p) => unproject([p.x, p.z]));
const around = (m) => `(around:${m},${line.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(',')})`;

const bridgesRaw = await overpass('bridges', `[out:json][timeout:120];
  (way["bridge"]["highway"]${around(60)}; way["bridge"]["railway"]${around(60)};);
  out body geom;`);
const buildingsRaw = await overpass('buildings', `[out:json][timeout:180];
  way["building"]${around(230)};
  out tags bb;`);
const riverRaw = await overpass('river', `[out:json][timeout:90];
  way["waterway"="river"]["name"="Don River"](43.64,-79.40,43.775,-79.30);
  out body geom;`);

// Where do bridges cross over the northbound lanes?
function crossing(a, b, c, d) {
  const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
  if (!den) return null;
  const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
  const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}
const bridges = [];
for (const w of bridgesRaw.elements) {
  if (w.tags.name === 'Don Valley Parkway') continue;
  const g = w.geometry.map(project);
  for (let i = 1; i < g.length; i++) {
    for (let j = 1; j < nb.length; j++) {
      if (Math.abs(nb[j].x - g[i][0]) > 600 || Math.abs(nb[j].z - g[i][1]) > 600) continue;
      const t = crossing([nb[j - 1].x, nb[j - 1].z], [nb[j].x, nb[j].z], g[i - 1], g[i]);
      if (t === null) continue;
      const rdx = nb[j].x - nb[j - 1].x;
      const rdz = nb[j].z - nb[j - 1].z;
      const bdx = g[i][0] - g[i - 1][0];
      const bdz = g[i][1] - g[i - 1][1];
      // angle of the bridge deck measured from the road's right-hand side
      let angle = Math.atan2(bdx * rdx + bdz * rdz, bdx * -rdz + bdz * rdx);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      const name = w.tags.name ?? '';
      bridges.push({
        s: r1((j - 1 + t) * SPACING),
        angle: Math.round(angle * 100) / 100,
        width: w.tags.railway ? 7 : Math.min(30, Math.max(8, (Number(w.tags.lanes) || 2) * 3.7)),
        name,
        kind: /Bloor|Danforth|Prince Edward/.test(name) ? 'viaduct' : w.tags.railway ? 'rail' : 'road',
      });
    }
  }
}
bridges.sort((a, b) => a.s - b.s);
const merged = [];
for (const b of bridges) {
  const last = merged.at(-1);
  if (last && b.s - last.s < 24) {
    last.width = Math.min(40, last.width + b.s - last.s);
    if (b.kind === 'viaduct') Object.assign(last, { kind: 'viaduct', name: b.name });
  } else if (!(Math.abs(b.angle) > 1.0)) merged.push({ ...b });
}

const buildings = [];
for (const w of buildingsRaw.elements) {
  const b = w.bounds;
  const [x, z] = project({ lat: (b.minlat + b.maxlat) / 2, lon: (b.minlon + b.maxlon) / 2 });
  const n = nearest(x, z);
  if (n.i < 0 || n.d < 55) continue;
  const w1 = (w.bounds.maxlon - w.bounds.minlon) * MLON;
  const d1 = (w.bounds.maxlat - w.bounds.minlat) * MLAT;
  if (w1 * d1 < 120) continue;
  const t = w.tags;
  const tall = /apartments|office|commercial|hotel/.test(t.building);
  const h = Number.parseFloat(t.height) || Number(t['building:levels']) * 3.2 || (tall ? 28 : w1 * d1 > 1500 ? 10 : 6);
  const ground = (await elevation([x, z])) - base;
  buildings.push([r1(x), r1(ground), r1(z), r1(Math.min(60, w1)), r1(Math.min(60, d1)), r1(Math.min(180, h))]);
}
// Mostly keep the ones you can actually notice from the road.
buildings.sort((a, b) => b[5] * b[3] * b[4] - a[5] * a[3] * a[4]);
buildings.length = Math.min(buildings.length, 1800);

const river = riverRaw.elements.map((w) =>
  w.geometry.map(project).filter(([x, z]) => nearest(x, z, 3).d < 300),
);
const riverOut = [];
for (const part of river) {
  const pts = [];
  for (const [x, z] of part) pts.push([r1(x), r1((await elevation([x, z])) - base), r1(z)]);
  if (pts.length > 1) riverOut.push(pts);
}

// ---------- exit signs ----------
const jById = new Map(junctions.elements.map((n) => [n.id, n]));
const links = roads.elements.filter((w) => w.tags?.highway === 'motorway_link');
const exits = [];
south.nodes.forEach((id) => {
  const j = jById.get(id);
  if (!j) return;
  const link = links.find((w) => w.nodes[0] === id);
  const t = link?.tags ?? {};
  const street = t['destination:street'];
  const dest = /Richmond/.test(street ?? '') ? street : (t.destination ?? street ?? t.name);
  if (!dest) return;
  const s = nearest(...project(j)).i * SPACING;
  if (exits.length && s - exits.at(-1).s < 150) return;
  exits.push({ s, ref: j.tags.ref ?? '', name: dest.split(';').slice(0, 2).join(' / ') });
});

// ---------- on-ramps, finish and start ----------
const rampsOnto = (chain, way) => {
  const index = new Set(chain.nodes);
  return links
    .filter((w) => index.has(w.nodes.at(-1)))
    .map((w) => {
      const g = project(w.geometry.at(-1));
      let best = 0;
      way.forEach((p, i) => {
        if (dist([p.x, p.z], g) < dist([way[best].x, way[best].z], g)) best = i;
      });
      return best * SPACING;
    })
    .sort((a, b) => a - b);
};
const ramps = rampsOnto(south, nb);
const oncomingRamps = rampsOnto(north, sb);
const richmond = exits.find((e) => /Richmond/.test(e.name));
if (!richmond) throw new Error('Richmond Street exit not found');
// start just after the Highway 401 traffic has merged in
const merge = ramps.filter((s) => s < 1300).at(-1) ?? 300;
const startS = Math.round(merge + 120);
const finishS = richmond.s;
console.log('ramps', ramps.join(' '));
console.log('start', startS, 'finish', finishS, richmond.name);

const pack = (way) => way.flatMap((p) => [r1(p.x), r1(p.y), r1(p.z), Math.round(p.lanes * 100) / 100]);
const out = {
  credit: 'Map data © OpenStreetMap contributors (ODbL). Terrain: AWS Terrain Tiles.',
  spacing: SPACING,
  road: pack(nb),
  oncoming: pack(sb),
  startS,
  finishS,
  ramps,
  oncomingRamps,
  terrain: { every: 4, offsets: OFFSETS, rows: terrain },
  bridges: merged,
  buildings,
  river: riverOut,
  exits,
  landmarks: { cnTower: project({ lat: 43.6426, lon: -79.3871 }).map(r1), downtown: project({ lat: 43.649, lon: -79.381 }).map(r1) },
};
await mkdir(new URL('../client/public/data/', import.meta.url), { recursive: true });
await writeFile(new URL('../client/public/data/dvp.json', import.meta.url), JSON.stringify(out));
console.log('length', ((nb.length - 1) * SPACING) / 1000, 'km');
console.log('bridges', merged.length, merged.filter((b) => b.kind === 'viaduct').map((b) => b.name));
console.log('buildings', buildings.length, 'river parts', riverOut.length);
console.log('exits', exits.map((e) => `${e.s} ${e.ref} ${e.name}`));

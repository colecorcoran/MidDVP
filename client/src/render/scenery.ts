// Everything beside and above the road: valley, trees, river, bridges, signs, city.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LEFT_EDGE, SHOULDER_R, finishLine, type Road, type RoadFrame } from '@middvp/shared';
import type { RoadData } from '../data.ts';
import { chunks, ribbon } from './road.ts';
import { COMMON, roadsideMaterial, shared } from './shaders.ts';
import { glowPoints, radialTexture } from './sprites.ts';

const frame = {} as RoadFrame;

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
}

function nearestFinder(road: Road) {
  const grid = new Map<string, number[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 80)},${Math.floor(z / 80)}`;
  for (let s = 0; s <= road.length; s += 10) {
    const f = road.frame(s, frame);
    const k = key(f.x, f.z);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(f.x, f.z);
  }
  return (x: number, z: number) => {
    let best = 160;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const list = grid.get(key(x + a * 80, z + b * 80));
        if (!list) continue;
        for (let i = 0; i < list.length; i += 2) best = Math.min(best, Math.hypot(list[i] - x, list[i + 1] - z));
      }
    return best;
  };
}

export function buildValley(data: RoadData, road: Road, south: Road) {
  const group = new THREE.Group();
  const { every, offsets, rows } = data.terrain;
  const step = every * data.spacing;
  const ground = roadsideMaterial(0x131a14, 0.7, 0.5);

  const heightAt = (row: number, d: number) => {
    const h = rows[Math.min(rows.length - 1, Math.max(0, row))];
    if (d <= offsets[0]) return h[0];
    for (let i = 1; i < offsets.length; i++) {
      if (d <= offsets[i]) {
        const k = (d - offsets[i - 1]) / (offsets[i] - offsets[i - 1]);
        return h[i - 1] + (h[i] - h[i - 1]) * k;
      }
    }
    return h[h.length - 1];
  };

  chunks(road, (from, to) => {
    group.add(
      ribbon(road, from, to, (s) => offsets.map((d) => [d, heightAt(Math.round(s / step), d) - 0.15]), ground),
    );
  });

  // trees
  const near = nearestFinder(road);
  const nearSouth = nearestFinder(south);
  const tiers = [
    new THREE.ConeGeometry(2.4, 5, 7).translate(0, 3.6, 0),
    new THREE.ConeGeometry(1.7, 4, 7).translate(0, 6, 0),
  ];
  const treeGeo = mergeGeometries(tiers);
  const treeMat = new THREE.MeshStandardMaterial({ color: 0x0d1a14, roughness: 0.9, flatShading: true });
  const rand = seeded(42);
  const dummy = new THREE.Object3D();
  chunks(road, (from, to) => {
    const mesh = new THREE.InstancedMesh(treeGeo, treeMat, 460);
    let n = 0;
    for (let i = 0; i < 460; i++) {
      const s = from + rand() * (to - from);
      const side = rand() < 0.5 ? -1 : 1;
      const d = side * (30 + rand() * rand() * 190);
      const f = road.frame(s, frame);
      const x = f.x - f.tz * d;
      const z = f.z + f.tx * d;
      const k = s / step;
      const a = heightAt(Math.floor(k), d);
      const h = a + (heightAt(Math.floor(k) + 1, d) - a) * (k % 1);
      if (near(x, z) < 26 || nearSouth(x, z) < 30) continue;
      dummy.position.set(x, f.y + h - 0.6, z);
      dummy.scale.setScalar(0.7 + rand() * 0.9);
      dummy.rotation.y = rand() * 6;
      dummy.updateMatrix();
      mesh.setMatrixAt(n++, dummy.matrix);
    }
    mesh.count = n;
    group.add(mesh);
  });

  // the Don River
  const water = new THREE.MeshStandardMaterial({ color: 0x0b1422, roughness: 0.12, metalness: 0.9 });
  for (const part of data.river) {
    const pos: number[] = [];
    const index: number[] = [];
    part.forEach(([x, y, z], i) => {
      const a = part[Math.max(0, i - 1)];
      const b = part[Math.min(part.length - 1, i + 1)];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const nx = (-(b[2] - a[2]) / len) * 11;
      const nz = ((b[0] - a[0]) / len) * 11;
      pos.push(x - nx, y + 0.4, z - nz, x + nx, y + 0.4, z + nz);
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    water.side = THREE.DoubleSide;
    group.add(new THREE.Mesh(geo, water));
  }
  return group;
}

export function buildBridges(data: RoadData, road: Road, south: Road) {
  const group = new THREE.Group();
  const concrete = new THREE.MeshStandardMaterial({ color: 0x2c3038, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.5, metalness: 0.7 });
  const glow: number[] = [];
  const glowColor: number[] = [];

  for (const b of data.bridges) {
    const f = road.frame(b.s, frame);
    const viaduct = b.kind === 'viaduct';
    const height = viaduct ? 27 : 7.2;
    const span = viaduct ? 330 : 96;
    const width = viaduct ? 18 : b.width;
    const bridge = new THREE.Group();
    // local x runs along the deck, local z across it
    const dx = -f.tz * Math.cos(b.angle) + f.tx * Math.sin(b.angle);
    const dz = f.tx * Math.cos(b.angle) + f.tz * Math.sin(b.angle);
    const centre = road.toWorld(b.s, -6);
    bridge.position.set(centre.x, centre.y, centre.z);
    bridge.rotation.y = Math.atan2(-dz, dx);
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      bridge.add(mesh);
    };
    box(span, 1.5, width, 0, height + 0.75, 0, concrete);
    for (const side of [-1, 1]) box(span, 1.1, 0.4, 0, height + 2, (side * width) / 2, concrete);

    // Supports line up with the road (not the skewed deck) and stay clear of both sets of lanes.
    const southEdge = southLaneEdge(road, south, b.s);
    const columns = [LEFT_EDGE - 2.3, road.rightEdge(b.s) + SHOULDER_R + 2.2, southEdge - 2.5];
    const yaw = Math.atan2(f.tx, f.tz);
    for (const d of columns) {
      const p = road.toWorld(b.s, d);
      const column = new THREE.Mesh(new THREE.BoxGeometry(1.1, height + (viaduct ? 4 : 0), viaduct ? 5 : 3), concrete);
      column.position.set(p.x, p.y + height / 2 - (viaduct ? 2 : 0), p.z);
      column.rotation.y = yaw;
      group.add(column);
    }
    if (viaduct) {
      // arches spring from high up, so nothing reaches down into the traffic
      const spans = [-165, -105, -45, 45, 105, 165];
      for (let i = 0; i < spans.length - 1; i++) {
        const a = spans[i];
        const c = spans[i + 1];
        for (const z of [-width * 0.3, width * 0.3]) {
          const curve = new THREE.QuadraticBezierCurve3(
            new THREE.Vector3(a, 8, z),
            new THREE.Vector3((a + c) / 2, height * 1.5 - 2, z),
            new THREE.Vector3(c, 8, z),
          );
          bridge.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.7, 6), steel));
          for (let t = 0.1; t < 0.95; t += 0.1) {
            const p = curve.getPoint(t);
            box(0.35, height - p.y, 0.35, p.x, (height + p.y) / 2, z, steel);
          }
        }
        // outer piers only; the ones by the road are the columns above
        if (Math.abs(a) > 90) box(5, 70, width * 0.5, a, height - 35, 0, concrete);
      }
    }
    bridge.updateMatrixWorld();
    const v = new THREE.Vector3();
    for (let x = -span / 2 + 6; x < span / 2; x += viaduct ? 12 : 8) {
      for (const side of [-1, 1]) {
        v.set(x, viaduct ? height + 3.4 : height - 0.1, side * (width / 2 + 0.1)).applyMatrix4(bridge.matrixWorld);
        glow.push(v.x, v.y, v.z);
        if (viaduct) glowColor.push(1.4, 0.95, 0.5);
        else glowColor.push(0.9, 0.55, 0.22);
      }
    }
    group.add(bridge);
  }
  group.add(glowPoints(glow, glowColor, 1.6, radialTexture(), 0.9));
  return group;
}

/** North-road lateral position of the far edge of the southbound lanes at s. */
function southLaneEdge(road: Road, south: Road, s: number) {
  const f = road.frame(s, frame);
  const { x, z, tx, tz } = f;
  let best = Infinity;
  let bestS = 0;
  const other = {} as RoadFrame;
  for (let u = 0; u <= south.length; u += 5) {
    south.frame(u, other);
    const dist = (other.x - x) ** 2 + (other.z - z) ** 2;
    if (dist < best) {
      best = dist;
      bestS = u;
    }
  }
  south.frame(bestS, other);
  const centre = (other.x - x) * -tz + (other.z - z) * tx;
  return centre - south.rightEdge(bestS) - SHOULDER_R;
}

function signTexture(lines: string[], tab: string, width = 1024, height = 384) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0a5c36';
  g.fillRect(0, 0, width, height);
  g.strokeStyle = '#e8f4ec';
  g.lineWidth = 10;
  g.strokeRect(14, 14, width - 28, height - 28);
  g.fillStyle = '#f2fbf5';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const rows = lines.length + (tab ? 1 : 0);
  const rowH = (height - 50) / rows;
  [...lines, ...(tab ? [tab] : [])].forEach((text, i) => {
    let size = Math.min(rowH * 0.78, 92);
    do g.font = `bold ${size}px "Helvetica Neue", Arial, sans-serif`;
    while (g.measureText(text).width > width - 80 && (size -= 4) > 20);
    g.fillText(text, width / 2, 25 + rowH * (i + 0.5));
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Overhead green signs at the real exits, plus start and finish gantries. */
export function buildSigns(data: RoadData, road: Road) {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x59606b, roughness: 0.5, metalness: 0.6 });

  const gantry = (s: number, texture: THREE.Texture, w: number, h: number) => {
    const f = road.frame(s, frame);
    const g = new THREE.Group();
    const left = LEFT_EDGE - 1.2;
    const right = road.rightEdge(s) + SHOULDER_R + 0.6;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, d: number, y: number, back = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(d, y, back);
      g.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(0.35, 8.4, 0.35), steel, left, 4.2);
    add(new THREE.BoxGeometry(0.35, 8.4, 0.35), steel, right, 4.2);
    add(new THREE.BoxGeometry(right - left, 0.3, 0.3), steel, (left + right) / 2, 8.3);
    const face = new THREE.MeshBasicMaterial({ map: texture, color: new THREE.Color(0.72, 0.72, 0.72) });
    const panel = add(new THREE.PlaneGeometry(w, h), face, right - w / 2 - 1.2, 7.4, 0.25);
    // the plane faces +z by default; turn the whole gantry so it faces oncoming drivers
    panel.rotation.y = 0;
    const p = road.toWorld(s, 0);
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = Math.atan2(-f.tx, -f.tz);
    // after turning, local +x points to the driver's right
    group.add(g);
  };

  gantry(140, signTexture(['DON VALLEY PKWY', 'NORTH'], 'to Hwy 401 / 404'), 9, 3.4);
  for (const exit of data.exits) {
    if (exit.s > finishLine(road) - 300) continue;
    const label = exit.ref ? `EXIT ${exit.ref}` : 'EXIT';
    gantry(Math.max(250, exit.s - 220), signTexture(exit.name.split(' / '), label), 8.6, 3.2);
  }
  gantry(finishLine(road) - 400, signTexture(['Hwy 401'], 'FINISH 400 m'), 8, 3);

  // finish arch of light
  const s = finishLine(road);
  const f = road.frame(s, frame);
  const finish = new THREE.Group();
  const neon = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 3.2, 3.8) });
  const left = LEFT_EDGE - 1.2;
  const right = road.rightEdge(s) + SHOULDER_R;
  for (const [w, h, x, y] of [
    [0.4, 8, left, 4],
    [0.4, 8, right, 4],
    [right - left, 0.4, (left + right) / 2, 8],
  ]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), neon);
    mesh.position.set(x, y, 0);
    finish.add(mesh);
  }
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 2.4),
    new THREE.MeshBasicMaterial({ map: signTexture(['FINISH · HWY 401'], '', 1024, 270) }),
  );
  banner.position.set((left + right) / 2, 6.4, 0.3);
  finish.add(banner);
  const p = road.toWorld(s, 0);
  finish.position.set(p.x, p.y, p.z);
  finish.rotation.y = Math.atan2(-f.tx, -f.tz);
  group.add(finish);
  return group;
}

/** Real nearby buildings as dark blocks with some windows still lit. */
export function buildCity(data: RoadData) {
  const group = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const material = (fog: number) =>
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uFogScale: { value: fog } },
      vertexShader: /* glsl */ `
        varying vec3 vLocal, vWorld, vN;
        varying float vSeed;
        void main() {
          vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vLocal = position * size;
          vN = normal;
          vSeed = fract(instanceMatrix[3].x * 0.0137 + instanceMatrix[3].z * 0.0071);
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${COMMON}
        uniform float uFogScale;
        varying vec3 vLocal, vWorld, vN;
        varying float vSeed;
        void main() {
          vec3 color = vec3(0.012, 0.015, 0.024) + vec3(0.02, 0.012, 0.006) * exp(-vLocal.y / 14.0);
          if (abs(vN.y) < 0.5) {
            vec2 uv = vec2(abs(vN.x) > 0.5 ? vLocal.z : vLocal.x, vLocal.y) / vec2(3.2, 3.2);
            vec2 id = floor(uv), f = fract(uv);
            float pane = step(0.18, f.x) * step(f.x, 0.82) * step(0.3, f.y) * step(f.y, 0.78);
            float r = hash21(id + vSeed * 91.0);
            float lit = step(0.87, r) * pane;
            vec3 tint = mix(vec3(1.0, 0.7, 0.35), vec3(0.55, 0.75, 1.0), step(0.955, r));
            color += tint * lit * (0.35 + 0.5 * hash21(id + 5.0));
          }
          float dist = distance(vWorld, cameraPosition);
          gl_FragColor = vec4(applyFog(color, dist * uFogScale), 1.0);
        }`,
    });

  const dummy = new THREE.Object3D();
  const instance = (list: number[][], mat: THREE.Material) => {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([x, y, z, w, d, h], i) => {
      dummy.position.set(x, y - 2, z);
      dummy.scale.set(w, h + 2, d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    return mesh;
  };

  // group by area so far-off blocks get culled
  const cells = new Map<string, number[][]>();
  for (const b of data.buildings) {
    const k = `${Math.floor(b[0] / 700)},${Math.floor(b[2] / 700)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k)!.push(b);
  }
  const nearMat = material(0.55);
  for (const list of cells.values()) group.add(instance(list, nearMat));

  // downtown skyline and the CN Tower stay visible through the rain
  const rand = seeded(9);
  const [dx, dz] = data.landmarks.downtown;
  const towers: number[][] = [];
  for (let i = 0; i < 130; i++) {
    const x = dx + (rand() - 0.5) * 1100;
    const z = dz + (rand() - 0.5) * 600;
    towers.push([x, 0, z, 25 + rand() * 30, 25 + rand() * 30, 60 + rand() * rand() * 230]);
  }
  const farMat = material(0.085);
  group.add(instance(towers, farMat));

  const [cx, cz] = data.landmarks.cnTower;
  const dark = new THREE.MeshBasicMaterial({ color: 0x232c44, fog: false });
  const band = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.35, 0.45), fog: false });
  const part = (geometry: THREE.BufferGeometry, y: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.position.set(cx, y, cz);
    group.add(mesh);
  };
  part(new THREE.CylinderGeometry(8, 20, 340, 8), 170, dark);
  part(new THREE.CylinderGeometry(27, 18, 28, 20), 346, dark);
  part(new THREE.CylinderGeometry(27.5, 27.5, 5, 20), 350, band);
  part(new THREE.CylinderGeometry(4, 6, 100, 8), 410, dark);
  part(new THREE.CylinderGeometry(11, 9, 12, 12), 448, dark);
  part(new THREE.CylinderGeometry(1, 3, 100, 6), 503, dark);
  const lights: number[] = [];
  const colors: number[] = [];
  for (let y = 20; y <= 555; y += 33) {
    lights.push(cx, y, cz + 20);
    colors.push(2, 0.3, 0.5);
  }
  const dots = glowPoints(lights, colors, 20, radialTexture(), 0.9);
  (dots.material as THREE.PointsMaterial).fog = false;
  group.add(dots);
  return group;
}

export function buildSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec2 uv = d.xz / (h + 0.18) + vec2(uTime * 0.008, uTime * 0.003);
        float cloud = noise(uv * 1.4) * 0.55 + noise(uv * 3.7) * 0.3 + noise(uv * 9.0) * 0.15;
        vec3 sky = mix(vec3(0.015, 0.02, 0.04), vec3(0.004, 0.006, 0.016), smoothstep(0.0, 0.7, h));
        // city glow on the underside of the clouds, strongest toward downtown (south-west)
        float city = pow(max(dot(normalize(d.xz + 1e-4), normalize(vec2(-0.5, 0.87))), 0.0), 2.0);
        vec3 glow = mix(vec3(0.045, 0.032, 0.045), vec3(0.14, 0.065, 0.04), city);
        sky += glow * cloud * cloud * exp(-h * 2.2) * 1.7;
        sky += vec3(0.35, 0.42, 0.6) * uFlash * (0.4 + cloud * cloud * 2.0);
        sky = mix(uFogColor * (1.0 + uFlash * 6.0), sky, smoothstep(0.0, 0.09, d.y));
        gl_FragColor = vec4(sky, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

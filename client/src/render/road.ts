import * as THREE from 'three';
import { LEFT_EDGE, SHOULDER_L, SHOULDER_R, LANE_W, type Road, type RoadFrame } from '@middvp/shared';
import { COMMON, LAMP_D, LAMP_HEIGHT, LAMP_SPACING, roadsideMaterial, shared } from './shaders.ts';
import { glowPoints, radialTexture } from './sprites.ts';

export const MAX_LIGHTS = 36;
const CHUNK = 400;

export function roadUniforms() {
  return {
    ...shared,
    uCam: { value: new THREE.Vector3(0, 0, 3) },
    uHead: { value: new THREE.Vector4(0, 0, 0, 0) },
    uLights: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4()) },
    uColors: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
    uCount: { value: 0 },
    /** +1 when the camera looks up the road, -1 when it looks back. */
    uDir: { value: 1 },
  };
}
export type RoadUniforms = ReturnType<typeof roadUniforms>;

function wetRoadMaterial(uniforms: RoadUniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aRoad;
      attribute float aLanes;
      varying vec2 vRoad;
      varying float vLanes;
      varying vec3 vWorld;
      void main() {
        vRoad = aRoad.xy;
        vLanes = aLanes;
        vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uCam;
      uniform vec4 uHead;
      uniform vec4 uLights[${MAX_LIGHTS}];
      uniform vec3 uColors[${MAX_LIGHTS}];
      uniform int uCount;
      uniform float uDir;
      varying vec2 vRoad;
      varying float vLanes;
      varying vec3 vWorld;

      // anti-aliased painted stripe centred at d = x
      float stripe(float d, float x, float half_w, float aa) {
        return 1.0 - smoothstep(half_w - aa, half_w + aa, abs(d - x));
      }

      // elongated mirror image of a light at (s, d, height) seen in the wet surface
      float reflection(vec3 L, float width, float az, float el) {
        float ds = (L.x - uCam.x) * uDir;
        if (ds < 3.0) return 0.0;
        float a = (az - (L.y - uCam.y) / ds) / (0.006 + width / ds);
        float elL = (uCam.z + L.z) / ds;
        float e = (el - elL) / (0.012 + elL * 0.34);
        return exp(-a * a - e * e);
      }

      void main() {
        float s = vRoad.x, d = vRoad.y;
        float dist = distance(vWorld, cameraPosition);
        float rightEdge = LEFT_EDGE + vLanes * LANE_W;
        float aa = max(fwidth(d), 0.01);

        float grain = noise(vRoad.yx * vec2(14.0, 9.0));
        float patches = noise(vec2(d * 0.35, s * 0.045));
        float puddle = smoothstep(0.48, 0.72, noise(vec2(d * 0.8 + 7.0, s * 0.09)) * 0.65 + patches * 0.35);
        // wheel ruts hold water
        float lanePos = fract((d - LEFT_EDGE) / LANE_W);
        float rut = (stripe(lanePos, 0.27, 0.08, 0.08) + stripe(lanePos, 0.73, 0.08, 0.08))
          * step(LEFT_EDGE, d) * step(d, rightEdge);

        vec3 albedo = vec3(0.045, 0.05, 0.062) * (0.8 + 0.45 * grain) * (0.85 + 0.3 * patches);
        albedo *= 1.0 - 0.3 * rut;

        // markings
        float dash = step(fract(s / 12.0), 0.35);
        float paint = 0.0;
        for (int i = 1; i < 5; i++) {
          float x = LEFT_EDGE + float(i) * LANE_W;
          if (x < rightEdge - 1.2) paint = max(paint, stripe(d, x, 0.075, aa) * dash);
        }
        float yellow = stripe(d, LEFT_EDGE, 0.1, aa);
        paint = max(paint, stripe(d, rightEdge, 0.1, aa));
        paint *= 1.0 - smoothstep(120.0, 320.0, dist) * 0.6;
        albedo = mix(albedo, vec3(0.5, 0.52, 0.55), paint * 0.9);
        albedo = mix(albedo, vec3(0.55, 0.38, 0.05), yellow);

        // direct light: lamps and the player's headlights
        float lamps = lampLight(s, d, 0.0);
        vec3 light = vec3(0.35, 0.42, 0.6) + SODIUM * lamps * 2.4 + vec3(2.5, 2.8, 3.6) * uFlash;
        float hs = s - uHead.x;
        float hd = d - uHead.y;
        float beam = smoothstep(1.0, 6.0, hs) * exp(-hs / 30.0) * exp(-pow(hd / (1.4 + hs * 0.11), 2.0));
        light += vec3(0.8, 0.88, 1.0) * beam * 5.0 * uHead.z;
        vec3 color = albedo * light;
        // road paint is retro-reflective
        color += (paint + yellow) * beam * vec3(0.25) * uHead.z;

        // reflections, broken up by rain ripples
        float wob = (noise(vec2(d * 5.0, s * 1.6)) - 0.5) * 0.014
                  + (noise(vec2(d * 17.0 + uTime * 3.0, s * 5.0 - uTime * 4.0)) - 0.5) * 0.007;
        vec2 cell = vec2(d, s) * 1.7;
        vec2 id = floor(cell);
        float t = fract(uTime * 1.6 + hash21(id));
        vec2 centre = vec2(hash21(id + 3.1), hash21(id + 8.7)) * 0.5 + 0.25;
        float ring = (1.0 - smoothstep(0.0, 0.07, abs(length(fract(cell) - centre) - t * 0.32))) * (1.0 - t);
        ring *= 1.0 - smoothstep(18.0, 45.0, dist);

        float fs = (s - uCam.x) * uDir;
        if (fs > 1.0) {
          float az = (d - uCam.y) / fs + wob + ring * 0.01;
          float el = uCam.z / fs + wob * 0.6;
          float wet = 0.3 + 0.7 * puddle + 0.2 * rut;
          wet *= (1.0 - paint * 0.5) * (0.8 + 0.35 * grain);
          vec3 refl = vec3(0.0);
          // street lamps: only the few whose image can land on this pixel
          float predicted = uCam.x + uDir * fs * (uCam.z + LAMP_H) / uCam.z;
          float k = floor(predicted / LAMP_SPACING);
          for (int i = -3; i <= 4; i++) {
            float ls = (k + float(i)) * LAMP_SPACING;
            float ahead = (ls - uCam.x) * uDir;
            if (ahead > 600.0) continue;
            float fade = min(1.0, 60.0 / max(ahead, 1.0));
            refl += SODIUM * reflection(vec3(ls, LAMP_D, LAMP_H), 0.45, az, el) * 1.8 * sqrt(fade);
          }
          for (int i = 0; i < ${MAX_LIGHTS}; i++) {
            if (i >= uCount) break;
            vec4 L = uLights[i];
            refl += uColors[i] * reflection(L.xyz, L.w, az, el) * min(1.0, 45.0 / max((L.x - uCam.x) * uDir, 1.0));
          }
          color += refl * wet;
        }
        // sky sheen at grazing angles, and splash rings
        float grazing = pow(1.0 - clamp(uCam.z / max(dist, 1.0), 0.0, 1.0), 12.0);
        color += vec3(0.016, 0.022, 0.04) * grazing * (0.5 + puddle);
        color += ring * (0.015 + 0.05 * lamps + 0.12 * beam);

        gl_FragColor = vec4(applyFog(color, dist), 1.0);
      }`,
  });
}

const frame = {} as RoadFrame;

/** A strip that follows the road. cross(s) lists points as [d, height above road]. */
export function ribbon(
  road: Road,
  from: number,
  to: number,
  cross: (s: number) => [number, number][],
  material: THREE.Material,
): THREE.Mesh {
  const pos: number[] = [];
  const coords: number[] = [];
  const lanes: number[] = [];
  const index: number[] = [];
  let width = 0;
  const steps = Math.max(1, Math.ceil((to - from) / road.spacing));
  for (let i = 0; i <= steps; i++) {
    const s = from + ((to - from) * i) / steps;
    const f = road.frame(s, frame);
    const points = cross(s);
    width = points.length;
    for (const [d, h] of points) {
      pos.push(f.x - f.tz * d, f.y + h, f.z + f.tx * d);
      coords.push(s, d, h);
      lanes.push(f.lanes);
    }
    if (i === 0) continue;
    for (let j = 0; j < width - 1; j++) {
      const a = (i - 1) * width + j;
      const b = i * width + j;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aRoad', new THREE.Float32BufferAttribute(coords, 3));
  geo.setAttribute('aLanes', new THREE.Float32BufferAttribute(lanes, 1));
  geo.setIndex(index);
  geo.computeBoundingSphere();
  return new THREE.Mesh(geo, material);
}

/** Calls fn for every chunk of the road, for view culling. */
export function chunks(road: Road, fn: (from: number, to: number) => void) {
  for (let from = 0; from < road.length; from += CHUNK) fn(from, Math.min(road.length, from + CHUNK));
}

/** Asphalt, median wall, guard rail and street lamps for one carriageway. */
export function buildCarriageway(road: Road, uniforms: RoadUniforms, skipLamp: (s: number) => boolean) {
  const group = new THREE.Group();
  const asphalt = wetRoadMaterial(uniforms);
  const concrete = roadsideMaterial(0x6d7078, 1.3);
  const steel = roadsideMaterial(0x7b828c, 1.6, 0.15);
  const m = LEFT_EDGE - SHOULDER_L;
  const edge = (s: number) => road.rightEdge(s) + SHOULDER_R;

  chunks(road, (from, to) => {
    group.add(ribbon(road, from, to, (s) => [[m - 0.5, 0], [road.rightEdge(s) + SHOULDER_R + 0.6, 0]], asphalt));
    // concrete median barrier
    group.add(
      ribbon(road, from, to, () => [[m, 0], [m - 0.12, 0.25], [m - 0.22, 0.95], [m - 0.42, 0.95], [m - 0.55, 0]], concrete),
    );
    // guard rail
    group.add(ribbon(road, from, to, (s) => [[edge(s) + 0.1, 0.48], [edge(s) + 0.1, 0.82]], steel));
  });

  const dummy = new THREE.Object3D();
  const place = (mesh: THREE.InstancedMesh, i: number, s: number, d: number, h: number) => {
    const f = road.frame(s, frame);
    dummy.position.set(f.x - f.tz * d, f.y + h, f.z + f.tx * d);
    dummy.rotation.set(0, Math.atan2(f.tx, f.tz), 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  };

  // guard rail posts
  const postGeo = new THREE.BoxGeometry(0.1, 0.85, 0.1);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x30353d, roughness: 0.6, metalness: 0.5 });
  const dots: number[] = [];
  const dotColors: number[] = [];
  const lampGlow: number[] = [];
  const lampColor: number[] = [];

  const poleGeo = new THREE.CylinderGeometry(0.11, 0.17, LAMP_HEIGHT, 6);
  const armLength = LAMP_D - (m - 0.32);
  const armGeo = new THREE.BoxGeometry(armLength, 0.1, 0.1);
  const headGeo = new THREE.BoxGeometry(0.9, 0.16, 0.45);
  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.7, 0.9) });
  const coneGeo = new THREE.ConeGeometry(5.5, LAMP_HEIGHT, 20, 1, true);
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { ...shared },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWorld, vNormalW;
      void main() {
        vUv = uv;
        mat4 m = modelMatrix * instanceMatrix;
        vec4 w = m * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormalW = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      varying vec2 vUv; varying vec3 vWorld, vNormalW;
      void main() {
        vec3 view = cameraPosition - vWorld;
        float dist = length(view);
        float soft = pow(abs(dot(vNormalW, view / dist)), 2.0);
        float streaks = 0.65 + 0.7 * noise(vec2(vUv.x * 160.0, vUv.y * 9.0 + uTime * 11.0));
        float a = soft * pow(max(vUv.y, 0.0), 2.2) * streaks * 0.09 * exp(-dist * 0.006) * smoothstep(8.0, 30.0, dist);
        gl_FragColor = vec4(SODIUM * a, 1.0);
      }`,
  });

  chunks(road, (from, to) => {
    const n = Math.floor((to - from) / 4);
    const posts = new THREE.InstancedMesh(postGeo, postMat, n);
    for (let i = 0; i < n; i++) {
      const s = from + i * 4;
      place(posts, i, s, edge(s) + 0.18, 0.42);
    }
    group.add(posts);

    const lamps: number[] = [];
    for (let k = Math.ceil(from / LAMP_SPACING); k * LAMP_SPACING < to; k++) {
      if (!skipLamp(k * LAMP_SPACING)) lamps.push(k * LAMP_SPACING);
    }
    const poles = new THREE.InstancedMesh(poleGeo, postMat, lamps.length);
    const arms = new THREE.InstancedMesh(armGeo, postMat, lamps.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, lamps.length);
    const cones = new THREE.InstancedMesh(coneGeo, coneMat, lamps.length);
    lamps.forEach((s, i) => {
      place(poles, i, s, m - 0.32, LAMP_HEIGHT / 2);
      place(arms, i, s, m - 0.32 + armLength / 2, LAMP_HEIGHT);
      place(heads, i, s, LAMP_D, LAMP_HEIGHT - 0.08);
      place(cones, i, s, LAMP_D + 1, LAMP_HEIGHT / 2 - 0.1);
      const p = road.toWorld(s, LAMP_D);
      lampGlow.push(p.x, p.y + LAMP_HEIGHT - 0.2, p.z);
      lampColor.push(1, 0.55, 0.18);
    });
    group.add(poles, arms, heads, cones);
  });

  // reflectors on both edges: a strong sense of speed
  for (let s = 0; s < road.length; s += 16) {
    let p = road.toWorld(s, m - 0.2);
    dots.push(p.x, p.y + 0.8, p.z);
    dotColors.push(1.6, 1.0, 0.2);
    p = road.toWorld(s + 8, edge(s + 8) + 0.05);
    dots.push(p.x, p.y + 0.65, p.z);
    dotColors.push(1.3, 1.3, 1.5);
  }
  const sprite = radialTexture();
  group.add(glowPoints(dots, dotColors, 0.28, sprite, 1));
  group.add(glowPoints(lampGlow, lampColor, 5.5, sprite, 0.45));
  return group;
}

export { LANE_W };

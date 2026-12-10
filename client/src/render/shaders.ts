import * as THREE from 'three';
import { LANE_W, LEFT_EDGE } from '@middvp/shared';

export const FOG_COLOR = new THREE.Color(0x0e121d);
export const FOG_DENSITY = 0.0042;
export const LAMP_SPACING = 40;
export const LAMP_HEIGHT = 11;
export const LAMP_D = LEFT_EDGE - 0.2; // lamp head hangs over the inner lane edge

/** Uniforms shared by every custom material, updated once per frame. */
export const shared = {
  uTime: { value: 0 },
  uFlash: { value: 0 },
  uFogColor: { value: FOG_COLOR },
  uFogDensity: { value: FOG_DENSITY },
};

export const COMMON = /* glsl */ `
  uniform float uTime, uFlash, uFogDensity;
  uniform vec3 uFogColor;
  const float LANE_W = ${LANE_W.toFixed(2)};
  const float LEFT_EDGE = ${LEFT_EDGE.toFixed(2)};
  const float LAMP_SPACING = ${LAMP_SPACING.toFixed(1)};
  const float LAMP_H = ${LAMP_HEIGHT.toFixed(1)};
  const float LAMP_D = ${LAMP_D.toFixed(2)};
  const vec3 SODIUM = vec3(1.0, 0.56, 0.2);

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
               mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  // light arriving from the street lamps at road coords (s, d, height)
  float lampLight(float s, float d, float h) {
    float k = floor(s / LAMP_SPACING);
    float sum = 0.0;
    for (int i = -1; i <= 2; i++) {
      float ds = s - (k + float(i)) * LAMP_SPACING;
      vec3 v = vec3(ds, (d - LAMP_D - 2.0) * 0.8, LAMP_H - h);
      float r2 = dot(v, v);
      sum += pow(LAMP_H * LAMP_H / r2, 1.7);
    }
    return sum;
  }
  vec3 applyFog(vec3 c, float dist) {
    float f = 1.0 - exp(-pow(dist * uFogDensity, 1.5));
    return mix(c, uFogColor * (1.0 + uFlash * 6.0), f);
  }
`;

/** Plain surfaces along the road (barriers, terrain) lit by the same lamps. */
export function roadsideMaterial(color: number, lamp = 1, grain = 0.35): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      ...shared,
      uColor: { value: new THREE.Color(color) },
      uLamp: { value: lamp },
      uGrain: { value: grain },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aRoad;
      varying vec3 vRoad, vWorld;
      void main() {
        vRoad = aRoad;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uColor;
      uniform float uLamp, uGrain;
      varying vec3 vRoad, vWorld;
      void main() {
        float n = noise(vWorld.xz * 0.35) * 0.6 + noise(vWorld.xz * 2.1) * 0.4;
        vec3 albedo = uColor * (1.0 - uGrain + 2.0 * uGrain * n);
        vec3 light = vec3(0.22, 0.28, 0.42) + SODIUM * lampLight(vRoad.x, vRoad.y, vRoad.z) * uLamp
          + vec3(2.5, 2.8, 3.5) * uFlash;
        gl_FragColor = vec4(applyFog(albedo * light, distance(vWorld, cameraPosition)), 1.0);
      }`,
  });
}

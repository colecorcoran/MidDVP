import { LANE_W, LEFT_EDGE } from './constants.ts';

export interface RoadFrame {
  x: number;
  y: number;
  z: number;
  /** Unit tangent (direction of travel) on the ground plane. */
  tx: number;
  tz: number;
  /** Vertical slope, dy per metre. */
  slope: number;
  /** Signed curvature, positive when the road bends right. */
  curvature: number;
  lanes: number;
}

/** A one-way carriageway sampled at even spacing. Positions are (s along road, d across it). */
export class Road {
  readonly count: number;
  readonly length: number;
  private readonly heading: Float64Array;
  private readonly curve: Float64Array;

  /** data is a flat list of [x, y, z, lanes] per sample. */
  constructor(
    private readonly data: number[],
    readonly spacing: number,
  ) {
    this.count = data.length / 4;
    this.length = (this.count - 1) * spacing;
    this.heading = new Float64Array(this.count);
    this.curve = new Float64Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const a = Math.max(0, i - 1) * 4;
      const b = Math.min(this.count - 1, i + 1) * 4;
      let h = Math.atan2(data[b + 2] - data[a + 2], data[b] - data[a]);
      if (i > 0) {
        while (h - this.heading[i - 1] > Math.PI) h -= 2 * Math.PI;
        while (h - this.heading[i - 1] < -Math.PI) h += 2 * Math.PI;
      }
      this.heading[i] = h;
    }
    for (let i = 0; i < this.count; i++) {
      const a = Math.max(0, i - 4);
      const b = Math.min(this.count - 1, i + 4);
      this.curve[i] = (this.heading[b] - this.heading[a]) / ((b - a) * spacing);
    }
  }

  /** Road frame at distance s. Beyond either end the road continues straight. */
  frame(s: number, out: RoadFrame = {} as RoadFrame): RoadFrame {
    const u = s / this.spacing;
    const i = Math.min(this.count - 2, Math.max(0, Math.floor(u)));
    const k = u - i;
    const kc = Math.min(1, Math.max(0, k));
    const a = i * 4;
    const b = a + 4;
    const d = this.data;
    const h = this.heading[i] + (this.heading[i + 1] - this.heading[i]) * kc;
    out.x = d[a] + (d[b] - d[a]) * k;
    out.y = d[a + 1] + (d[b + 1] - d[a + 1]) * kc;
    out.z = d[a + 2] + (d[b + 2] - d[a + 2]) * k;
    out.tx = Math.cos(h);
    out.tz = Math.sin(h);
    out.slope = (d[b + 1] - d[a + 1]) / this.spacing;
    out.curvature = this.curve[i] + (this.curve[i + 1] - this.curve[i]) * kc;
    out.lanes = d[a + 3] + (d[b + 3] - d[a + 3]) * kc;
    return out;
  }

  rightEdge(s: number): number {
    const i = Math.min(this.count - 1, Math.max(0, Math.round(s / this.spacing)));
    return LEFT_EDGE + this.data[i * 4 + 3] * LANE_W;
  }

  /** World position of road coordinates. The right-hand vector is (-tz, tx). */
  toWorld(s: number, d: number, out = { x: 0, y: 0, z: 0 }) {
    const f = this.frame(s, scratch);
    out.x = f.x - f.tz * d;
    out.y = f.y;
    out.z = f.z + f.tx * d;
    return out;
  }
}

const scratch = {} as RoadFrame;

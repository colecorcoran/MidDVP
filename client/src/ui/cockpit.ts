// First-person overlay: pillars, dashboard, live gauges, steering wheel and wipers.
interface Drop {
  x: number;
  y: number;
  r: number;
}

export class Cockpit {
  private readonly canvas = document.createElement('canvas');
  private readonly g = this.canvas.getContext('2d')!;
  private drops: Drop[] = [];
  private wiperTime = 0;
  private lastAngle = 0;

  constructor() {
    this.canvas.id = 'cockpit';
    this.canvas.className = 'hidden';
    document.body.insertBefore(this.canvas, document.getElementById('hud'));
  }

  show(visible: boolean) {
    this.canvas.classList.toggle('hidden', !visible);
    document.body.classList.toggle('in-cockpit', visible);
  }

  draw(dt: number, speed: number, steer: number, boost: number) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const g = this.g;
    g.clearRect(0, 0, w, h);
    this.wipers(dt, w, h);

    // roof and pillars
    g.fillStyle = '#07080c';
    const poly = (points: number[]) => {
      g.beginPath();
      for (let i = 0; i < points.length; i += 2) g[i ? 'lineTo' : 'moveTo'](points[i] * w, points[i + 1] * h);
      g.closePath();
      g.fill();
    };
    poly([0, 0, 1, 0, 1, 0.055, 0.5, 0.035, 0, 0.055]);
    poly([0, 0, 0.11, 0, 0.02, 0.74, 0, 0.76]);
    poly([1, 0, 0.9, 0, 0.985, 0.74, 1, 0.76]);
    // rear-view mirror
    g.fillRect(w * 0.54, h * 0.03, w * 0.012, h * 0.04);
    g.beginPath();
    g.roundRect(w * 0.49, h * 0.065, w * 0.11, h * 0.055, 8);
    g.fill();

    // dashboard
    const dash = g.createLinearGradient(0, h * 0.7, 0, h);
    dash.addColorStop(0, '#171a22');
    dash.addColorStop(0.12, '#0c0d12');
    dash.addColorStop(1, '#050506');
    g.fillStyle = dash;
    g.beginPath();
    g.moveTo(0, h * 0.74);
    g.quadraticCurveTo(w * 0.14, h * 0.72, w * 0.2, h * 0.7);
    g.quadraticCurveTo(w * 0.33, h * 0.63, w * 0.46, h * 0.72);
    g.quadraticCurveTo(w * 0.7, h * 0.77, w, h * 0.74);
    g.lineTo(w, h);
    g.lineTo(0, h);
    g.fill();
    g.strokeStyle = boost > 0.2 ? 'rgba(82,216,255,0.9)' : 'rgba(255,171,69,0.55)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(w * 0.46, h * 0.735);
    g.quadraticCurveTo(w * 0.7, h * 0.785, w, h * 0.755);
    g.stroke();

    const r = Math.min(h * 0.082, w * 0.05);
    const rpm = ((speed % 17) / 17) * 0.55 + Math.min(1, speed / 106) * 0.45;
    this.gauge(w * 0.33 - r * 1.15, h * 0.745, r, rpm, '#ffab45', (rpm * 8).toFixed(1), 'x1000 rpm');
    this.gauge(w * 0.33 + r * 1.15, h * 0.745, r, speed / 106, '#52d8ff', String(Math.round(speed * 3.6)), 'km/h');
    this.wheel(w * 0.33, h * 1.11, h * 0.27, steer);
  }

  private gauge(x: number, y: number, r: number, value: number, color: string, text: string, unit: string) {
    const g = this.g;
    const from = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;
    const at = from + sweep * Math.min(1, Math.max(0, value));
    g.fillStyle = '#030407';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = r * 0.11;
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.beginPath();
    g.arc(x, y, r * 0.86, from, from + sweep);
    g.stroke();
    g.shadowColor = color;
    g.shadowBlur = 14;
    g.strokeStyle = color;
    g.beginPath();
    g.arc(x, y, r * 0.86, from, at);
    g.stroke();
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(x + Math.cos(at) * r * 0.45, y + Math.sin(at) * r * 0.45);
    g.lineTo(x + Math.cos(at) * r * 0.78, y + Math.sin(at) * r * 0.78);
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = '#eef4ff';
    g.textAlign = 'center';
    g.font = `italic 700 ${r * 0.46}px "Avenir Next Condensed", sans-serif`;
    g.fillText(text, x, y + r * 0.14);
    g.fillStyle = '#8d9ab5';
    g.font = `${r * 0.2}px "Avenir Next Condensed", sans-serif`;
    g.fillText(unit, x, y + r * 0.48);
  }

  private wheel(x: number, y: number, r: number, steer: number) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    g.rotate(steer * 1.7);
    g.strokeStyle = '#101117';
    g.lineWidth = r * 0.15;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(160,180,220,0.18)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(0, 0, r * 1.07, 0, Math.PI * 2);
    g.stroke();
    // marker at twelve o'clock so rotation is easy to see
    g.strokeStyle = '#ff8a2a';
    g.lineWidth = r * 0.152;
    g.beginPath();
    g.arc(0, 0, r, -Math.PI / 2 - 0.045, -Math.PI / 2 + 0.045);
    g.stroke();
    g.strokeStyle = '#14151c';
    g.lineWidth = r * 0.13;
    for (const a of [Math.PI, 0, Math.PI / 2]) {
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      g.stroke();
    }
    g.fillStyle = '#181a22';
    g.beginPath();
    g.arc(0, 0, r * 0.3, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  /** Rain collects on the glass until a wiper blade passes over it. */
  private wipers(dt: number, w: number, h: number) {
    const g = this.g;
    this.wiperTime += dt;
    const swing = (1 - Math.cos(((this.wiperTime % 1.5) / 1.5) * Math.PI * 2)) / 2;
    const angle = -Math.PI * 0.94 + swing * Math.PI * 0.76;
    const pivots = [w * 0.27, w * 0.68].map((x) => ({ x, y: h * 0.86, len: Math.min(h * 0.62, w * 0.34) }));

    for (let i = 0; i < Math.ceil(dt * 260); i++) {
      this.drops.push({ x: Math.random() * w, y: Math.random() * h * 0.72, r: 1 + Math.random() ** 3 * 6 });
    }
    const lo = Math.min(angle, this.lastAngle) - 0.03;
    const hi = Math.max(angle, this.lastAngle) + 0.03;
    this.drops = this.drops.filter((d) =>
      pivots.every((p) => {
        const a = Math.atan2(d.y - p.y, d.x - p.x);
        const dist = Math.hypot(d.x - p.x, d.y - p.y);
        return a < lo || a > hi || dist > p.len || dist < p.len * 0.15;
      }),
    );
    if (this.drops.length > 520) this.drops.splice(0, this.drops.length - 520);
    this.lastAngle = angle;

    for (const d of this.drops) {
      g.fillStyle = 'rgba(150,175,220,0.16)';
      g.beginPath();
      g.ellipse(d.x, d.y, d.r, d.r * 1.25, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.4)';
      g.fillRect(d.x - d.r * 0.4, d.y - d.r * 0.6, d.r * 0.4, d.r * 0.4);
    }
    g.lineCap = 'round';
    for (const p of pivots) {
      const ex = p.x + Math.cos(angle) * p.len;
      const ey = p.y + Math.sin(angle) * p.len;
      g.strokeStyle = '#0a0b0f';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(ex, ey);
      g.stroke();
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(p.x + (ex - p.x) * 0.3, p.y + (ey - p.y) * 0.3);
      g.lineTo(ex, ey);
      g.stroke();
    }
  }
}

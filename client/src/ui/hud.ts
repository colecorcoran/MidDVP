import { isMobile } from '../mobile.ts';
import { BOOST_SPEED } from '@middvp/shared';
import './style.css';
import { chainMultiplier, type CarState, type Road } from '@middvp/shared';
import type { RoadData } from '../data.ts';

const money = (v: number) => `$${Math.round(v).toLocaleString('en-CA')}`;
const ARC = 'M 45 165 A 85 85 0 1 1 165 165';

const formatTime = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export class Hud {
  private readonly root = document.getElementById('hud')!;
  private readonly el: Record<string, HTMLElement> = {};
  private readonly arc: SVGPathElement;
  private readonly arcLength: number;
  private readonly mapBase = document.createElement('canvas');
  private mapPoint: (x: number, z: number) => [number, number] = () => [0, 0];

  constructor(
    private readonly data: RoadData,
    private readonly road: Road,
  ) {
    this.root.innerHTML = `
      <div id="drive" class="hidden">
        <div id="top-left"><div class="label" id="clock">Midnight DVP</div><div id="timer">0:00.0</div><div id="pos"></div></div>
        <div id="top-right"><div class="label">Cash</div><div id="score">$0</div><div id="chain"></div><div id="splits"></div></div>
        <div id="progress"><div class="label" id="distance"></div><div id="bar"><div id="bar-fill"></div></div><div id="next"></div></div>
        <canvas id="map" width="150" height="230"></canvas>
        <div id="nitro"><div class="label" id="nitro-label">Nitro</div><div id="nitro-track"><div id="nitro-fill"></div><div id="nitro-min"></div></div></div>
        <div id="speedo">
          <svg viewBox="0 0 210 190">
            <path d="${ARC}" fill="none" stroke="rgba(160,190,255,0.18)" stroke-width="8"/>
            <path id="arc" d="${ARC}" fill="none" stroke="#52d8ff" stroke-width="8"/>
          </svg>
          <div class="num" id="speed">0</div><div class="unit label">km/h</div>
        </div>
        <div id="splitting" class="hidden">SLIPSTREAM</div>
        <div id="popup"></div>
        <div id="countdown"></div>
      </div>
      <div id="screen" class="screen"></div>`;
    for (const node of this.root.querySelectorAll<HTMLElement>('[id]')) this.el[node.id] = node;
    this.arc = this.root.querySelector<SVGPathElement>('#arc')!;
    this.arcLength = this.arc.getTotalLength();
    this.arc.style.strokeDasharray = `${this.arcLength}`;

    const total = road.finishS - road.startS;
    for (const exit of data.exits) {
      if (exit.s < road.startS || exit.s > road.finishS) continue;
      const tick = document.createElement('div');
      tick.className = 'tick';
      tick.style.left = `${Math.min(100, ((exit.s - road.startS) / total) * 100)}%`;
      this.el.bar.appendChild(tick);
    }
    this.buildMap();
  }

  private buildMap() {
    const pts: [number, number][] = [];
    for (let s = 0; s <= this.road.length; s += 60) {
      const p = this.road.toWorld(s, 0);
      pts.push([p.x, p.z]);
    }
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    const minX = Math.min(...xs);
    const minZ = Math.min(...zs);
    const scale = Math.min(130 / (Math.max(...xs) - minX), 215 / (Math.max(...zs) - minZ));
    const offX = (150 - (Math.max(...xs) - minX) * scale) / 2;
    this.mapPoint = (x, z) => [offX + (x - minX) * scale, 8 + (z - minZ) * scale];
    this.mapBase.width = 150;
    this.mapBase.height = 230;
    const g = this.mapBase.getContext('2d')!;
    g.strokeStyle = 'rgba(170,200,255,0.55)';
    g.lineWidth = 2.5;
    g.beginPath();
    pts.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](...this.mapPoint(x, z)));
    g.stroke();
    for (const [s, color] of [[this.road.startS, '#eef4ff'], [this.road.finishS, '#52d8ff']] as const) {
      const p = this.road.toWorld(s, 0);
      g.fillStyle = color;
      g.beginPath();
      g.arc(...this.mapPoint(p.x, p.z), 3.5, 0, Math.PI * 2);
      g.fill();
    }
  }

  update(car: CarState, others: { s: number; color: string }[] = [], place = 1) {
    const el = this.el;
    const total = this.road.finishS;
    const done = (car.s - this.road.startS) / (total - this.road.startS);
    el.clock.textContent = `Midnight DVP · ${this.section(car.s)}`;
    el.timer.textContent = formatTime(car.time);
    el.score.textContent = money(car.cash);
    el.chain.textContent = car.chain ? `+${money(car.chainCash)} · x${chainMultiplier(car.chain)}` : '';
    el.splits.textContent = `${car.splits} SPLITS`;
    el.speed.textContent = String(Math.round(car.speed * 3.6));
    this.arc.style.strokeDashoffset = `${this.arcLength * (1 - Math.min(1, car.speed / BOOST_SPEED))}`;
    this.arc.style.stroke = car.boosting ? '#e9fbff' : car.speed > 66 ? '#ffab45' : '#52d8ff';
    el['nitro-fill'].style.transform = `scaleX(${car.nitro})`;
    const ready = !car.boosting && car.nitro >= 0.05;
    el.nitro.className = car.boosting ? 'boost' : ready ? 'ready' : '';
    el['nitro-label'].textContent = car.boosting ? 'Boost!' : ready ? isMobile ? 'Nitro ready · double-tap top' : 'Nitro ready · hold Shift' : 'Split · near miss · slipstream';
    el.splitting.classList.toggle('hidden', !car.slipstream);
    el['bar-fill'].style.transform = `scaleX(${Math.max(0, Math.min(1, done))})`;
    el.distance.textContent = `${Math.max(0, (total - car.s) / 1000).toFixed(1)} km to Richmond St`;
    const next = this.data.exits.find((e) => e.s > car.s && e.s <= this.road.finishS);
    el.next.innerHTML = '';
    if (next) {
      const badge = document.createElement('b');
      badge.textContent = next.ref ? `EXIT ${next.ref}` : 'EXIT';
      el.next.append(badge, `${next.name} · ${((next.s - car.s) / 1000).toFixed(1)} km`);
    }

    el.pos.textContent = others.length ? `POS ${place}/${others.length + 1}` : '';
    const g = (el.map as HTMLCanvasElement).getContext('2d')!;
    g.clearRect(0, 0, 150, 230);
    g.drawImage(this.mapBase, 0, 0);
    for (const other of others) {
      const at = this.road.toWorld(other.s, 0);
      g.fillStyle = other.color;
      g.beginPath();
      g.arc(...this.mapPoint(at.x, at.z), 4, 0, Math.PI * 2);
      g.fill();
    }
    const p = this.road.toWorld(car.s, 0);
    g.fillStyle = '#ffab45';
    g.beginPath();
    g.arc(...this.mapPoint(p.x, p.z), 4.5, 0, Math.PI * 2);
    g.fill();
  }

  /** Name of the stretch the car is on. */
  private section(s: number) {
    const names: [string, RegExp][] = [
      ['York Mills', /York Mills/], ['Lawrence', /Lawrence/], ['Eglinton', /Eglinton/], ['Don Mills', /Don Mills/],
      ['Bayview & Bloor', /Bloor|Bayview/], ['Downtown', /Richmond/],
    ];
    for (const exit of this.data.exits) {
      if (exit.s < s - 150) continue;
      const match = names.find(([, pattern]) => pattern.test(exit.name));
      if (match) return match[0];
    }
    return 'Downtown';
  }

  /** Shift pressed with nothing in the tank. */
  flashEmpty() {
    const nitro = this.el.nitro;
    nitro.classList.remove('empty');
    void nitro.offsetWidth;
    this.el['nitro-track'].animate(
      [{ background: '#ff3b3b', boxShadow: '0 0 24px #ff3b3b' }, { background: 'rgba(5,10,24,0.6)', boxShadow: 'none' }],
      { duration: 350 },
    );
  }

  popup(big: string, small = '', style: '' | 'bad' | 'minor' | 'punch' = '') {
    const p = this.el.popup;
    p.className = style;
    p.innerHTML = '';
    for (const [text, cls] of [[big, 'big'], [small, 'small']]) {
      const div = document.createElement('div');
      div.className = cls;
      div.textContent = text;
      p.appendChild(div);
    }
    void p.offsetWidth; // restart the animation
    p.classList.add('show');
  }

  countdown(text: string) {
    this.el.countdown.textContent = text;
  }

  private screen(html: string | null) {
    this.el.screen.classList.toggle('hidden', html === null);
    if (html !== null) this.el.screen.innerHTML = html + `<div class="credit">${this.data.credit}</div>`;
  }

  hide() {
    this.el.drive.classList.add('hidden');
    this.screen(null);
  }

  showDrive() {
    this.el.drive.classList.remove('hidden');
    this.screen(null);
  }

  showPause() {
    this.screen(`<h1>Paused</h1><h2>Press P to keep driving · R to reset your car</h2>`);
  }

  onRestart = () => {};
  onMenu = () => {};
  private padWas: boolean[] = [];

  /** Gamepad on the results screen: d-pad moves between buttons, A presses. */
  poll() {
    const buttons = [...this.root.querySelectorAll<HTMLButtonElement>('#screen button:not(:disabled)')];
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad || !buttons.length) return;
    [0, 14, 15].forEach((i) => {
      const now = !!pad.buttons[i]?.pressed;
      if (now && !this.padWas[i]) {
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (i === 0) buttons[at]?.click();
        else buttons[(at + 1) % buttons.length].focus();
      }
      this.padWas[i] = now;
    });
  }

  /** Multiplayer finishing order, updated as people arrive. */
  standings(list: { name: string; time: number | null; cash: number }[], place: number, host: boolean) {
    const table = this.root.querySelector('.standings');
    if (!table) return;
    table.innerHTML = '';
    list.forEach((p, i) => {
      const row = document.createElement('tr');
      for (const text of [`${i + 1}.`, p.name, p.time === null ? 'still racing…' : formatTime(p.time), money(p.cash)]) {
        row.appendChild(Object.assign(document.createElement('td'), { textContent: text }));
      }
      table.appendChild(row);
    });
    const position = this.root.querySelector('.stats div');
    if (position) position.lastChild!.textContent = `${place}/${list.length}`;
    const button = this.root.querySelector<HTMLButtonElement>('#again')!;
    button.textContent = host ? 'BACK TO LOBBY' : 'WAITING FOR HOST…';
    button.disabled = !host;
  }

  showFinish(car: CarState, place: number, players: number, best: number, record: boolean) {
    const stat = (label: string, value: string) => `<div><span class="label">${label}</span>${value}</div>`;
    this.screen(`
      <div class="label">Midnight DVP · results</div><h1>Richmond<br><span>Street</span></h1>
      <h2>${record ? 'New best time!' : `Best time ${formatTime(best)}`}</h2>
      <div class="stats">
        ${stat('Position', `${place}/${players}`)}
        ${stat('Time', formatTime(car.time))}
        ${stat('Top speed', `${Math.round(car.topSpeed * 3.6)} km/h`)}
        ${stat('Best chain', `x${car.bestChain}`)}
        ${stat('Lane splits', String(car.splits))}
        ${stat('Cash', money(car.cash))}
      </div>
      <table class="standings"></table>
      <div class="group"><button class="btn" id="again">RESTART</button><button class="btn" id="tomenu">MAIN MENU</button></div>`);
    const again = this.root.querySelector<HTMLButtonElement>('#again')!;
    again.onclick = () => this.onRestart();
    this.root.querySelector<HTMLButtonElement>('#tomenu')!.onclick = () => this.onMenu();
    again.focus();
  }
}

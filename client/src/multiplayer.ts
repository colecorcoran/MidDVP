// Lobby screens, the network connection, and the other players' cars.
import * as THREE from 'three';
import { io, type Socket } from 'socket.io-client';
import type { CarState, Road, RoadFrame } from '@middvp/shared';
import { PlayerCar } from './render/cars.ts';
import { Trails } from './render/trails.ts';
import { BRAND, type Menu } from './ui/menu.ts';

export interface PlayerInfo {
  id: string;
  name: string;
  color: number;
  ready: boolean;
  time: number | null;
  cash: number;
}
interface Lobby {
  code: string;
  host: string;
  racing: boolean;
  players: PlayerInfo[];
}
interface Snapshot {
  at: number;
  v: number[]; // s, d, speed, latV, boost, braking, finished
}
interface Remote {
  car: PlayerCar;
  trails: Trails;
  tag: HTMLDivElement;
  snapshots: Snapshot[];
  s: number;
  d: number;
  finished: boolean;
}

export interface RaceStart {
  seed: number;
  slot: number;
  delay: number;
  color: number;
}

export interface MultiplayerEvents {
  start(race: RaceStart): void;
  results(list: PlayerInfo[]): void;
  /** Back in the lobby (or the menu): stop the race. */
  stop(): void;
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const frame = {} as RoadFrame;

export class Multiplayer {
  private socket: Socket | null = null;
  private lobby: Lobby | null = null;
  private id = '';
  private colors: number[] = [];
  private racing = false;
  private lastSent = 0;
  private readonly remotes = new Map<string, Remote>();

  constructor(
    private readonly menu: Menu,
    private readonly scene: THREE.Scene,
    private readonly events: MultiplayerEvents,
  ) {}

  get active() {
    return this.racing;
  }
  get isHost() {
    return this.lobby?.host === this.id;
  }

  create() {
    this.connect().emit('create', (r: Reply) => this.entered(r));
  }
  join(code: string) {
    this.connect().emit('join', code, (r: Reply) => this.entered(r));
  }

  private connect(): Socket {
    if (this.socket) return this.socket;
    this.menu.message('Connecting…');
    // no address: the server is wherever this page came from
    const socket = (this.socket = io());
    socket.on('connect_error', () => this.menu.message('Cannot reach the game server. Retrying…'));
    socket.on('lobby', (lobby: Lobby) => this.onLobby(lobby));
    socket.on('go', (go: { seed: number; slots: Record<string, number>; delay: number }) => {
      this.racing = true;
      this.clearRemotes();
      for (const p of this.lobby?.players ?? []) if (p.id !== this.id) this.addRemote(p);
      const mine = this.lobby?.players.find((p) => p.id === this.id);
      this.events.start({ seed: go.seed, slot: go.slots[this.id] ?? 0, delay: go.delay, color: mine?.color ?? 0xc8141c });
    });
    socket.on('peer', (id: string, v: number[]) => {
      const remote = this.remotes.get(id);
      if (!remote) return;
      remote.snapshots.push({ at: performance.now(), v });
      if (remote.snapshots.length > 12) remote.snapshots.shift();
      remote.finished = !!v[6];
    });
    socket.on('gone', (id: string) => this.removeRemote(id));
    socket.on('results', (list: PlayerInfo[]) => this.events.results(list));
    socket.on('disconnect', () => {
      this.leave();
      this.menu.main('Lost the connection to the server.');
    });
    return socket;
  }

  private entered(reply: Reply) {
    if (!reply.ok) return this.menu.message(reply.error ?? 'Could not join.');
    this.id = reply.id!;
    this.colors = reply.colors!;
    if (this.lobby) this.showLobby();
  }

  private onLobby(lobby: Lobby) {
    const first = !this.lobby || this.lobby.code !== lobby.code;
    this.lobby = lobby;
    if (lobby.racing) return;
    if (this.racing) {
      this.racing = false;
      this.clearRemotes();
      this.events.stop();
      this.showLobby();
    } else if (first) {
      if (this.colors.length) this.showLobby();
    } else this.refresh();
  }

  private showLobby() {
    const lobby = this.lobby!;
    const body = this.menu.page(
      `${BRAND}<h3>Lobby <span class="lobbycode">${lobby.code}</span></h3>
      <p>Friends choose “Join with code” and type it in.</p>
      <ul class="players"></ul>
      <div class="group"><span class="label">Name</span><input class="name" maxlength="14" /></div>
      <div class="group swatches"></div>
      <div class="group"><button class="btn" data-act="ready">READY</button>
        <button class="btn" data-act="start">START RACE</button>
        <button class="btn small" data-act="leave">LEAVE</button></div>
      <div class="message"></div>`,
      {
        ready: () => this.socket!.emit('update', { ready: !this.mine()?.ready }),
        start: () => this.socket!.emit('start'),
        leave: () => {
          this.leave();
          this.menu.main();
        },
      },
    );
    const name = body.querySelector<HTMLInputElement>('.name')!;
    name.value = this.mine()?.name ?? '';
    name.onchange = () => this.socket!.emit('update', { name: name.value });
    const swatches = body.querySelector('.swatches')!;
    for (const color of this.colors) {
      const button = document.createElement('button');
      button.className = 'swatch';
      button.style.background = hex(color);
      button.dataset.color = String(color);
      button.title = 'Paint colour';
      button.onclick = () => this.socket!.emit('update', { color });
      swatches.appendChild(button);
    }
    this.refresh();
  }

  private mine() {
    return this.lobby?.players.find((p) => p.id === this.id);
  }

  private refresh() {
    const root = this.menu.root;
    const list = root.querySelector('.players');
    if (!list || !this.lobby) return;
    list.innerHTML = '';
    for (const p of this.lobby.players) {
      const li = document.createElement('li');
      const dot = document.createElement('i');
      dot.style.background = hex(p.color);
      const label = `${p.name}${p.id === this.id ? ' (you)' : ''}${p.id === this.lobby.host ? ' · host' : ''}`;
      li.append(dot, label, Object.assign(document.createElement('b'), { textContent: p.ready ? 'READY' : '…' }));
      list.appendChild(li);
    }
    for (const el of root.querySelectorAll<HTMLElement>('.swatch')) {
      el.classList.toggle('on', Number(el.dataset.color) === this.mine()?.color);
    }
    const ready = root.querySelector<HTMLElement>('[data-act="ready"]')!;
    ready.textContent = this.mine()?.ready ? 'NOT READY' : 'READY';
    const all = this.lobby.players.length >= 2 && this.lobby.players.every((p) => p.ready);
    const start = root.querySelector<HTMLButtonElement>('[data-act="start"]')!;
    start.classList.toggle('hidden', !this.isHost);
    start.disabled = !all;
    this.menu.message(
      all ? (this.isHost ? 'Everyone is ready.' : 'Waiting for the host to start…') : this.lobby.players.length < 2 ? 'Waiting for another player…' : 'Waiting for everyone to ready up…',
    );
  }

  leave() {
    const socket = this.socket;
    this.socket = null;
    this.lobby = null;
    this.colors = [];
    if (this.racing) this.events.stop();
    this.racing = false;
    this.clearRemotes();
    socket?.removeAllListeners();
    socket?.emit('leave');
    socket?.disconnect();
  }

  again() {
    this.socket?.emit('again');
  }

  finish(time: number, cash: number) {
    this.socket?.emit('finish', { time, cash });
  }

  /** Send our car about 20 times a second. */
  send(car: CarState, braking: boolean) {
    const now = performance.now();
    if (!this.racing || now - this.lastSent < 50) return;
    this.lastSent = now;
    this.socket?.volatile.emit('state', [car.s, car.d, car.speed, car.latV, car.boost, braking ? 1 : 0, car.finished ? 1 : 0]);
  }

  private addRemote(p: PlayerInfo) {
    const car = new PlayerCar(p.color);
    const trails = new Trails();
    const tag = document.createElement('div');
    tag.className = 'nametag hidden';
    tag.textContent = p.name;
    tag.style.borderColor = hex(p.color);
    document.body.appendChild(tag);
    car.group.visible = false;
    this.scene.add(car.group, trails.object);
    this.remotes.set(p.id, { car, trails, tag, snapshots: [], s: 0, d: 0, finished: false });
  }

  private removeRemote(id: string) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.scene.remove(r.car.group, r.trails.object);
    r.tag.remove();
    this.remotes.delete(id);
  }

  private clearRemotes() {
    for (const id of [...this.remotes.keys()]) this.removeRemote(id);
  }

  /** Where everyone else is, for position, the minimap and the road reflections. */
  others() {
    const list: { s: number; d: number; finished: boolean; color: string }[] = [];
    for (const [id, r] of this.remotes) {
      if (!r.snapshots.length) continue;
      const color = this.lobby?.players.find((p) => p.id === id)?.color ?? 0xffffff;
      list.push({ s: r.s, d: r.d, finished: r.finished, color: hex(color) });
    }
    return list;
  }

  /** Draw the other cars a tenth of a second in the past, so movement stays smooth. */
  update(road: Road, camera: THREE.Camera, time: number, low: boolean) {
    const renderAt = performance.now() - 100;
    const point = new THREE.Vector3();
    for (const r of this.remotes.values()) {
      const snaps = r.snapshots;
      if (!snaps.length) continue;
      let a = snaps[0];
      let b = snaps[snaps.length - 1];
      for (let i = snaps.length - 1; i > 0; i--) {
        if (snaps[i - 1].at <= renderAt) {
          a = snaps[i - 1];
          b = snaps[i];
          break;
        }
      }
      const k = b.at > a.at ? THREE.MathUtils.clamp((renderAt - a.at) / (b.at - a.at), 0, 1.5) : 1;
      const mix = (i: number) => a.v[i] + (b.v[i] - a.v[i]) * k;
      r.s = mix(0);
      r.d = mix(1);
      const speed = mix(2);
      const latV = mix(3);
      const boost = mix(4);
      const f = road.frame(r.s, frame);
      const heading = Math.atan2(latV, Math.max(speed, 14)) * 1.15;
      r.car.group.position.set(f.x - f.tz * r.d, f.y, f.z + f.tx * r.d);
      r.car.group.rotation.set(-Math.atan(f.slope), Math.atan2(f.tx * Math.cos(heading) - f.tz * Math.sin(heading), f.tz * Math.cos(heading) + f.tx * Math.sin(heading)), 0, 'YXZ');
      r.car.update(time, !!b.v[5], boost > 0.2, 0, speed, false);
      r.trails.update(r.car.group, time, Math.min(1, Math.max(0, (speed - 32) / 40) + boost * 0.6), boost, low);

      point.copy(r.car.group.position);
      point.y += 2.1;
      const distance = point.distanceTo(camera.position);
      point.project(camera);
      const seen = this.racing && point.z < 1 && Math.abs(point.x) < 1.1 && distance < 350;
      r.tag.classList.toggle('hidden', !seen);
      if (seen) r.tag.style.transform = `translate(-50%, -100%) translate(${((point.x + 1) / 2) * window.innerWidth}px, ${((1 - point.y) / 2) * window.innerHeight}px)`;
    }
  }
}

interface Reply {
  ok: boolean;
  error?: string;
  id?: string;
  colors?: number[];
}

import { isMobile } from '../mobile.ts';
// Main menu, settings and controls screens, usable by mouse, keyboard or gamepad.
import { saveSettings, type Settings } from '../settings.ts';

export interface MenuActions {
  solo(): void;
  createLobby(): void;
  joinLobby(code: string): void;
  settingsChanged(): void;
  sound(kind: 'hover' | 'click'): void;
}

const CAMERAS = ['Chase', 'Cockpit', 'Hood'];

export const BRAND = `
  <h1>MIDNIGHT <span>DVP</span></h1>
  <h2>Don Valley Parkway · 1 AM · pouring rain</h2>`;

export class Menu {
  readonly root = document.createElement('div');
  /** Holds extras (the radio picker) that stay across menu pages. */
  readonly extra = document.createElement('div');
  private readonly body = document.createElement('div');
  private back: (() => void) | null = null;
  /** Where "Back" returns to: the main menu, or the pause menu during a race. */
  private home: () => void = () => this.main();
  private padWas: boolean[] = [];

  constructor(
    private readonly settings: Settings,
    private readonly actions: MenuActions,
    credit: string,
  ) {
    this.root.id = 'menu';
    this.root.className = 'screen';
    this.body.id = 'menu-body';
    this.extra.id = 'menu-extra';
    const foot = document.createElement('div');
    foot.className = 'credit';
    foot.textContent = credit;
    this.root.append(this.body, this.extra, foot);
    document.body.appendChild(this.root);
    const button = (e: Event) => (e.target as HTMLElement).closest('button');
    let over: Element | null = null;
    this.root.addEventListener('pointerover', (e) => {
      const next = button(e);
      if (next && next !== over) actions.sound('hover');
      over = next;
    });
    this.root.addEventListener('click', (e) => button(e) && actions.sound('click'));
    window.addEventListener('keydown', (e) => this.key(e), true); // before the game's own keys
    this.main();
  }

  get visible() {
    return !this.root.classList.contains('hidden');
  }

  show(visible: boolean) {
    this.root.classList.toggle('hidden', !visible);
  }

  /** Replace the page content. Buttons are wired by their data-act name. */
  page(html: string, handlers: Record<string, () => void>, back: (() => void) | null = null) {
    this.body.innerHTML = html;
    this.back = back;
    for (const el of this.body.querySelectorAll<HTMLElement>('[data-act]')) {
      el.onclick = () => handlers[el.dataset.act!]?.();
    }
    this.show(true);
    this.body.querySelector<HTMLElement>('[data-act], input')?.focus();
    return this.body;
  }

  pause(handlers: { resume(): void; restart: (() => void) | null; mainMenu(): void; recalibrate?: () => void }, online: boolean) {
    this.root.classList.add('paused');
    this.home = () => this.pause(handlers, online);
    this.page(
      `<h1>Paused</h1>
      <h2>${online ? 'The others are still racing' : 'Midnight DVP'}</h2>
      <div class="buttons">
        <button class="btn" data-act="resume">RESUME</button>
        ${handlers.restart ? `<button class="btn" data-act="restart">${online ? 'RESTART (ALL TO LOBBY)' : 'RESTART RACE'}</button>` : ''}
        <button class="btn" data-act="settings">SETTINGS</button>
        ${handlers.recalibrate ? '<button class="btn" data-act="recalibrate">RECALIBRATE TILT</button>' : ''}
        <button class="btn" data-act="menu">MAIN MENU</button>
      </div>`,
      {
        resume: handlers.resume,
        recalibrate: () => {
          handlers.recalibrate?.();
          handlers.resume();
        },
        restart: () => handlers.restart?.(),
        settings: () => this.settingsPage(),
        menu: handlers.mainMenu,
      },
      handlers.resume,
    );
  }

  /** Close the pause menu, if it is open. */
  unpause() {
    if (!this.root.classList.contains('paused')) return;
    this.root.classList.remove('paused');
    this.home = () => this.main();
    this.back = null;
    this.show(false);
    (document.activeElement as HTMLElement | null)?.blur();
  }

  main(message = '') {
    this.unpause();
    this.page(
      `${BRAND}
      <p class="tagline">Race the real Don Valley Parkway at night, from the 401 to downtown.</p>
      <ul class="bullets">
        <li>Real DVP map from OpenStreetMap</li>
        <li>Split lanes to fill your nitro</li>
        <li>2–4 player lobbies</li>
      </ul>
      <div class="buttons">
        <button class="btn" data-act="solo">PLAY SOLO</button>
        <div class="group"><span class="label">Multiplayer</span>
          <button class="btn" data-act="create">CREATE LOBBY</button>
          <button class="btn" data-act="join">JOIN WITH CODE</button></div>
        <div class="group">
          <button class="btn small" data-act="settings">SETTINGS</button>
          <button class="btn small" data-act="controls">CONTROLS</button></div>
      </div>
      <div class="message"></div>`,
      {
        solo: () => this.actions.solo(),
        create: () => this.actions.createLobby(),
        join: () => this.join(),
        settings: () => this.settingsPage(),
        controls: () => this.controlsPage(),
      },
    );
    this.message(message);
  }

  message(text: string) {
    const el = this.body.querySelector('.message');
    if (el) el.textContent = text;
  }

  private join() {
    const body = this.page(
      `${BRAND}<h3>Join with code</h3>
      <input class="code" maxlength="4" placeholder="ABCD" type="text" inputmode="text" autocapitalize="characters" autocorrect="off" enterkeyhint="go" autocomplete="off" spellcheck="false" />
      <div class="group"><button class="btn" data-act="go">JOIN</button><button class="btn small" data-act="back">BACK</button></div>
      <div class="message"></div>`,
      { go: () => go(), back: () => this.main() },
      () => this.main(),
    );
    const input = body.querySelector('input')!;
    const go = () => {
      if (input.value.trim().length === 4) this.actions.joinLobby(input.value.trim().toUpperCase());
      else this.message('Codes are four letters.');
    };
    input.oninput = () => (input.value = input.value.toUpperCase());
    // braces matter: returning false from onkeydown would cancel the keystroke
    input.onkeydown = (e) => {
      if (e.key === 'Enter') go();
    };
    input.focus();
  }

  private settingsPage(focus = 'slider') {
    const s = this.settings;
    const change = (field: string, apply: () => void) => () => {
      apply();
      saveSettings(s);
      this.actions.settingsChanged();
      this.settingsPage(field);
    };
    const body = this.page(
      `${BRAND}<h3>Settings</h3>
      <div class="buttons">
        <label class="slider">SOUND EFFECTS <input type="range" min="0" max="100" step="5" value="${Math.round(s.volume * 100)}" /> <b>${Math.round(s.volume * 100)}%</b></label>
        ${isMobile ? `<label class="slider">TILT SENSITIVITY <input class="tilt" type="range" min="50" max="180" step="10" value="${Math.round(s.tilt * 100)}" /></label>` : ''}
        <button class="btn" data-act="quality">QUALITY  ${s.quality.toUpperCase()}</button>
        <button class="btn" data-act="camera">CAMERA  ${CAMERAS[s.camera].toUpperCase()}</button>
        <button class="btn small" data-act="back">BACK</button>
      </div>`,
      {
        quality: change('quality', () => (s.quality = s.quality === 'high' ? 'low' : 'high')),
        camera: change('camera', () => (s.camera = ((s.camera + 1) % 3) as Settings['camera'])),
        back: () => this.home(),
      },
      () => this.home(),
    );
    const slider = body.querySelector<HTMLInputElement>('input[type=range]')!;
    slider.oninput = () => {
      s.volume = Number(slider.value) / 100;
      body.querySelector('.slider b')!.textContent = `${slider.value}%`;
      saveSettings(s);
      this.actions.settingsChanged();
      this.actions.sound('click');
    };
    const tilt = body.querySelector<HTMLInputElement>('input.tilt');
    if (tilt)
      tilt.oninput = () => {
        s.tilt = Number(tilt.value) / 100;
        saveSettings(s);
        this.actions.settingsChanged();
      };
    (focus === 'slider' ? slider : body.querySelector<HTMLElement>(`[data-act="${focus}"]`))?.focus();
  }

  private controlsPage() {
    const rows = [
      ['W / ↑', 'Gas (also pulls you off the shoulder)'], ['S / ↓', 'Brake'], ['A D / ← →', 'Steer'],
      ['Shift (hold)', 'Nitro'], ['R', 'Reset your car'], ['V', 'Chase / first-person cockpit'], ['C', 'Hood camera'],
      [', .', 'Radio station'], ['/', 'Skip USB track'], ['+ −', 'Radio volume'], ['Esc or P', 'Pause menu'], ['M · Q', 'Mute · quality'],
      ['Gamepad', 'RT gas · LT brake · A / RB nitro · Y view · LB radio'],
    ];
    if (isMobile)
      rows.splice(0, rows.length,
        ['Tilt', 'Steer, like a wheel'], ['Hold top half', 'Gas'], ['Hold bottom half', 'Brake'],
        ['Double-tap + hold top', 'Nitro'], ['❚❚', 'Pause, recalibrate tilt'], ['◀♪ ♪▶', 'Radio station'],
      );
    this.page(
      `${BRAND}<h3>Controls</h3>
      <div class="keys">${rows.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div>
      <button class="btn small" data-act="back">BACK</button>`,
      { back: () => this.main() },
      () => this.main(),
    );
  }

  private focusables() {
    return [...this.root.querySelectorAll<HTMLElement>('button, input, select')].filter((el) => el.offsetParent);
  }

  private move(step: number) {
    const list = this.focusables();
    const at = list.indexOf(document.activeElement as HTMLElement);
    list[(at + step + list.length) % list.length]?.focus();
    this.actions.sound('hover');
  }

  private key(e: KeyboardEvent) {
    if (!this.visible) return;
    const el = document.activeElement;
    // text boxes keep every key to themselves
    if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== 'range')) return;
    const slider = el instanceof HTMLInputElement;
    if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && !slider)) this.move(1);
    else if (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && !slider)) this.move(-1);
    else if (e.key === 'Escape' && this.back) {
      e.stopImmediatePropagation(); // the game must not also react to this press
      this.back();
    } else return;
    e.preventDefault();
  }

  /** D-pad and A/B on a gamepad. Call once per frame. */
  poll() {
    if (!this.visible) return;
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (!pad) return;
    const pressed = (i: number) => {
      const now = !!pad.buttons[i]?.pressed;
      const fresh = now && !this.padWas[i];
      this.padWas[i] = now;
      return fresh;
    };
    const slider = document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range' ? document.activeElement : null;
    const nudge = (direction: number) => {
      if (!slider) return this.move(direction);
      slider.stepUp(direction);
      slider.dispatchEvent(new Event('input'));
    };
    if (pressed(13)) this.move(1);
    if (pressed(12)) this.move(-1);
    if (pressed(15)) nudge(1);
    if (pressed(14)) nudge(-1);
    if (pressed(0)) (document.activeElement as HTMLElement)?.click();
    if (pressed(1)) this.back?.();
  }
}

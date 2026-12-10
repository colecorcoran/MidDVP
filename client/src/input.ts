// Keyboard and gamepad -> plain InputFrame. The simulation never sees devices.
import type { InputFrame } from '@middvp/shared';

export type Action = 'start' | 'pause' | 'restart' | 'camera' | 'view' | 'mute' | 'quality' | 'prev' | 'next' | 'skip' | 'louder' | 'quieter';

const ACTIONS: Record<string, Action> = {
  Enter: 'start',
  Escape: 'pause',
  KeyP: 'pause',
  KeyR: 'restart',
  KeyC: 'camera',
  KeyV: 'view',
  Comma: 'prev',
  Period: 'next',
  Slash: 'skip',
  Equal: 'louder',
  Minus: 'quieter',
  NumpadAdd: 'louder',
  NumpadSubtract: 'quieter',
  KeyM: 'mute',
  KeyQ: 'quality',
};

export class Input {
  private readonly held = new Set<string>();
  private resetTapped = false;
  private padWas: boolean[] = [];

  constructor(private readonly onAction: (a: Action) => void) {
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return; // typing a name or code
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      if (e.code === 'KeyR') this.resetTapped = true;
      const action = ACTIONS[e.code];
      if (action) this.onAction(action);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.held.clear());
  }

  private pad() {
    return navigator.getGamepads?.().find((p) => p?.connected) ?? null;
  }

  /** Gamepad buttons that act like key presses. Call once per rendered frame. */
  poll() {
    const pad = this.pad();
    if (!pad) return;
    const map: [number, Action][] = [[9, 'pause'], [8, 'pause'], [3, 'view'], [4, 'next'], [2, 'skip']];
    for (const [i, action] of map) {
      if (pad.buttons[i]?.pressed && !this.padWas[i]) this.onAction(action);
      this.padWas[i] = !!pad.buttons[i]?.pressed;
    }
  }

  read(): InputFrame {
    const key = (...codes: string[]) => (codes.some((c) => this.held.has(c)) ? 1 : 0);
    let throttle = key('KeyW', 'ArrowUp');
    let brake = key('KeyS', 'ArrowDown');
    let steer = key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft');
    let nitro = key('ShiftLeft', 'ShiftRight') === 1;
    const pad = this.pad();
    if (pad) {
      const x = pad.axes[0] ?? 0;
      if (Math.abs(x) > 0.12) steer = x;
      throttle = Math.max(throttle, pad.buttons[7]?.value ?? 0);
      brake = Math.max(brake, pad.buttons[6]?.value ?? 0);
      nitro ||= !!(pad.buttons[0]?.pressed || pad.buttons[5]?.pressed); // A or right bumper
    }
    const reset = this.resetTapped;
    this.resetTapped = false;
    return { throttle, brake, steer, nitro, reset };
  }
}

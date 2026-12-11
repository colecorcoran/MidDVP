export interface Settings {
  volume: number; // 0..1
  quality: 'high' | 'low';
  camera: 0 | 1 | 2; // chase, cockpit, hood
  tilt: number; // phone steering sensitivity
}

const KEY = 'middvp.settings';
const DEFAULTS: Settings = { volume: 0.7, quality: 'high', camera: 0, tilt: 1 };

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // private browsing: settings last for this visit only
  }
}

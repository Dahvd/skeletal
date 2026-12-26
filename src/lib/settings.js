// Player settings, kept on this device.
const KEY = 'skeletal:settings:v1';

const DEFAULTS = { seenIntro: false };

export function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    /* fall back to defaults */
  }
  return { ...DEFAULTS, ...saved };
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage disabled: the setting lasts for this visit */
  }
}

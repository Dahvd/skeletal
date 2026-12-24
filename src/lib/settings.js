// Player settings, kept on this device.
const KEY = 'skeletal:settings:v1';

const DEFAULTS = { treeHints: false, seenIntro: false };

export function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    /* fall back to defaults */
  }
  const settings = { ...DEFAULTS, ...saved };
  // A shared link can switch family-tree hints on or off: ?hints=1 or ?hints=0.
  const param = new URLSearchParams(window.location.search).get('hints');
  if (param === '1' || param === '0') {
    settings.treeHints = param === '1';
    saveSettings(settings);
  }
  return settings;
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage disabled: the setting lasts for this visit */
  }
}

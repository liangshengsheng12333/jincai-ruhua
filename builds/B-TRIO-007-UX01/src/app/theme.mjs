import {paperPalettes} from '../shared/paper-palettes.mjs';

const KEY = 'jincai:theme';
export const THEMES = [
  {id: 'plain', name: '素笺', hint: '米白细纹纸'},
  {id: 'antique', name: '金笺', hint: '暖金纸色，细金边'}
];
const DEFAULT_THEME = 'antique';

export function currentTheme() {
  const t = document.documentElement.getAttribute('data-theme');
  return THEMES.some(item => item.id === t) ? t : DEFAULT_THEME;
}

export function applyTheme(id, {persist = true} = {}) {
  if (!THEMES.some(item => item.id === id)) id = DEFAULT_THEME;
  const root = document.documentElement;
  const palette = paperPalettes[id];
  root.dataset.theme = id;
  root.style.setProperty('--paper-color', palette.paper);
  root.style.setProperty('--paper-ink', palette.ink);
  root.style.setProperty('--paper-rule', palette.line);
  root.style.setProperty('--paper-grain', `url("${palette.texture}")`);
  root.style.setProperty('--paper-grain-opacity', String(palette.textureAlpha));
  for (const item of THEMES) {
    const link = document.getElementById('theme-' + item.id);
    if (link) link.disabled = item.id !== id;
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', palette.paper);
  if (persist) {
    try { localStorage.setItem(KEY, id); } catch {}
  }
  for (const button of document.querySelectorAll('.theme-switch__opt')) {
    button.setAttribute('aria-pressed', String(button.dataset.themeSet === id));
  }
  return id;
}

export function createThemeSwitch() {
  const selected = currentTheme();
  const group = document.createElement('div');
  group.className = 'theme-switch';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', '选择纸笺');
  for (const item of THEMES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-switch__opt';
    button.dataset.themeSet = item.id;
    button.setAttribute('aria-pressed', String(selected === item.id));
    button.style.setProperty('--sample-paper', paperPalettes[item.id].paper);
    button.style.setProperty('--sample-rule', paperPalettes[item.id].line);
    button.title = item.hint;
    const span = document.createElement('span');
    span.textContent = item.name;
    button.append(span);
    button.addEventListener('click', () => applyTheme(item.id));
    group.append(button);
  }
  applyTheme(selected, {persist: false});
  return group;
}

// Theme switch: manual (light paper) / cockpit / brass. The choice is applied before
// paint by an inline script in Base.astro; this wires the header buttons, persists the
// choice and tells the sandbox to re-read its colours ('klosop:theme').

const THEMES = ['manual', 'cockpit', 'brass'] as const;
type Theme = (typeof THEMES)[number];
const KEY = 'klosop_theme';
const META: Record<Theme, string> = { manual: '#e9e4d8', cockpit: '#0b0f12', brass: '#120e0b' };

function current(): Theme {
  const t = document.documentElement.dataset.theme as Theme;
  return THEMES.includes(t) ? t : 'manual';
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(KEY, theme); } catch { /* storage blocked */ }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', META[theme]);
  document.querySelectorAll<HTMLButtonElement>('[data-theme-set]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme));
  });
  window.dispatchEvent(new CustomEvent('klosop:theme', { detail: { theme } }));
}

export function initTheme() {
  apply(current());
  document.addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest<HTMLButtonElement>('[data-theme-set]');
    if (b && THEMES.includes(b.dataset.themeSet as Theme)) apply(b.dataset.themeSet as Theme);
  });
}

/**
 * Colour themes for the POS. Each user picks one; it is saved on their profile
 * (profiles.theme) and cached on this device so it shows before sign-in finishes.
 *
 * A theme only swaps colours (background glows, sidebar, accents, paper tints):
 * layout and text colours stay the same, so every theme keeps a light, readable page.
 */
export interface Theme {
  id: string;
  name: string;
  vars: {
    '--glow-1': string; // top-left background glow
    '--glow-2': string; // bottom-right background glow
    '--bg-1': string;
    '--bg-2': string;
    '--bg-3': string;
    '--side': string; // sidebar
    '--accent': string;
    '--accent-soft': string;
    '--lavender': string; // active nav pill, order panel
    '--lavender-2': string;
    '--cart-top': string;
    '--lime': string; // highlights, badges
    '--lime-soft': string;
    '--paper': string;
    '--paper-2': string;
    '--paper-3': string;
    '--line': string;
    '--line-soft': string;
  };
}

export const DEFAULT_THEME = 'lime-lavender';

export const THEMES: Theme[] = [
  {
    id: 'lime-lavender',
    name: 'Lime & Lavender',
    vars: {
      '--glow-1': 'rgba(214, 226, 107, 0.55)', '--glow-2': 'rgba(203, 198, 248, 0.6)',
      '--bg-1': '#e9eec8', '--bg-2': '#eef0e2', '--bg-3': '#e6e5f3', '--side': '#141414',
      '--accent': '#7a6ff0', '--accent-soft': '#e7e4fd', '--lavender': '#cbc6f8', '--lavender-2': '#bdb6f4',
      '--cart-top': '#d6d1fb', '--lime': '#d6e26b', '--lime-soft': '#eef3c4',
      '--paper': '#eef1e0', '--paper-2': '#e5e9cf', '--paper-3': '#d5dbb2', '--line': '#dde0cf', '--line-soft': '#eceee3',
    },
  },
  {
    id: 'peach-rose',
    name: 'Peach & Rose',
    vars: {
      '--glow-1': 'rgba(255, 196, 160, 0.55)', '--glow-2': 'rgba(247, 178, 200, 0.55)',
      '--bg-1': '#fbe6d8', '--bg-2': '#f8efe9', '--bg-3': '#f7dfe7', '--side': '#2a171d',
      '--accent': '#d94f78', '--accent-soft': '#fbe0e8', '--lavender': '#f7c4d3', '--lavender-2': '#f2b0c3',
      '--cart-top': '#fbd6e1', '--lime': '#ffc49a', '--lime-soft': '#ffe8d6',
      '--paper': '#f8ede6', '--paper-2': '#f3e0d5', '--paper-3': '#e8c9b8', '--line': '#ecdcd2', '--line-soft': '#f4ebe5',
    },
  },
  {
    id: 'mint-sky',
    name: 'Mint & Sky',
    vars: {
      '--glow-1': 'rgba(160, 230, 196, 0.55)', '--glow-2': 'rgba(170, 206, 245, 0.6)',
      '--bg-1': '#dcf3e6', '--bg-2': '#eaf2ef', '--bg-3': '#dde9f7', '--side': '#0f2530',
      '--accent': '#2b7fd0', '--accent-soft': '#dbeafb', '--lavender': '#bcd9f7', '--lavender-2': '#a9cdf3',
      '--cart-top': '#cfe4fa', '--lime': '#8fe0b8', '--lime-soft': '#d6f5e5',
      '--paper': '#e8f1ec', '--paper-2': '#d9e9e0', '--paper-3': '#bcd9c8', '--line': '#d3e2da', '--line-soft': '#e5eee9',
    },
  },
  {
    id: 'butter-coral',
    name: 'Butter & Coral',
    vars: {
      '--glow-1': 'rgba(255, 221, 120, 0.55)', '--glow-2': 'rgba(255, 170, 150, 0.55)',
      '--bg-1': '#fbf0c8', '--bg-2': '#f8f1e4', '--bg-3': '#fadcd3', '--side': '#2b1c12',
      '--accent': '#e0573a', '--accent-soft': '#fde1d9', '--lavender': '#ffc8b8', '--lavender-2': '#ffb6a2',
      '--cart-top': '#ffd9cd', '--lime': '#ffd75e', '--lime-soft': '#fff1c2',
      '--paper': '#f8f0de', '--paper-2': '#f1e4c8', '--paper-3': '#e3cfa0', '--line': '#e9dfc9', '--line-soft': '#f3ecdd',
    },
  },
  {
    id: 'aqua-indigo',
    name: 'Aqua & Indigo',
    vars: {
      '--glow-1': 'rgba(150, 222, 230, 0.55)', '--glow-2': 'rgba(176, 178, 245, 0.6)',
      '--bg-1': '#d6f0f2', '--bg-2': '#e8eef3', '--bg-3': '#dfdff8', '--side': '#141a3c',
      '--accent': '#4a53d4', '--accent-soft': '#e1e2fb', '--lavender': '#c5c8f6', '--lavender-2': '#b2b6f2',
      '--cart-top': '#d3d5f9', '--lime': '#8edde4', '--lime-soft': '#d3f3f5',
      '--paper': '#e7eef2', '--paper-2': '#d8e4ea', '--paper-3': '#b9cfd9', '--line': '#d2dee4', '--line-soft': '#e4ebef',
    },
  },
  {
    id: 'matcha-oat',
    name: 'Matcha & Oat',
    vars: {
      '--glow-1': 'rgba(190, 220, 140, 0.55)', '--glow-2': 'rgba(240, 220, 180, 0.6)',
      '--bg-1': '#e3eccb', '--bg-2': '#f1eee3', '--bg-3': '#f2e6cf', '--side': '#1d2716',
      '--accent': '#5c8a35', '--accent-soft': '#e6efd6', '--lavender': '#e9dcbc', '--lavender-2': '#dfcea6',
      '--cart-top': '#f1e7cf', '--lime': '#bcd97f', '--lime-soft': '#e6f0cc',
      '--paper': '#f0eee0', '--paper-2': '#e5e2cc', '--paper-3': '#d3cda8', '--line': '#e0dccb', '--line-soft': '#eceadf',
    },
  },
  {
    id: 'berry-grape',
    name: 'Berry & Grape',
    vars: {
      '--glow-1': 'rgba(244, 170, 210, 0.55)', '--glow-2': 'rgba(196, 172, 242, 0.6)',
      '--bg-1': '#f6dcec', '--bg-2': '#f1ebf3', '--bg-3': '#e5dcf7', '--side': '#23122d',
      '--accent': '#9a46cf', '--accent-soft': '#efe2fb', '--lavender': '#dcc8f6', '--lavender-2': '#cfb4f2',
      '--cart-top': '#e6d6f9', '--lime': '#f6b0d4', '--lime-soft': '#fbe0ee',
      '--paper': '#f2eaf1', '--paper-2': '#e9dbe8', '--paper-3': '#d6bdd4', '--line': '#e4d7e3', '--line-soft': '#efe7ee',
    },
  },
  {
    id: 'reggae',
    name: 'Reggae',
    vars: {
      '--glow-1': 'rgba(92, 184, 92, 0.5)', '--glow-2': 'rgba(250, 205, 60, 0.55)',
      '--bg-1': '#d9efcf', '--bg-2': '#f6f1d8', '--bg-3': '#fbe0cf', '--side': '#0f2a17',
      '--accent': '#d0342c', '--accent-soft': '#fbdcd6', '--lavender': '#bfe3a8', '--lavender-2': '#a6d68a',
      '--cart-top': '#d4edc4', '--lime': '#f7c531', '--lime-soft': '#fdefb8',
      '--paper': '#f1f1de', '--paper-2': '#e6e9c9', '--paper-3': '#cfd9a6', '--line': '#dfe2c8', '--line-soft': '#ecede0',
    },
  },
  {
    id: 'stone-slate',
    name: 'Stone & Slate',
    vars: {
      '--glow-1': 'rgba(220, 218, 208, 0.6)', '--glow-2': 'rgba(200, 206, 216, 0.6)',
      '--bg-1': '#ecebe6', '--bg-2': '#f2f2ef', '--bg-3': '#e3e6eb', '--side': '#1c1f24',
      '--accent': '#4b5563', '--accent-soft': '#e5e8ed', '--lavender': '#d5d9e0', '--lavender-2': '#c6ccd5',
      '--cart-top': '#e1e4ea', '--lime': '#e2dfcf', '--lime-soft': '#efede4',
      '--paper': '#eeeee9', '--paper-2': '#e3e3dc', '--paper-3': '#cfcfc4', '--line': '#dcdcd4', '--line-soft': '#eaeae5',
    },
  },
];

const STORAGE_KEY = 'tb-theme';

export function findTheme(id: string | null | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME)!;
}

export function getCachedThemeId(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** Paint the page with a theme and remember it on this device. */
export function applyTheme(id: string | null | undefined) {
  const theme = findTheme(id);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(theme.vars)) root.style.setProperty(k, v);
  root.dataset.theme = theme.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.vars['--side']);
  try {
    localStorage.setItem(STORAGE_KEY, theme.id);
  } catch {
    /* private mode — theme still applies for this visit */
  }
}

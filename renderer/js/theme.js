(function (global) {
  'use strict';

  const THEMES = {
    'firouzeh-dark': {
      label: 'Firouzeh Dark (فیروزه‌ای تیره)',
      ui: {
        bg: '#0b111b',
        surface: '#111b2b',
        surfaceAlt: '#162338',
        border: '#1e324d',
        text: '#e6edf5',
        muted: '#8fa3bd',
        accent: '#2dd4bf',
        accentFg: '#06211f',
        gold: '#e9b949',
        danger: '#f87171',
      },
      term: {
        background: '#0b111b',
        foreground: '#e6edf5',
        cursor: '#2dd4bf',
        selectionBackground: 'rgba(45, 212, 191, 0.28)',
        black: '#162338',
        red: '#f87171',
        green: '#34d399',
        yellow: '#e9b949',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#2dd4bf',
        white: '#e6edf5',
      },
    },
    'firouzeh-light': {
      label: 'Firouzeh Light (فیروزه‌ای روشن)',
      ui: {
        bg: '#f5f8fb',
        surface: '#ffffff',
        surfaceAlt: '#eaf1f7',
        border: '#cddae6',
        text: '#102437',
        muted: '#52677d',
        accent: '#0f766e',
        accentFg: '#ffffff',
        gold: '#b45309',
        danger: '#dc2626',
      },
      term: {
        background: '#ffffff',
        foreground: '#102437',
        cursor: '#0f766e',
        selectionBackground: 'rgba(15, 118, 110, 0.22)',
        black: '#102437',
        red: '#dc2626',
        green: '#059669',
        yellow: '#b45309',
        blue: '#2563eb',
        magenta: '#7c3aed',
        cyan: '#0f766e',
        white: '#f8fafc',
      },
    },
    midnight: {
      label: 'Midnight (نیمه‌شب کلاسیک)',
      ui: {
        bg: '#0d1117',
        surface: '#161b22',
        surfaceAlt: '#1f2630',
        border: '#30363d',
        text: '#e6edf3',
        muted: '#8b949e',
        accent: '#58a6ff',
        accentFg: '#081321',
        gold: '#d29922',
        danger: '#f85149',
      },
      term: {
        background: '#0d1117',
        foreground: '#e6edf3',
        cursor: '#58a6ff',
        selectionBackground: 'rgba(88, 166, 255, 0.28)',
      },
    },
    dim: {
      label: 'Dim (طوسی مدرن)',
      ui: {
        bg: '#1a1d24',
        surface: '#222630',
        surfaceAlt: '#2b303c',
        border: '#3a4052',
        text: '#dce1ec',
        muted: '#939db5',
        accent: '#7aa2f7',
        accentFg: '#101522',
        gold: '#e0af68',
        danger: '#f7768e',
      },
      term: {
        background: '#1a1d24',
        foreground: '#dce1ec',
        cursor: '#7aa2f7',
        selectionBackground: 'rgba(122, 162, 247, 0.28)',
      },
    },
    light: {
      label: 'Light (روشن ساده)',
      ui: {
        bg: '#f8fafc',
        surface: '#ffffff',
        surfaceAlt: '#f1f5f9',
        border: '#e2e8f0',
        text: '#0f172a',
        muted: '#64748b',
        accent: '#2563eb',
        accentFg: '#ffffff',
        gold: '#d97706',
        danger: '#dc2626',
      },
      term: {
        background: '#ffffff',
        foreground: '#0f172a',
        cursor: '#2563eb',
        selectionBackground: 'rgba(37, 99, 235, 0.22)',
      },
    },
    dracula: {
      label: 'Dracula (دراکولا)',
      ui: {
        bg: '#282a36',
        surface: '#2f3241',
        surfaceAlt: '#383b4d',
        border: '#44475a',
        text: '#f8f8f2',
        muted: '#9aa2c8',
        accent: '#bd93f9',
        accentFg: '#1d1e27',
        gold: '#f1fa8c',
        danger: '#ff5555',
      },
      term: {
        background: '#282a36',
        foreground: '#f8f8f2',
        cursor: '#ff79c6',
        selectionBackground: 'rgba(189, 147, 249, 0.30)',
      },
    },
    solarized: {
      label: 'Solarized Dark (سولارایزد)',
      ui: {
        bg: '#002b36',
        surface: '#073642',
        surfaceAlt: '#0c4250',
        border: '#1c5461',
        text: '#eee8d5',
        muted: '#93a1a1',
        accent: '#2aa198',
        accentFg: '#002b36',
        gold: '#b58900',
        danger: '#dc322f',
      },
      term: {
        background: '#002b36',
        foreground: '#839496',
        cursor: '#2aa198',
        selectionBackground: 'rgba(42, 161, 152, 0.28)',
      },
    },
    gruvbox: {
      label: 'Gruvbox Dark (گرووباکس)',
      ui: {
        bg: '#282828',
        surface: '#32302f',
        surfaceAlt: '#3c3836',
        border: '#504945',
        text: '#ebdbb2',
        muted: '#a89984',
        accent: '#fabd2f',
        accentFg: '#282828',
        gold: '#fe8019',
        danger: '#fb4934',
      },
      term: {
        background: '#282828',
        foreground: '#ebdbb2',
        cursor: '#fabd2f',
        selectionBackground: 'rgba(250, 189, 47, 0.28)',
      },
    },
  };

  function applyTheme(name) {
    const theme = THEMES[name] || THEMES['firouzeh-dark'];
    const root = document.documentElement;
    root.setAttribute('data-theme', THEMES[name] ? name : 'firouzeh-dark');
    for (const [k, v] of Object.entries(theme.ui)) {
      root.style.setProperty(`--${k}`, v);
    }
    try {
      localStorage.setItem('persiassh-theme', THEMES[name] ? name : 'firouzeh-dark');
    } catch (_) {}
    return theme;
  }

  function getSavedTheme() {
    try {
      const t = localStorage.getItem('persiassh-theme');
      return t && THEMES[t] ? t : 'firouzeh-dark';
    } catch (_) {
      return 'firouzeh-dark';
    }
  }

  global.PersiaThemes = { THEMES, applyTheme, getSavedTheme };
})(window);

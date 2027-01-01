/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      screens: {
        // Desktop layout = wide screen OR a mouse/trackpad device (so browser zoom 125-200% keeps it)
        lg: { raw: '(min-width: 1024px), (hover: hover) and (pointer: fine) and (min-width: 800px)' },
        // Strict desktop layout: 1024px and wider only. Tablets stay as they are.
        desk: '1024px',
        // Wide desktop: 4-column library grid.
        wide: '1200px'
      },
      colors: {
        // ---- Design tokens (see src/index.css for the light/dark values) ----
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        surface2: 'rgb(var(--surface-2) / <alpha-value>)',
        surface3: 'rgb(var(--surface-3) / <alpha-value>)',
        raised: 'rgb(var(--raised) / <alpha-value>)',
        fg: 'rgb(var(--fg) / <alpha-value>)',
        muted: 'rgb(var(--muted) / <alpha-value>)',
        faint: 'rgb(var(--faint) / <alpha-value>)',
        hairline: 'rgb(var(--line) / <alpha-value>)',
        edge: 'rgb(var(--border))',
        accent: 'rgb(var(--brand) / <alpha-value>)',
        'brand-accent': 'rgb(var(--brand-accent) / <alpha-value>)',
        solid: 'rgb(var(--brand-solid) / <alpha-value>)',
        brand2: 'rgb(var(--brand-2) / <alpha-value>)',
        deal: 'rgb(var(--deal) / <alpha-value>)',
        ondeal: 'rgb(var(--on-deal) / <alpha-value>)',
        onbrand: 'rgb(var(--on-brand) / <alpha-value>)',
        onink: 'rgb(var(--on-ink) / <alpha-value>)',
        tint: 'rgb(var(--brand) / <alpha-value>)',
        ok: 'rgb(var(--success) / <alpha-value>)',
        warn: 'rgb(var(--warning) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
        info: 'rgb(var(--info) / <alpha-value>)',
        verified: 'rgb(var(--verified) / <alpha-value>)',
        'verified-solid': 'rgb(var(--verified-solid) / <alpha-value>)',
        'ok-solid': 'rgb(var(--ok-solid) / <alpha-value>)',
        'warn-solid': 'rgb(var(--warn-solid) / <alpha-value>)',
        'danger-solid': 'rgb(var(--danger-solid) / <alpha-value>)',
        'info-solid': 'rgb(var(--info-solid) / <alpha-value>)',
        scrim: 'rgb(var(--scrim) / <alpha-value>)',
        inkcard: 'rgb(var(--ink-card) / <alpha-value>)',
        // White glass that stays white in both themes (controls on artwork).
        chip: 'rgb(var(--chip) / <alpha-value>)',
        onchip: 'rgb(var(--on-chip) / <alpha-value>)',

        // ---- Legacy scales (kept so untouched admin screens still compile) ----
        // Legacy fixed scales: only the admin tool still uses them. Admin is a
        // deliberately light desktop surface (see .theme-light in index.css),
        // so these stay pinned instead of following the app theme.
        brand: {
          50:  '#eef8f3', 100: '#d6efe2', 200: '#b3e5c6', 300: '#7fd0a1',
          400: '#47b57a', 500: '#1f9d55', 600: '#178a49', 700: '#0f7038',
          800: '#0b5828', 900: '#0a4a26'
        },
        ink: {
          50:  '#f6f5f2',
          100: '#ecebe6',
          200: '#dedcd5',
          300: '#9a9aa1',
          400: '#6b6b72',
          500: '#4a4a50',
          600: '#2a2a2e',
          700: '#1b1b1e',
          900: '#111113'
        }
      },
      borderRadius: {
        tile: '20px',
        bento: '28px',
        hero: '34px'
      },
      fontFamily: {
        sans: [
          '-apple-system', 'BlinkMacSystemFont', 'SF Pro Text', 'Inter',
          'Noto Sans Ethiopic', 'system-ui', 'sans-serif'
        ]
      },
      boxShadow: {
        soft: '0 1px 2px rgba(17,17,19,0.04), 0 10px 30px -18px rgba(17,17,19,0.25)',
        lift: '0 2px 6px rgba(17,17,19,0.05), 0 24px 48px -28px rgba(17,17,19,0.35)',
        float: '0 16px 44px -18px rgba(17,17,19,0.35)',
        'apple': '0 2px 8px rgba(0, 0, 0, 0.04), 0 1px 2px rgba(0, 0, 0, 0.02)',
        'apple-lg': '0 12px 32px rgba(0, 0, 0, 0.08), 0 2px 6px rgba(0, 0, 0, 0.04)'
      },
      letterSpacing: {
        'tight': '-0.02em',
        'tighter': '-0.035em'
      },
      transitionTimingFunction: {
        spring: 'cubic-bezier(0.22, 1, 0.36, 1)',
        ios: 'cubic-bezier(0.32, 0.72, 0, 1)'
      }
    }
  },
  plugins: []
};

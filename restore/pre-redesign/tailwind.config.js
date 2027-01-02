/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      screens: {
        // Desktop layout = wide screen OR a mouse/trackpad device (so browser zoom 125-200% keeps it)
        lg: { raw: '(min-width: 1024px), (hover: hover) and (pointer: fine) and (min-width: 800px)' }
      },
      colors: {
        brand: {
          50:  '#eef8f3', 100: '#d6efe2', 200: '#b3e5c6', 300: '#7fd0a1',
          400: '#47b57a', 500: '#1f9d55', 600: '#178a49', 700: '#0f7038',
          800: '#0b5828', 900: '#0a4a26'
        },
        ink: {
          50:  '#f5f5f7', /* Apple's off-white background */
          100: '#e8e8ed',
          200: '#d2d2d7',
          300: '#86868b',
          400: '#6e6e73',
          500: '#424245',
          600: '#1d1d1f', /* Apple's main text color */
          900: '#000000'
        }
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', 'Inter', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        'apple': '0 2px 8px rgba(0, 0, 0, 0.04), 0 1px 2px rgba(0, 0, 0, 0.02)',
        'apple-lg': '0 12px 32px rgba(0, 0, 0, 0.08), 0 2px 6px rgba(0, 0, 0, 0.04)',
        'float': '0 8px 24px rgba(0, 0, 0, 0.06)'
      },
      letterSpacing: {
        'tight': '-0.02em',
        'tighter': '-0.04em'
      }
    }
  },
  plugins: []
};

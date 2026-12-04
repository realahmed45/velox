import type { Config } from 'tailwindcss';

// VELOX brand: charcoal + gold, sharp edges (no rounded corners anywhere).
const config: Config = {
  content: ['./src/**/*.{ts,tsx,mdx}', './content/**/*.mdx'],
  theme: {
    borderRadius: { none: '0', DEFAULT: '0', sm: '0', md: '0', lg: '0', xl: '0', '2xl': '0', '3xl': '0', full: '9999px' },
    extend: {
      colors: {
        ink: { DEFAULT: '#0e0e10', 900: '#0e0e10', 800: '#151518', 700: '#1c1c21', 600: '#26262c', 500: '#34343c' },
        gold: { DEFAULT: '#c5a358', light: '#e2cc8f', dark: '#9a7c3a' },
        bone: { DEFAULT: '#f3efe6', muted: '#a8a397', dim: '#77736a' },
        ok: '#5fae7a',
        warn: '#d9a441',
        bad: '#d9604c',
      },
      fontFamily: { sans: ['var(--font-inter)', 'system-ui', 'sans-serif'] },
      maxWidth: { site: '72rem' },
    },
  },
  plugins: [],
};
export default config;

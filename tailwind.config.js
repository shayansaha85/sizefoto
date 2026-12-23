const v = (name) => `hsl(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      // Classic prodwok tokens; values live in src/index.css so they flip with .dark
      colors: {
        ink: v('ink'), muted: v('muted'), line: v('line'), surface: v('surface'),
        card: v('card'), tint: v('tint'), night: v('night'),
        ok: { DEFAULT: v('ok'), soft: v('ok-soft') },
        warn: { DEFAULT: v('warn'), soft: v('warn-soft') },
        bad: { DEFAULT: v('bad'), soft: v('bad-soft') },
        brand: { DEFAULT: v('brand'), hover: v('brand-hover'), soft: v('brand-soft'), glow: 'hsl(228 81% 62% / <alpha-value>)' },
      },
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"SF Pro Display"', '"Inter Variable"', 'Inter', 'system-ui', '"Segoe UI"', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,.04), 0 1px 1px rgba(16,24,40,.02)',
        lift: '0 12px 32px -12px rgba(16,24,40,.18), 0 2px 6px rgba(16,24,40,.05)',
      },
      keyframes: {
        rise: { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
        pop: { '0%': { transform: 'scale(.6)', opacity: '0' }, '60%': { transform: 'scale(1.12)' }, '100%': { transform: 'scale(1)', opacity: '1' } },
        scan: { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(100%)' } },
        squeeze: { '0%,22%': { transform: 'scale(1)' }, '45%,78%': { transform: 'scale(.64)' }, '100%': { transform: 'scale(1)' } },
        toast: { from: { opacity: '0', transform: 'translate(-50%, 12px) scale(.98)' }, to: { opacity: '1', transform: 'translate(-50%, 0)' } },
      },
      animation: {
        rise: 'rise 320ms cubic-bezier(.2,.8,.2,1) both',
        pop: 'pop 300ms cubic-bezier(.2,.8,.2,1) both',
        scan: 'scan 1.1s ease-in-out infinite',
        squeeze: 'squeeze 4.2s cubic-bezier(.65,0,.35,1) infinite',
        toast: 'toast 260ms cubic-bezier(.2,.8,.2,1) both',
      },
    },
  },
  plugins: [],
};

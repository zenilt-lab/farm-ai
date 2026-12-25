/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        farm: {
          primary: '#15803D',
          'primary-dark': '#14532D',
          secondary: '#22C55E',
          accent: '#A16207',
          'accent-soft': '#FEF3C7',
          bg: '#F0FDF4',
          surface: '#FFFFFF',
          border: '#BBF7D0',
          muted: '#475569',
          danger: '#DC2626',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans Gujarati', 'Noto Sans Devanagari', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '1.25rem',
        pill: '9999px',
      },
      boxShadow: {
        soft: '0 8px 24px -8px rgba(20, 83, 45, 0.12)',
        float: '0 14px 32px -10px rgba(21, 128, 61, 0.35)',
      },
    },
  },
  plugins: [],
};

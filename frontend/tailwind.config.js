/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          '"Inter"',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      colors: {
        abyss: {
          950: '#07101d',
          900: '#0b111a',
          850: '#0b1628',
          800: '#10243d',
          700: '#173254',
        },
      },
      boxShadow: {
        'glow-sky': '0 0 22px rgba(56, 189, 248, 0.38)',
        'glow-cyan': '0 0 28px rgba(34, 211, 238, 0.45)',
        'glass-panel': '0 10px 36px rgba(2, 10, 24, 0.55)',
      },
    },
  },
  plugins: [],
}

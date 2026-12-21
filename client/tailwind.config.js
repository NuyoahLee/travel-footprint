/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: {
          50: '#fffdf7',
          100: '#fbf7eb',
          200: '#f3edde',
          300: '#e7ddca',
          400: '#d6c8b0',
          500: '#bca987',
        },
        ink: {
          900: '#1e3026',
          800: '#293e31',
          700: '#3b5041',
          600: '#516555',
          500: '#6c7e6c',
          400: '#8e9e8a',
          300: '#b1bda9',
        },
        brick: {
          500: '#dd844d',
          600: '#c86b38',
          700: '#9f5126',
          100: '#f5e3d3',
        },
        sage: {
          500: '#6f8a67',
          600: '#587451',
          100: '#e4ebde',
        },
        sand: '#d7b779',
      },
      fontFamily: {
        serif: [
          '"Noto Serif SC"',
          '"Source Han Serif SC"',
          '"Songti SC"',
          'STSong',
          'SimSun',
          'serif',
        ],
        sans: [
          '"PingFang SC"',
          '"Microsoft YaHei"',
          '"Noto Sans SC"',
          'system-ui',
          'sans-serif',
        ],
        hand: ['"Kaiti SC"', 'KaiTi', 'STKaiti', '"FangSong"', 'serif'],
      },
      boxShadow: {
        paper: '0 18px 45px -22px rgba(63, 49, 32, 0.35), 0 2px 6px rgba(63, 49, 32, 0.08)',
        card: '0 10px 30px -18px rgba(63, 49, 32, 0.45)',
      },
    },
  },
  plugins: [],
}

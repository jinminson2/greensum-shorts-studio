/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: '#0b0d10',
          panel: '#12151a',
          panel2: '#171b21',
          line: '#262c35',
          line2: '#333b46',
          text: '#e6e9ee',
          dim: '#8b95a3',
          green: '#22c55e',
          greenDark: '#16a34a',
          amber: '#f5b544',
          red: '#ef4444',
          blue: '#5aa9ff',
        },
      },
      fontFamily: {
        sans: [
          'Pretendard Variable',
          'Pretendard',
          'Apple SD Gothic Neo',
          'Malgun Gothic',
          'system-ui',
          'sans-serif',
        ],
      },
      fontSize: {
        '2xs': ['10px', '14px'],
      },
    },
  },
  plugins: [],
}

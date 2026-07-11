/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          500: '#F23048', // Red button
          600: '#D92A3F', // Red button hover
          700: '#B02030', // Darker border for button
          800: '#8A1824',
          900: '#63101A',
        },
        surface: {
          DEFAULT: '#FDFBF7',
          50: '#FDFBF7',   // 1st shade (Background)
          100: '#FBE8D5',  // 2nd shade (Cards)
          200: '#EBC4A3',  // 3rd shade (Borders)
          300: '#D9B08B',  // 3rd shade darker (Hover borders)
          800: '#4A3F35',  // Secondary Text
          900: '#2A241F',  // Primary Text
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fadeIn 0.2s ease-in-out',
        'slide-in': 'slideIn 0.3s ease-out',
      },
      keyframes: {
        fadeIn: { from: { opacity: '0' }, to: { opacity: '1' } },
        slideIn: { from: { transform: 'translateX(100%)' }, to: { transform: 'translateX(0)' } },
      },
    },
  },
  plugins: [],
};

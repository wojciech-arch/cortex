export default {
  content: ['./index.html', './src/**/*.tsx', '../../packages/**/src/**/*.tsx'],
  theme: {
    extend: {
      keyframes: {
        'aporia-flip': {
          '0%': { transform: 'rotateY(90deg)', opacity: '0' },
          '100%': { transform: 'rotateY(0)', opacity: '1' },
        },
      },
    },
  },
  plugins: [],
};

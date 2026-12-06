export default {
  content: ['./index.html', './src/**/*.tsx', '../../packages/platform/*/src/**/*.tsx', '../../packages/apps/*/src/**/*.tsx'],
  theme: {
    extend: {
      colors: {
        'ap-bg': 'var(--aporia-bg)',
        'ap-ink': 'var(--aporia-ink)',
        'ap-muted': 'var(--aporia-muted)',
        'ap-line': 'var(--aporia-line)',
        'ap-accent': 'var(--aporia-accent)',
        'ap-card': 'var(--aporia-card)',
        'ap-alert': 'var(--aporia-alert)',
        'ap-label': 'var(--aporia-label)',
      },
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

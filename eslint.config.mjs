import antfu from '@antfu/eslint-config'

export default antfu(
  {
    formatters: true,
    vue: true,
    ignores: ['src/assets/world-pacific-svg.json', 'src/assets/offline-icons.json'],
  },
  {
    files: ['build/**/*.ts'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error', 'info'] }],
    },
  },
)

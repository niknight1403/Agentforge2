const globals = Object.fromEntries([
  'AbortSignal', 'Buffer', 'Response', 'TextDecoder', 'URL', 'console', 'fetch', 'performance',
  'process', 'structuredClone',
].map(name => [name, 'readonly']));

export default [
  {
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals },
    rules: {
      'no-undef': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-unreachable': 'error',
      'no-dupe-keys': 'error',
      'no-case-declarations': 'error',
      'no-unsafe-finally': 'error',
      'no-constant-binary-expression': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
    },
  },
];

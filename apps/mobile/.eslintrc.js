/**
 * Mobile lint. Kept deliberately small: TypeScript's own checks (tsc --noEmit) catch the type
 * errors; this catches the mistakes tsc lets through (unused code, broken hook rules).
 */
module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 'latest', sourceType: 'module', ecmaFeatures: { jsx: true } },
  plugins: ['@typescript-eslint', 'react-hooks'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  env: { es2022: true, node: true },
  ignorePatterns: ['node_modules/', 'android/', 'ios/'],
  rules: {
    'no-undef': 'off', // TypeScript does this, and knows the React Native globals
    // warn for now: 31 old unused names, cleaned up screen by screen as each one is touched (P2.4+)
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'warn',
    '@typescript-eslint/no-require-imports': 'off',
  },
};

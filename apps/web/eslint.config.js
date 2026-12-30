import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    // Entry points mounted by Vite: they render the app and export nothing,
    // so the Fast Refresh export rule does not apply to them.
    files: ['src/_Main/**/*.tsx', 'till/src/*.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    // Playwright fixtures call a function named `use`, which is not React's `use` hook.
    files: ['test/playwright/**/*.ts'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  },
])

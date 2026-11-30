import js from '@eslint/js'
import { vueTsConfigs, withVueTs } from '@vue/eslint-config-typescript'
import eslintConfigPrettier from 'eslint-config-prettier'
import pluginVue from 'eslint-plugin-vue'
import globals from 'globals'

export default withVueTs(
  { ignores: ['dist/**', 'coverage/**', 'src/api/generated/**'] },
  {
    files: ['**/*.{js,mjs,cjs}'],
    rules: js.configs.recommended.rules,
  },
  pluginVue.configs['flat/essential'],
  vueTsConfigs.recommended,
  {
    files: ['src/**/*.{js,ts,vue}'],
    languageOptions: { globals: globals.browser },
    rules: { eqeqeq: 'error' },
  },
  eslintConfigPrettier,
)

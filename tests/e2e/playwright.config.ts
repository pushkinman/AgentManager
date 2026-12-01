import { defineConfig } from '@playwright/test'
export default defineConfig({ testDir: '.', timeout: 60000, workers: 1, outputDir: '../../test-results', reporter: 'line' })

import { defineConfig } from '@playwright/test'
export default defineConfig({ testDir: '.', timeout: 180000, workers: 1, outputDir: '../../test-results', reporter: 'line' })

const { defineConfig } = require('@playwright/test')

module.exports = defineConfig({
  testDir: 'tests',
  workers: 2,
  reporter: 'list',
  use: { browserName: 'chromium', actionTimeout: 10000, viewport: { width: 1200, height: 900 } }
})

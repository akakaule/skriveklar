const { defineConfig } = require('@playwright/test')

module.exports = defineConfig({
  testDir: 'tests',
  workers: 2,
  reporter: 'list',
  use: { browserName: 'chromium', viewport: { width: 1200, height: 900 } }
})

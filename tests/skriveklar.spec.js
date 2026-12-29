const { test, expect } = require('@playwright/test')
const path = require('node:path')

const address = 'http://skriveklar.test/'
const reportage = 0
const debate = 9

// Serves index.html from disk, so no web server is needed. Every other request is refused.
test.beforeEach(async ({ context }) => {
  await context.route('**/*', route =>
    route.request().url() === address
      ? route.fulfill({ path: path.join(__dirname, '..', 'index.html'), contentType: 'text/html' })
      : route.abort())
})

async function openTab(context, { deaf = false } = {}) {
  const page = await context.newPage()
  // A sleeping tab hears nothing about changes made in other tabs.
  if (deaf) await page.addInitScript(() => {
    for (const name of ['storage', 'focus', 'pageshow']) window.addEventListener(name, e => e.stopImmediatePropagation(), true)
    document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true)
  })
  await page.goto(address)
  return page
}

const chooseType = (page, i) => page.evaluate(i => easy.chooseType(i), i)
const field = (page, i) => page.locator('#draft' + i)
const other = page => page.locator('#otherVersion')

test('drafts for two text types survive writing in two tabs', async ({ context }) => {
  const a = await openTab(context)
  const b = await openTab(context)
  await chooseType(b, reportage)
  await field(b, 0).fill('Skrevet i fane B')
  await chooseType(a, debate)
  await field(a, 0).fill('Skrevet i fane A')

  const c = await openTab(context)
  await chooseType(c, reportage)
  await expect(field(c, 0)).toHaveValue('Skrevet i fane B')
  await chooseType(c, debate)
  await expect(field(c, 0)).toHaveValue('Skrevet i fane A')
})

test('a tab shows what another tab wrote in the same draft', async ({ context }) => {
  const a = await openTab(context)
  const b = await openTab(context)
  await field(b, 0).fill('Første del fra fane B')
  await expect(field(a, 0)).toHaveValue('Første del fra fane B')
  await expect(a.locator('#notice')).toContainText('anden fane')
  await field(a, 1).fill('Anden del fra fane A')

  await expect(field(b, 1)).toHaveValue('Anden del fra fane A')
  await b.reload()
  await expect(field(b, 0)).toHaveValue('Første del fra fane B')
  await expect(field(b, 1)).toHaveValue('Anden del fra fane A')
})

test('an open window keeps its words when another tab changes the draft', async ({ context }) => {
  const a = await openTab(context)
  const b = await openTab(context)
  await a.evaluate(() => easy.custom())
  await a.locator('#ownTask').fill('Opgave, der ikke er gemt endnu')
  await field(b, 0).fill('Fra fane B')
  await expect(field(a, 0)).toHaveValue('Fra fane B')
  await expect(a.locator('#ownTask')).toBeVisible()
  await expect(a.locator('#ownTask')).toHaveValue('Opgave, der ikke er gemt endnu')
})

test('two different versions are both kept until the student decides', async ({ context }) => {
  const a = await openTab(context, { deaf: true })
  const b = await openTab(context)
  await field(a, 0).focus()
  await field(b, 0).fill('Udgaven fra fane B')
  await a.keyboard.type('Udgaven fra fane A')
  await expect(other(a)).toContainText('Udgaven fra fane B')

  await a.reload()
  await expect(field(a, 0)).toHaveValue('Udgaven fra fane A')
  await expect(other(a)).toContainText('Udgaven fra fane B')
  await a.getByRole('button', { name: 'Sæt den ind i min tekst' }).click()
  await expect(other(a)).toBeHidden()
  await a.reload()
  await expect(other(a)).toBeHidden()
  await expect(field(a, 0)).toHaveValue('Udgaven fra fane A')
  await expect(field(a, 3)).toHaveValue('Udgaven fra fane B')
})

test('looking around in an old tab does not bring old text back', async ({ context }) => {
  const a = await openTab(context, { deaf: true })
  const b = await openTab(context)
  await field(b, 0).fill('Den nye tekst')
  await a.evaluate(() => { easy.go(0); easy.go(3) })
  await expect(field(a, 0)).toHaveValue('Den nye tekst')
  await b.reload()
  await expect(field(b, 0)).toHaveValue('Den nye tekst')
})

test('drafts saved by the earlier version still open', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(([i, k]) => {
    const draft = (first, task) => ({ parts: [first, '', '', ''], txt: first, task, free: false, marks: {}, checks: {} })
    localStorage.clear()
    localStorage.setItem('skriv9v1', JSON.stringify({ [i]: draft('Gammel reportage', ''), [k]: draft('Gammelt indlæg', 'Lærerens opgave') }))
    localStorage.setItem('skriv9last', k)
  }, [reportage, debate])
  await page.reload()
  await expect(field(page, 0)).toHaveValue('Gammelt indlæg')
  await expect(page.locator('#etask')).toHaveText('Lærerens opgave')
  await chooseType(page, reportage)
  await expect(field(page, 0)).toHaveValue('Gammel reportage')
})

test('a draft the student deletes stays deleted', async ({ context }) => {
  const page = await openTab(context)
  await field(page, 0).fill('Skal væk')
  page.on('dialog', dialog => dialog.accept())
  await page.evaluate(() => easy.reset())
  await page.reload()
  await expect(field(page, 0)).toHaveValue('')
})

test('"Brug øvelsen" asks before it removes the own assignment', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => easy.custom())
  await page.locator('#ownTask').fill('Lærerens opgave')
  await page.getByRole('button', { name: 'Brug opgaven' }).click()

  let question = ''
  page.once('dialog', dialog => { question = dialog.message(); return dialog.dismiss() })
  await page.getByRole('button', { name: 'Skift opgave' }).click()
  await page.getByRole('button', { name: 'Brug øvelsen' }).click()
  expect(question).toContain('din egen opgave')
  await page.reload()
  await expect(page.locator('#etask')).toHaveText('Lærerens opgave')

  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Skift opgave' }).click()
  await page.getByRole('button', { name: 'Brug øvelsen' }).click()
  await expect(page.locator('#etask')).not.toHaveText('Lærerens opgave')
})

test('all 38 text types open in every view', async ({ context }) => {
  const page = await openTab(context)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const names = await page.evaluate(() => data.map(type => type.name))
  expect(names).toHaveLength(38)
  for (const [i, name] of names.entries()) {
    await chooseType(page, i)
    await expect(page.locator('#simple h1')).toHaveText(name)
    for (const view of [0, 1, 2, 3]) {
      await page.evaluate(view => easy.go(view), view)
      await expect(page.locator('#ework h2').first()).not.toBeEmpty()
    }
  }
  expect(errors).toEqual([])
})

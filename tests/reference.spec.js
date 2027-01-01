const { test, expect } = require('@playwright/test')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const address = 'http://skriveklar.test/'
const file = path.join(__dirname, '..', 'index.html')
const reportage = 0
const news = 1
const debate = 9
const portrait = 3
const types = [[reportage, 'Reportage'], [news, 'Nyhedsartikel'], [debate, 'Debatindlæg']]
const headings = ['Hvad er det, og hvornår bruges det?', 'Hvem skriver til hvem?', 'Typiske byggesten', 'To eksempler', 'Hvad virker her?', 'Forveksles let med', 'Læs ægte tekster']
const steps = /trin for trin|fire trin|\btrin\b/i

test.beforeEach(async ({ context }) => {
  await context.route('http*://**/*', route =>
    route.request().url() === address ? route.fulfill({ path: file, contentType: 'text/html' }) : route.abort())
})

async function openTab(context, { deaf = false } = {}) {
  const page = await context.newPage()
  if (deaf) await page.addInitScript(() => {
    for (const name of ['storage', 'focus', 'pageshow']) window.addEventListener(name, e => e.stopImmediatePropagation(), true)
    document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true)
  })
  await page.goto(address)
  return page
}

const chooseType = (page, i) => page.evaluate(i => easy.chooseType(i), i)
const nav = (page, name) => page.locator('#enav').getByRole('button', { name, exact: true }).click()
const field = page => page.getByLabel('Din tekst', { exact: true })
const raw = (page, i) => page.evaluate(i => localStorage.getItem('skriv9d' + i), i)

// Printing only fills the sheet here; no print window opens.
const printReference = async page => {
  await page.evaluate(() => { window.print = () => { window.printed = document.getElementById('printGuideSheet').innerHTML } })
  await page.getByRole('button', { name: 'Print siden' }).click()
  return page.evaluate(() => { const box = document.createElement('div'); box.innerHTML = printed; return box.textContent })
}

test('a one-page type shows its seven parts in order, all open from the start', async ({ context }) => {
  const page = await openTab(context)
  for (const [i, name] of types) {
    await chooseType(page, i)
    await expect(page.locator('#simple h1')).toHaveText(name)
    await expect(page.locator('#lead')).toContainText('Start med din opgave')
    await expect(page.locator('#lead')).toContainText('Hvem skriver du til, og hvad skal teksten?')
    await expect(page.locator('#ework h2')).toHaveText(headings)
    const examples = page.locator('.refExample')
    await expect(examples).toHaveCount(2)
    for (const example of await examples.all()) {
      await expect(example).toBeVisible()
      for (const word of ['Afsender', 'Modtager', 'Formål', 'Skrevet til Skriveklar']) await expect(example).toContainText(word)
      expect((await example.locator('.refText').innerText()).split(/\s+/).length).toBeGreaterThan(90)
    }
    expect(await page.locator('.refBlocks li').count()).toBeGreaterThan(3)
    const links = page.locator('.refLinks li')
    await expect(links).toHaveCount(2)
    for (const link of await links.all()) await expect(link).toContainText(/Ægte tekst.*Kontrolleret 1\. januar 2027/)
  }
})

test('the two examples of a type differ in sender, reader or purpose', async ({ context }) => {
  const page = await openTab(context)
  const same = await page.evaluate(() => Object.values(references).filter(r => ['sender', 'reader', 'purpose'].every(k => r.examples[0][k] === r.examples[1][k])).length)
  expect(same).toBe(0)
})

test('no view, dialog or print of a one-page type talks about steps', async ({ context }) => {
  const page = await openTab(context)
  for (const [i] of types) {
    await chooseType(page, i)
    await page.evaluate(() => easy.writeRef('En tekst om noget. Jeg mener, at det er vigtigt, fordi det hjælper.'))
    for (const name of ['Opslag', 'Skriv', 'Træning']) {
      await nav(page, name)
      expect(await page.locator('#simple').evaluate(el => el.textContent)).not.toMatch(steps)
    }
    for (const open of ['tools', 'custom']) {
      await page.evaluate(open => easy[open](), open)
      expect(await page.locator('#ebox').evaluate(el => el.textContent)).not.toMatch(steps)
    }
    await page.evaluate(() => easy.close())
    await nav(page, 'Opslag')
    expect(await printReference(page)).not.toMatch(steps)
    await page.evaluate(() => preparePrint('draft'))
    expect(await page.locator('#printGuideSheet').evaluate(el => el.textContent)).not.toMatch(steps)
  }
})

test('AI and the writing check are only found under Træning', async ({ context }) => {
  const page = await openTab(context)
  await chooseType(page, debate)
  await nav(page, 'Skriv')
  await field(page).fill('Jeg mener, at skolen skal åbne senere. Det er vigtigt, fordi vi sover for lidt.')
  for (const name of ['Opslag', 'Skriv']) {
    await nav(page, name)
    expect(await page.locator('#area').evaluate(el => el.textContent)).not.toMatch(/\bAI\b|skrivetjek/i)
  }
  await nav(page, 'Træning')
  await expect(page.locator('#ework')).toContainText('Generativ AI er ikke tilladt til prøven')
  await expect(page.locator('#ework')).toContainText('Skrivetjek')
  await expect(page.locator('#aiEasy')).toBeVisible()
  await expect(page.locator('#ework')).toContainText('»Jeg mener, at skolen skal åbne senere.«')
})

// Exactly what the two earlier versions stored after the same words were typed in their four fields.
const text = 'Min holdning.\n\nMit argument.\n\nMin slutning.'
const assignment = 'Skriv et debatindlæg. Giv to argumenter.'
const fourFields = { parts: ['Min holdning.', 'Mit argument.', '', 'Min slutning.'], txt: text, task: assignment, free: false, marks: {}, checks: {}, simpleStep: 3 }
const earlier = {
  'the public version': JSON.stringify(fourFields),
  'the version with a checklist': JSON.stringify({ ...fourFields, reqs: [{ text: 'Skriv et debatindlæg', done: true }, { text: 'Giv to argumenter', done: false }], reqTask: assignment })
}
for (const [version, draft] of Object.entries(earlier)) {
  test('a draft from ' + version + ' opens as one text and is not rewritten before the student writes', async ({ context }) => {
    const page = await openTab(context)
    await page.evaluate(draft => { localStorage.clear(); localStorage.setItem('skriv9d9', draft); localStorage.setItem('skriv9last', '9') }, draft)
    await page.reload()
    for (const name of ['Skriv', 'Træning', 'Opslag', 'Skriv']) await nav(page, name)
    await expect(field(page)).toHaveValue(text)
    await expect(page.locator('#ework')).toContainText(assignment)
    await chooseType(page, portrait)
    await chooseType(page, debate)
    expect(await raw(page, debate)).toBe(draft)

    await nav(page, 'Skriv')
    if (draft.includes('reqs')) await expect(page.locator('[data-req-cb="0"]')).toBeChecked()
    await field(page).press('ControlOrMeta+End')
    await field(page).pressSequentially(' Og mere.')
    await page.reload()
    await nav(page, 'Skriv')
    await expect(field(page)).toHaveValue(text + ' Og mere.')
    const now = JSON.parse(await raw(page, debate))
    expect(now.parts).toEqual(fourFields.parts)
    expect(now.task).toBe(assignment)
  })
}

test('a draft that only exists in the four fields is shown, and survives a new assignment', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => { localStorage.setItem('skriv9d0', JSON.stringify({ parts: ['Første', '', 'Tredje', ''], txt: '', task: '', free: false, marks: {}, checks: {} })) })
  await page.reload()
  await nav(page, 'Skriv')
  await expect(field(page)).toHaveValue('Første\n\nTredje')
  await page.evaluate(() => easy.custom())
  await page.locator('#ownTask').fill('Skriv en reportage. Brug en lyd.')
  await page.getByRole('button', { name: 'Brug opgaven' }).click()
  await expect(field(page)).toHaveValue('Første\n\nTredje')
  await page.reload()
  await nav(page, 'Skriv')
  await expect(field(page)).toHaveValue('Første\n\nTredje')
})

test('looking at a draft does not undo what another tab stored', async ({ context }) => {
  const a = await openTab(context, { deaf: true })
  await a.evaluate(() => easy.writeRef('Min tekst'))
  const newer = await a.evaluate(() => { const x = JSON.stringify({ ...JSON.parse(localStorage.getItem('skriv9d0')), simpleStep: 2 }); localStorage.setItem('skriv9d0', x); return x })
  for (const name of ['Skriv', 'Træning', 'Opslag']) await nav(a, name)
  expect(await raw(a, reportage)).toBe(newer)
})

test('two tabs on a one-page type share the text, and keep both versions in a conflict', async ({ context }) => {
  const a = await openTab(context)
  const b = await openTab(context)
  await nav(a, 'Skriv')
  await nav(b, 'Skriv')
  await field(b).fill('Fra fane B')
  await expect(field(a)).toHaveValue('Fra fane B')

  const deaf = await openTab(context, { deaf: true })
  await nav(deaf, 'Skriv')
  await field(deaf).focus()
  await field(b).fill('Ny tekst fra fane B')
  await deaf.keyboard.press('ControlOrMeta+End')
  await deaf.keyboard.type(' og fane C')
  await expect(deaf.locator('#otherVersion')).toContainText('Ny tekst fra fane B')
  await deaf.getByRole('button', { name: 'Sæt den ind i min tekst' }).click()
  await expect(field(deaf)).toHaveValue('Fra fane B og fane C\n\nNy tekst fra fane B')
  await deaf.reload()
  await nav(deaf, 'Skriv')
  await expect(field(deaf)).toHaveValue('Fra fane B og fane C\n\nNy tekst fra fane B')
})

test('the checklist from the own assignment stands next to the field', async ({ context }) => {
  const page = await openTab(context)
  await page.getByRole('button', { name: 'Indsæt din opgave' }).click()
  await page.locator('#ownTask').fill('Skriv en reportage. Gengiv en sælgers ord.')
  await page.getByRole('button', { name: 'Brug opgaven' }).click()
  await expect(field(page)).toBeVisible()
  await page.getByText('Gengiv en sælgers ord', { exact: true }).click()
  await page.reload()
  await nav(page, 'Skriv')
  await expect(page.locator('[data-req-cb="1"]')).toBeChecked()
  await nav(page, 'Opslag')
  await expect(page.locator('#ework input[type=checkbox]')).toHaveCount(0)
})

test('print has the overview and both full examples', async ({ context }) => {
  const page = await openTab(context)
  for (const [i] of types) {
    await chooseType(page, i)
    const sheet = await printReference(page)
    const wanted = await page.evaluate(() => {
      const r = references[idx]
      return [r.what, r.when, r.whoToWhom, ...r.blocks.flat(), ...r.examples.flatMap(x => [x.title, x.sender, x.reader, x.purpose, ...x.text]), r.confusedWith[1], ...r.links.flatMap(l => [l.title, l.publisher, new URL(l.url).host])]
    })
    for (const part of wanted) expect(sheet).toContain(part)
  }
})

test('opened from disk without network, search, page, examples and print work', async ({ context }) => {
  await context.setOffline(true)
  const page = await context.newPage()
  await page.goto(pathToFileURL(file).href)
  await page.getByRole('button', { name: 'Skift teksttype' }).click()
  await page.locator('#findGenre').fill('debat')
  await page.locator('#genrelist').getByRole('button', { name: /Debatindlæg/ }).click()
  await expect(page.locator('#simple h1')).toHaveText('Debatindlæg')
  await expect(page.locator('.refExample')).toHaveCount(2)
  const title = await page.locator('.refExample h3').nth(1).innerText()
  expect(await printReference(page)).toContain(title)
})

test('nothing scrolls sideways at 360 px', async ({ context }) => {
  const page = await openTab(context)
  await page.setViewportSize({ width: 360, height: 740 })
  for (const [i] of types) {
    await chooseType(page, i)
    await page.evaluate(() => easy.writeRef('En tekst om noget. Jeg mener, at det er vigtigt.'))
    for (const name of ['Opslag', 'Skriv', 'Træning']) {
      await nav(page, name)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    }
  }
})

test('an example is read aloud from title to last paragraph', async ({ context }) => {
  const page = await context.newPage()
  await page.addInitScript(() => {
    window.spoken = []
    const voice = { lang: 'da-DK', localService: true }
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [voice], cancel() {}, speak(u) { spoken.push(u.text); setTimeout(() => u.onend(), 0) } } })
    window.SpeechSynthesisUtterance = function (text) { this.text = text }
  })
  await page.goto(address)
  await page.getByRole('button', { name: 'Læs eksempel B op' }).click()
  const example = await page.evaluate(() => references[0].examples[1])
  await expect.poll(() => page.evaluate(() => spoken.join(' '))).toContain(example.text.at(-1))
  expect(await page.evaluate(() => spoken[0])).toContain(example.title)
})

test('"Forveksles let med" leads to the other type', async ({ context }) => {
  const page = await openTab(context)
  await page.locator('#ework').getByRole('button', { name: 'Nyhedsartikel' }).click()
  await expect(page.locator('#simple h1')).toHaveText('Nyhedsartikel')
  await page.locator('#ework').getByRole('button', { name: 'Reportage' }).click()
  await expect(page.locator('#simple h1')).toHaveText('Reportage')
})

test('picking a one-page type in the full guide opens its page', async ({ context }) => {
  const page = await openTab(context)
  await chooseType(page, portrait)
  await page.evaluate(() => easy.classic(0))
  // On a phone the list is closed until the student opens it.
  const openList = page.getByRole('button', { name: /Vælg teksttype/ })
  if (await openList.isVisible()) await openList.click()
  await page.locator('#list').getByRole('button', { name: 'Reportage' }).click()
  await expect(page.locator('#classic')).toBeHidden()
  await expect(page.locator('#ework h2').first()).toHaveText(headings[0])
})

test('a legacy draft changed and changed back while nothing can be stored does not return after a reset', async ({ context }) => {
  const a = await openTab(context, { deaf: true })
  await a.evaluate(draft => { localStorage.clear(); localStorage.setItem('skriv9d9', draft); localStorage.setItem('skriv9last', '9') }, earlier['the public version'])
  await a.reload()
  const b = await openTab(context, { deaf: true })
  await nav(a, 'Skriv')
  await a.evaluate(() => {
    const { getItem, setItem } = Storage.prototype
    window.blocked = true
    Storage.prototype.getItem = function (key) { if (blocked) throw new DOMException('blocked', 'SecurityError'); return getItem.call(this, key) }
    Storage.prototype.setItem = function (key, value) { if (blocked) throw new DOMException('full', 'QuotaExceededError'); return setItem.call(this, key, value) }
  })
  await field(a).fill('Ændret')
  await field(a).fill(text)
  await b.evaluate(() => forget())
  await a.evaluate(() => { blocked = false; save() })
  expect(JSON.parse(await raw(b, debate)).txt).toBe('')
  await expect(field(a)).toHaveValue('')
})

test('blank lines at the start of a draft are kept', async ({ context }) => {
  const page = await openTab(context)
  await nav(page, 'Skriv')
  await field(page).fill('\n\nEn tekst')
  await page.reload()
  await nav(page, 'Skriv')
  await expect(field(page)).toHaveValue('\n\nEn tekst')
})

test('printing from the browser menu prints what the student is looking at', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => easy.writeRef('Min egen tekst'))
  const sheet = () => page.evaluate(() => { dispatchEvent(new Event('beforeprint')); return document.getElementById('printGuideSheet').textContent })
  expect(await sheet()).toContain('Eksempel B')
  await nav(page, 'Skriv')
  expect(await sheet()).toContain('Min egen tekst')
})

test('the building blocks and the own assignment can be read aloud', async ({ context }) => {
  const page = await context.newPage()
  await page.addInitScript(() => {
    window.spoken = []
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [{ lang: 'da-DK', localService: true }], cancel() {}, speak(u) { spoken.push(u.text); setTimeout(() => u.onend(), 0) } } })
    window.SpeechSynthesisUtterance = function (text) { this.text = text }
  })
  await page.goto(address)
  await page.getByRole('button', { name: 'Læs byggestenene op' }).click()
  await expect.poll(() => page.evaluate(() => spoken.join(' '))).toContain(await page.evaluate(() => references[0].blocks.at(-1)[1]))
  await page.evaluate(() => { d.task = 'Skriv om en kamp.'; easy.go(0) })
  await page.getByRole('button', { name: 'Læs opgaven op' }).click()
  await expect.poll(() => page.evaluate(() => spoken.at(-1))).toBe('Skriv om en kamp.')
})

test('the list of text types says which three have the new form', async ({ context }) => {
  const page = await openTab(context)
  for (const i of [debate, portrait]) {
    await chooseType(page, i)
    await page.getByRole('button', { name: 'Skift teksttype' }).click()
    await expect(page.locator('#newForm')).toBeVisible()
    await expect(page.locator('#newForm')).toHaveText('Ny form: Reportage, Nyhedsartikel og Debatindlæg er samlet på én side med to hele eksempler og ét skrivefelt. De andre 35 teksttyper er delt op i fire dele.')
    await page.evaluate(() => easy.close())
  }
})

test('printing from Træning prints no draft', async ({ context }) => {
  const page = await openTab(context)
  for (const [i, name] of types) {
    await chooseType(page, i)
    await page.evaluate(() => easy.writeRef('Jeg er ordblind.'))
    await nav(page, 'Træning')
    const text = await page.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); return document.getElementById('printGuideSheet').textContent })
    expect(text).toContain(name)
    expect(text).not.toContain('Jeg er ordblind.')
  }
})

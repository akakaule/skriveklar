const { test, expect } = require('@playwright/test')
const path = require('node:path')

const address = 'http://skriveklar.test/'
const background = 2
const portrait = 3
const readerLetter = 10

// Serves index.html from disk, so no web server is needed. Every other request is refused.
test.beforeEach(async ({ context }) => {
  await context.route('**/*', route =>
    route.request().url() === address
      ? route.fulfill({ path: path.join(__dirname, '..', 'index.html'), contentType: 'text/html' })
      : route.abort())
})

// The one-page types have a single writing field. These tests cover drafts in four fields, so they start on a type that has them.
test.beforeEach(({ context }) => context.addInitScript(() => {
  try { if (localStorage.getItem('skriv9last') === null) localStorage.setItem('skriv9last', '2') } catch {}
}))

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
  await chooseType(b, background)
  await field(b, 0).fill('Skrevet i fane B')
  await chooseType(a, readerLetter)
  await field(a, 0).fill('Skrevet i fane A')

  const c = await openTab(context)
  await chooseType(c, background)
  await expect(field(c, 0)).toHaveValue('Skrevet i fane B')
  await chooseType(c, readerLetter)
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
  await a.evaluate(() => easy.go(0))
  await expect(a.locator('#writer')).toHaveValue('Den nye tekst')
  await a.evaluate(() => easy.go(3))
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
  }, [background, readerLetter])
  await page.reload()
  await expect(field(page, 0)).toHaveValue('Gammelt indlæg')
  await expect(page.locator('#etask')).toHaveText('Lærerens opgave')
  await chooseType(page, background)
  await expect(field(page, 0)).toHaveValue('Gammel reportage')
  expect(await page.evaluate(() => localStorage.getItem('skriv9v1'))).toBeNull()
  await page.reload()
  await expect(field(page, 0)).toHaveValue('Gammel reportage')
})

test('a draft the student deletes stays deleted', async ({ context }) => {
  const page = await openTab(context)
  await field(page, 0).fill('Skal væk')
  const old = await openTab(context, { deaf: true })
  page.on('dialog', dialog => dialog.accept())
  await page.evaluate(() => easy.reset())
  await old.evaluate(() => easy.go(0))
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
  await page.reload()
  await expect(page.locator('#etask')).not.toHaveText('Lærerens opgave')

  page.once('dialog', dialog => dialog.dismiss())
  await page.evaluate(() => easy.custom())
  await page.locator('#ownTask').fill('Ikke gemt endnu')
  await page.getByRole('button', { name: 'Brug øvelsen' }).click()
  await expect(page.locator('#ownTask')).toHaveValue('Ikke gemt endnu')
})

test('an assignment from another tab is not replaced unseen', async ({ context }) => {
  const a = await openTab(context)
  const b = await openTab(context)
  const use = async (page, task) => {
    await page.locator('#ownTask').fill(task)
    await page.getByRole('button', { name: 'Brug opgaven' }).click()
  }
  await a.evaluate(() => easy.custom())
  await b.evaluate(() => easy.custom())
  await use(b, 'Opgave fra fane B')
  await expect.poll(() => a.evaluate(() => d.task)).toBe('Opgave fra fane B')

  // With no room to keep both, nothing is replaced and the dialog stays open.
  await a.evaluate(() => {
    window.realSet = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('skriv9k')) throw new DOMException('full', 'QuotaExceededError')
      return window.realSet.call(this, key, value)
    }
  })
  await use(a, 'Opgave fra fane A')
  await expect(a.locator('#ownTask')).toHaveValue('Opgave fra fane A')
  expect(await a.evaluate(() => d.task)).toBe('Opgave fra fane B')

  await a.evaluate(() => { Storage.prototype.setItem = window.realSet })
  await use(a, 'Opgave fra fane A')
  await expect(a.locator('#etask')).toHaveText('Opgave fra fane A')
  await expect(other(a)).toContainText('Opgave fra fane B')
})

test('only the version the student saw is deleted', async ({ context }) => {
  const a = await openTab(context)
  await a.evaluate(() => localStorage.setItem('skriv9k2', JSON.stringify([{ txt: 'Udgave X', task: '' }, { txt: 'Udgave Y', task: '' }])))
  await a.reload()
  await expect(other(a)).toContainText('Udgave X')
  // Another tab removes X while this tab is still asking about it.
  await a.evaluate(() => {
    window.confirm = () => { localStorage.setItem('skriv9k2', JSON.stringify([{ txt: 'Udgave Y', task: '' }])); return true }
    dropOther()
  })
  await expect(other(a)).toContainText('Udgave Y')
})

// Makes the browser refuse to store any value that contains the given word.
const refuse = word => {
  const set = Storage.prototype.setItem
  Storage.prototype.setItem = function (key, value) {
    if (String(value).includes(word) && !window.storeAgain) throw new DOMException('full', 'QuotaExceededError')
    return set.call(this, key, value)
  }
}

test('a full browser store does not hide earlier drafts', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(([i, k]) => {
    const draft = txt => ({ parts: [txt, '', '', ''], txt, task: '', free: false, marks: {}, checks: {} })
    localStorage.clear()
    localStorage.setItem('skriv9v1', JSON.stringify({ [i]: draft('For stor'), [k]: draft('Gammelt indlæg') }))
    localStorage.setItem('skriv9last', k)
  }, [background, readerLetter])
  await page.addInitScript(refuse, 'For stor')
  await page.reload()
  await expect(field(page, 0)).toHaveValue('Gammelt indlæg')
  await expect(page.locator('#estate')).toContainText('kan ikke gemme: Baggrundsartikel')
  await chooseType(page, background)
  await expect(field(page, 0)).toHaveValue('For stor')
})

test('the warning stays until every draft is saved', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(refuse, 'For stor')
  await field(page, 0).fill('For stor')
  await chooseType(page, readerLetter)
  await field(page, 0).fill('Kort')
  await expect(page.locator('#estate')).toContainText('kan ikke gemme: Baggrundsartikel')
  await page.evaluate(() => { window.storeAgain = true })
  await field(page, 0).fill('Kort tekst')
  await expect(page.locator('#estate')).toHaveText('Gemt i denne browser')
  await page.reload()
  await chooseType(page, background)
  await expect(field(page, 0)).toHaveValue('For stor')
})

test('words typed while the browser store cannot be read are saved later', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => {
    const get = Storage.prototype.getItem
    window.broken = true
    Storage.prototype.getItem = function (key) {
      if (window.broken) throw new DOMException('blocked', 'SecurityError')
      return get.call(this, key)
    }
  })
  await field(page, 0).fill('Skrevet uden lager')
  await page.evaluate(() => { window.broken = false })
  await chooseType(page, readerLetter)
  await page.reload()
  await chooseType(page, background)
  await expect(field(page, 0)).toHaveValue('Skrevet uden lager')
})

test('the box always shows the assignment of the other version', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => {
    d.task = 'Opgave X'
    save()
    localStorage.setItem('skriv9k2', JSON.stringify([{ txt: 'Anden tekst', task: 'Opgave X' }]))
  })
  await page.reload()
  await expect(other(page)).toContainText('Opgave X')
})

// Lets a test switch reading and writing of chosen keys off and on again.
const control = () => {
  const { getItem, setItem } = Storage.prototype
  window.noRead = window.noRead || []
  window.noWrite = []
  Storage.prototype.getItem = function (key) {
    if (noRead.some(start => key.startsWith(start))) throw new DOMException('blocked', 'SecurityError')
    return getItem.call(this, key)
  }
  Storage.prototype.setItem = function (key, value) {
    if (noWrite.some(start => key.startsWith(start))) throw new DOMException('full', 'QuotaExceededError')
    return setItem.call(this, key, value)
  }
}

test('a draft that could not be read at the start is shown before writing goes on', async ({ context }) => {
  const page = await openTab(context)
  await field(page, 0).fill('Tekst fra før')
  await page.addInitScript(() => {
    const get = Storage.prototype.getItem
    let failures = 3
    Storage.prototype.getItem = function (key) {
      if (key === 'skriv9d2' && failures-- > 0) throw new DOMException('blocked', 'SecurityError')
      return get.call(this, key)
    }
  })
  await page.reload()
  await expect(field(page, 0)).toHaveValue('Tekst fra før')
})

test('deleting one version keeps the rest when the list cannot be read', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => localStorage.setItem('skriv9k2', JSON.stringify([{ txt: 'Udgave X', task: '' }, { txt: 'Udgave Y', task: '' }])))
  await page.reload()
  await page.evaluate(control)
  await page.evaluate(() => { noRead = ['skriv9k'] })
  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Slet den anden udgave' }).click()
  await page.evaluate(() => { noRead = [] })
  await page.reload()
  await expect(other(page)).toContainText('Udgave X')
  expect(await page.evaluate(() => others().length)).toBe(2)
})

test('a replaced assignment is kept until the new one is stored', async ({ context }) => {
  const a = await openTab(context)
  const b = await openTab(context)
  await a.evaluate(control)
  await a.evaluate(() => easy.custom())
  await b.evaluate(() => { d.task = 'Opgave fra fane B'; save() })
  await expect.poll(() => a.evaluate(() => d.task)).toBe('Opgave fra fane B')
  await a.evaluate(() => { noWrite = ['skriv9d'] })
  await a.locator('#ownTask').fill('Opgave fra fane A')
  await a.getByRole('button', { name: 'Brug opgaven' }).click()
  await b.getByRole('button', { name: 'Sæt den ind i min tekst' }).click()
  await expect(other(b)).toBeHidden()
  await a.evaluate(() => { noWrite = []; save() })
  await a.reload()
  await expect(a.locator('#etask')).toHaveText('Opgave fra fane A')
  await expect(other(a)).toContainText('Opgave fra fane B')
})

test('an undone change does not bring a deleted draft back', async ({ context }) => {
  const a = await openTab(context)
  await field(a, 0).fill('Skal slettes')
  const b = await openTab(context)
  await a.evaluate(control)
  await a.evaluate(() => { noRead = ['skriv9'] })
  await field(a, 0).fill('Ændret')
  await field(a, 0).fill('Skal slettes')
  await chooseType(a, readerLetter)
  await b.evaluate(() => forget())
  await a.evaluate(() => { noRead = [] })
  await field(a, 0).fill('Et indlæg')
  await b.reload()
  await expect(field(b, 0)).toHaveValue('Et indlæg')
  await chooseType(b, background)
  await expect(field(b, 0)).toHaveValue('')
})

test('a sleeping tab does not replace an assignment it has not seen', async ({ context }) => {
  const a = await openTab(context, { deaf: true })
  const b = await openTab(context)
  await a.evaluate(control)
  await a.evaluate(() => { easy.custom(); noWrite = ['skriv9k'] })
  await b.evaluate(() => { d.task = 'Opgave fra fane B'; save() })
  await a.locator('#ownTask').fill('Opgave fra fane A')
  await a.getByRole('button', { name: 'Brug opgaven' }).click()
  await expect(a.locator('#ownTask')).toBeVisible()
  await expect(a.locator('#ownTask')).toHaveValue('Opgave fra fane A')
  await expect(a.locator('#notice')).toContainText('ikke plads til begge')
})

test('one draft that cannot be saved does not hold the others back', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(control)
  await page.evaluate(() => { noWrite = ['skriv9d'] })
  await field(page, 0).fill('Reportagen')
  await chooseType(page, readerLetter)
  await field(page, 0).fill('Indlægget')
  await chooseType(page, portrait)
  await page.evaluate(() => { noWrite = ['skriv9d2'] })
  await field(page, 0).fill('Nyheden')
  await expect(page.locator('#estate')).toContainText('kan ikke gemme: Baggrundsartikel.')
  await page.reload()
  await chooseType(page, readerLetter)
  await expect(field(page, 0)).toHaveValue('Indlægget')
})

test('inserting the other version again after a failed save adds it once', async ({ context }) => {
  const page = await openTab(context)
  await field(page, 0).fill('Min tekst')
  await page.evaluate(() => localStorage.setItem('skriv9k2', JSON.stringify([{ txt: 'Den anden tekst', task: '' }])))
  await page.reload()
  await page.evaluate(control)
  await page.evaluate(() => { noWrite = ['skriv9d'] })
  const insert = page.getByRole('button', { name: 'Sæt den ind i min tekst' })
  await insert.click()
  await expect(page.locator('#notice')).toContainText('ikke plads')
  await page.evaluate(() => { noWrite = [] })
  await insert.click()
  await expect(other(page)).toBeHidden()
  await page.reload()
  await expect(field(page, 0)).toHaveValue('Min tekst')
  await expect(field(page, 3)).toHaveValue('Den anden tekst')
})

test('erased text stays away when the assignment changes', async ({ context }) => {
  const page = await openTab(context)
  await field(page, 0).fill('Gammel tekst')
  await page.evaluate(() => { d.free = true; d.txt = ''; save(); easy.custom() })
  await page.locator('#ownTask').fill('Ny opgave')
  await page.getByRole('button', { name: 'Brug opgaven' }).click()
  expect(await page.evaluate(() => d.parts.join(''))).toBe('')
})

test('a newer text taken over on the second try is also shown', async ({ context }) => {
  const a = await openTab(context, { deaf: true })
  const b = await openTab(context)
  await field(b, 0).fill('Første udgave')
  await a.reload()
  await a.evaluate(control)
  await a.evaluate(() => { noRead = ['skriv9d'] })
  await field(a, 0).fill('Ændret')
  await field(a, 0).fill('Første udgave')
  await field(b, 0).fill('Nyeste udgave')
  await a.evaluate(() => {
    noRead = []
    const get = Storage.prototype.getItem
    let failures = 1
    Storage.prototype.getItem = function (key) {
      if (key === 'skriv9d2' && failures-- > 0) throw new DOMException('blocked', 'SecurityError')
      return get.call(this, key)
    }
    save()
  })
  await expect(field(a, 0)).toHaveValue('Nyeste udgave')
})

test('an assignment put back by the student is not offered again', async ({ context }) => {
  const a = await openTab(context)
  const b = await openTab(context)
  await a.evaluate(control)
  await a.evaluate(() => easy.custom())
  await b.evaluate(() => { d.task = 'Opgave fra fane B'; save() })
  await expect.poll(() => a.evaluate(() => d.task)).toBe('Opgave fra fane B')
  await a.evaluate(() => { noWrite = ['skriv9d'] })
  for (const task of ['Opgave fra fane A', 'Opgave fra fane B']) {
    if (!await a.locator('#ownTask').isVisible()) await a.evaluate(() => easy.custom())
    await a.locator('#ownTask').fill(task)
    await a.getByRole('button', { name: 'Brug opgaven' }).click()
  }
  await a.evaluate(() => { localStorage.removeItem('skriv9k2'); noWrite = []; save() })
  expect(await a.evaluate(() => others())).toEqual([])
})

test('ticks in the checklist survive another tab', async ({ context }) => {
  const a = await openTab(context)
  await field(a, 0).fill('En tekst')
  const b = await openTab(context)
  await a.evaluate(() => { d.checks[1] = true; save() })
  await expect.poll(() => b.evaluate(() => d.checks[1])).toBe(true)
  await b.evaluate(() => easy.step(2))
  await a.reload()
  expect(await a.evaluate(() => d.checks[1])).toBe(true)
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

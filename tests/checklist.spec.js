const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')

const address = 'http://skriveklar.test/'
const readerLetter = 10

const trialCasesPath = path.resolve(__dirname, '..', '..', '..', 'skriveklar-trial', 'cases.json')
const trialExtraPath = path.resolve(__dirname, '..', '..', '..', 'skriveklar-trial', 'extra_cases.json')

const FALLBACK_LIBRARY = {
  drafts: {
    reason_early: 'Hold biblioteket åbent om aftenen\n\nHver tirsdag og torsdag lukker Birkeby Bibliotek allerede klokken 17. For mange elever og voksne er det umuligt at nå derind efter skole, sport eller arbejde.\n\nDerfor foreslår jeg, at kommunen holder biblioteket åbent til klokken 20 tirsdag og torsdag.\n\nNora, 9. klasse'
  },
  assignments: {
    A: 'Skriv et læserbrev til lokalavisen om bibliotekets åbningstider. Giv et konkret forslag og en begrundelse.',
    B: 'Skriv et læserbrev til lokalavisen om bibliotekets åbningstider. Giv et konkret forslag, en begrundelse og en udtalelse fra en bruger af biblioteket.',
    C: ''
  }
}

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

async function openTab(context, { deaf = false, viewport = null } = {}) {
  const page = await context.newPage()
  if (viewport) await page.setViewportSize(viewport)
  if (deaf) await page.addInitScript(() => {
    for (const name of ['storage', 'focus', 'pageshow']) window.addEventListener(name, e => e.stopImmediatePropagation(), true)
    document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true)
  })
  await page.goto(address)
  return page
}

async function setOwnAssignment(page, text) {
  await page.evaluate(() => easy.custom())
  await page.locator('#ownTask').fill(text)
  await page.getByRole('button', { name: 'Brug opgaven' }).click()
}

test('splits all 38 trial assignments, keeps Danish date d. 15. januar intact, and prints table', async ({ context }) => {
  const cases = fs.existsSync(trialCasesPath)
    ? JSON.parse(fs.readFileSync(trialCasesPath, 'utf8')).cases
    : [
        { id: 'f01', textType: 'Reportage', task: 'Skriv en kort reportage til skolebladet fra loppemarkedet. Gengiv en sælgers ord.' },
        { id: 'f02', textType: 'Nyhedsartikel', task: 'Skriv en nyhed om hallens lukning til lokalavisen. Angiv kilden og en ny træningsadresse.' }
      ]

  const page = await openTab(context)
  const rows = await page.evaluate(list => list.map(c => ({
    id: c.id,
    textType: c.textType,
    points: splitAssignment(c.task)
  })), cases)

  const expectedMin = { c02: 3, c03: 5, c07: 5, c14: 5, c29: 4, c30: 3, c31: 3, c33: 4, c35: 4, c37: 4 }
  const lines = ['| # | Case | Teksttype | Punkter | Opdeling |', '|---|---|---|---|---|']
  let autoClean = 0
  rows.forEach((r, idx) => {
    expect(r.points.length).toBeGreaterThanOrEqual(expectedMin[r.id] || 2)
    for (const pt of r.points) {
      expect(pt.trim().length).toBeGreaterThan(3)
      expect(pt.split(/\s+/).length).toBeGreaterThanOrEqual(2)
    }
    if (r.id === 'c30') expect(r.points[0]).toContain('»Jeg stod alene på stationen. Så kom der en båd.«')
    if (r.id === 'c31') expect(r.points[0]).toContain('»Ida tabte sit ur. Bo samlede det op og løb efter hende.«')
    if (r.id === 'c06') expect(r.points[0]).toContain('5. klasse')
    if (r.id === 'c38') expect(r.points.at(-1)).toMatch(/^Foreslå en konkret ændring/i)

    const hasCompoundOg = r.points.some(p => /føre til .+ og en /i.test(p))
    const hasAwkwardCarry = r.points.some(p => /^Brug en slutning/i.test(p))
    if (!hasCompoundOg && !hasAwkwardCarry) autoClean++
    lines.push(`| ${idx + 1} | ${r.id} | ${r.textType} | ${r.points.length} | ${r.points.join(' · ')} |`)
  })

  if (cases.length === 38) {
    console.log('\n' + lines.join('\n'))
    console.log(`Automatic quality check (no compound-og / awkward verb carry): ${autoClean} / ${rows.length}\n`)
    expect(autoClean).toBeGreaterThanOrEqual(34)
  }

  const tricky = await page.evaluate(() => ({
    date: splitAssignment('Du er journalist på en lokalavis. Aflever senest d. 15. januar. Brug en kilde.'),
    contactRel: splitAssignment('Vis to følelser, du har på samme tid.'),
    relVerbOg: splitAssignment('Beskriv en person der går og taler.'),
    sharedObj: splitAssignment('Start og slut med en ledig stol.'),
    quoteContext: splitAssignment('»Lea tog den sidste billet. Ali gik uden et ord.« Fortæl historien som Ali.'),
    quantScope: splitAssignment('Brug højst tre kilder og eksempler.'),
    bullets: splitAssignment('Krav:\n- Beskriv stedet\n- Brug en kilde\n- Slut med et spørgsmål')
  }))
  expect(tricky.date).toEqual(['Du er journalist på en lokalavis', 'Aflever senest d. 15. januar', 'Brug en kilde'])
  expect(tricky.contactRel).toEqual(['Vis to følelser, du har på samme tid'])
  expect(tricky.relVerbOg).toEqual(['Beskriv en person der går og taler'])
  expect(tricky.sharedObj).toEqual(['Start og slut med en ledig stol'])
  expect(tricky.quoteContext).toEqual(['»Lea tog den sidste billet. Ali gik uden et ord.« Fortæl historien som Ali'])
  expect(tricky.quantScope).toEqual(['Brug højst tre kilder og eksempler'])
  expect(tricky.bullets).toEqual(['Beskriv stedet', 'Brug en kilde', 'Slut med et spørgsmål'])
})

test('library example: empty, one demand, two demands ticked, and assignment change', async ({ context }) => {
  const extra = fs.existsSync(trialExtraPath)
    ? JSON.parse(fs.readFileSync(trialExtraPath, 'utf8'))
    : FALLBACK_LIBRARY
  const page = await openTab(context)
  await page.evaluate(i => easy.chooseType(i), readerLetter)

  // No assignment: no checklist, no claim
  await expect(page.locator('.reqRow')).toHaveCount(0)
  await page.evaluate(() => easy.go(2))
  await expect(page.locator('#ework')).toContainText('opgave')
  await expect(page.locator('#ework')).not.toContainText('krydset alle punkter af')
  await expect(page.locator('.reqRow')).toHaveCount(0)

  await page.evaluate(txt => { d.free = true; d.txt = txt; save(); easy.go(3) }, extra.drafts.reason_early)

  // 1 demand -> unticked list updates automatically when assignment changes
  await setOwnAssignment(page, 'Skriv et læserbrev til lokalavisen om bibliotekets åbningstider. Giv et konkret forslag.')
  await expect(page.locator('.reqSheet')).toContainText('Siden har delt din opgave op. Tjek selv, om alle krav er med.')
  await expect(page.locator('.reqRow')).toHaveCount(2)
  await expect(page.locator('.reqNext')).toHaveText('Næste: Skriv et læserbrev til lokalavisen om bibliotekets åbningstider')

  // 2 demands (Assignment A) -> updates automatically since nothing ticked yet
  await setOwnAssignment(page, extra.assignments.A)
  const rowsA = page.locator('.reqRow')
  await expect(rowsA).toHaveCount(3)
  await rowsA.nth(0).click()
  await expect(page.locator('.reqNext')).toHaveText('Næste: Giv et konkret forslag')
  await rowsA.nth(1).click()
  await rowsA.nth(2).click()
  await expect(page.locator('.reqNext')).toHaveText('Du har krydset alle punkter af. Læs din tekst højt en sidste gang.')

  // Assignment B (+ user statement): old list stays with "Opgaven er ændret" until "Lav listen igen"
  await setOwnAssignment(page, extra.assignments.B)
  await expect(page.locator('.reqBar')).toContainText('Opgaven er ændret')
  await expect(page.locator('.reqRow')).toHaveCount(3)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Lav listen igen' }).click()
  await expect(page.locator('.reqRow')).toHaveCount(4)
  await expect(page.locator('.reqNext')).toHaveText('Næste: Skriv et læserbrev til lokalavisen om bibliotekets åbningstider')
})

test('plain tick list and "Ret listen" text editor preserve unchanged ticks and reset changed lines', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en kort reportage. Gengiv en sælgers ord. Brug en lyd.')

  // Only one button ("Ret listen") in the checklist
  await expect(page.locator('.reqSheet button')).toHaveCount(1)
  await expect(page.locator('.reqSheet button')).toHaveText('Ret listen')
  await expect(page.locator('.reqSheet')).not.toContainText('Mangler')
  await expect(page.locator('.reqSheet')).not.toContainText('Ved ikke')

  // Tick point 1 and point 2; reload preserves ticks
  await page.locator('.reqRow').nth(0).click()
  await page.locator('.reqRow').nth(1).click()
  await expect(page.locator('.reqNext')).toHaveText('Næste: Brug en lyd')
  await page.reload()
  await expect(page.locator('.reqRow input').nth(0)).toBeChecked()
  await expect(page.locator('.reqRow input').nth(1)).toBeChecked()
  await expect(page.locator('.reqRow input').nth(2)).not.toBeChecked()

  // Edit list as text: keep line 1 unchanged (keeps tick), change line 2 (loses tick), join/remove line 3, add line 4
  await page.getByRole('button', { name: 'Ret listen' }).click()
  const box = page.locator('[data-req-edit-box]')
  await expect(box).toHaveValue('Skriv en kort reportage\nGengiv en sælgers ord\nBrug en lyd')
  await box.fill('Skriv en kort reportage\nGengiv en sælgers egne ord og brug en lyd\nSlut med et billede')
  await page.getByRole('button', { name: 'Gem' }).click()

  await expect(page.locator('.reqRow')).toHaveCount(3)
  await expect(page.locator('.reqRow input').nth(0)).toBeChecked()
  await expect(page.locator('.reqRow input').nth(1)).not.toBeChecked()
  await expect(page.locator('.reqRow input').nth(2)).not.toBeChecked()
  await expect(page.locator('.reqNext')).toHaveText('Næste: Gengiv en sælgers egne ord og brug en lyd')

  // Fortryd discards edits
  await page.getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('[data-req-edit-box]').fill('Skal fortrydes')
  await page.getByRole('button', { name: 'Fortryd' }).click()
  await expect(page.locator('.reqRow')).toHaveCount(3)
})

test('phone first (360px and 390px with touch): thumb path, 44px rows, >=16px fields, keyboard-safe Gem/Fortryd, no phone AI download', async ({ browser }) => {
  for (const vp of [{ width: 360, height: 740 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({
      viewport: vp,
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
    })
    await context.route('**/*', route =>
      route.request().url() === address
        ? route.fulfill({ path: path.join(__dirname, '..', 'index.html'), contentType: 'text/html' })
        : route.abort())
    const page = await context.newPage()
    await page.addInitScript(() => {
      window.SpeechSynthesisUtterance = function (text) { this.text = text }
      window.speechSynthesis.getVoices = () => [{ lang: 'da-DK', localService: true, name: 'Test Danish' }]
      window.speechSynthesis.speak = () => {}
      window.speechSynthesis.cancel = () => {}
    })
    await page.goto(address)
    await page.evaluate(() => easy.chooseType(2))

    // Paste assignment by touch
    await page.getByRole('button', { name: 'Brug din egen opgave' }).tap()
    const ownFont = await page.locator('#ownTask').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
    expect(ownFont).toBeGreaterThanOrEqual(16)
    await page.locator('#ownTask').fill('Skriv en kort reportage fra loppemarkedet. Gengiv en sælgers ord.')
    await page.getByRole('button', { name: 'Brug opgaven' }).tap()

    // Write in draft & verify field font >= 16px
    const draftFont = await page.locator('#draft0').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
    expect(draftFont).toBeGreaterThanOrEqual(16)
    await page.locator('#draft0').fill('Regnen rammer taget over skolegården.')

    // Check every row >= 44px height & tap whole row
    const heights = await page.locator('.reqRow').evaluateAll(els => els.map(e => e.getBoundingClientRect().height))
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44)
    await page.locator('.reqRow').nth(0).tap()
    await expect(page.locator('.reqRow input').nth(0)).toBeChecked()

    // No sideways scrolling
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)

    // Edit list: Gem & Fortryd above textarea are reachable while keyboard is open, textarea font >= 16px
    await page.getByRole('button', { name: 'Ret listen' }).tap()
    const editFont = await page.locator('[data-req-edit-box]').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
    expect(editFont).toBeGreaterThanOrEqual(16)
    const gemBox = await page.getByRole('button', { name: 'Gem' }).boundingBox()
    const fortrydBox = await page.getByRole('button', { name: 'Fortryd' }).boundingBox()
    expect(gemBox.height).toBeGreaterThanOrEqual(44)
    expect(fortrydBox.height).toBeGreaterThanOrEqual(44)
    await page.getByRole('button', { name: 'Gem' }).tap()

    // Read aloud works with thumb on phone
    await page.getByRole('button', { name: 'Læs kladde' }).tap()
    await expect(page.locator('#reader')).toBeVisible()
    await page.locator('#reader').getByRole('button', { name: 'Stop' }).tap()

    // Min tekst on phone: large AI download is NOT offered; shows one line that it needs a computer
    await page.getByRole('button', { name: 'Min tekst', exact: true }).tap()
    await expect(page.locator('#aiEasy')).toContainText('kræver en computer')
    await expect(page.locator('#aiEasy')).not.toContainText('Hent AI')
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)

    await context.close()
  }
})

test('two tabs with different ticks keep both versions reachable, none lost', async ({ context }) => {
  const a = await openTab(context)
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord.')
  const b = await openTab(context)
  await expect(b.locator('.reqRow')).toHaveCount(2)

  // Live sync when one tab ticks
  await a.locator('.reqRow').nth(0).click()
  await expect(b.locator('.reqRow input').nth(0)).toBeChecked()

  // Sleeping tab navigating steps adopts A's tick instead of overwriting it
  const sleeper = await openTab(context, { deaf: true })
  await a.locator('.reqRow').nth(1).click()
  await sleeper.evaluate(() => easy.step(1))
  await a.reload()
  await expect(a.locator('.reqRow input').nth(1)).toBeChecked()

  // Two deaf tabs make different ticks -> competing unit kept in #otherVersion, both reachable
  const d1 = await openTab(context, { deaf: true })
  const d2 = await openTab(context, { deaf: true })
  await d1.locator('.reqRow').nth(0).click() // uncheck 0
  await d2.locator('.reqRow').nth(1).click() // uncheck 1

  await expect(d2.locator('#otherVersion')).toBeVisible()
  await expect(d2.locator('#otherVersion')).toContainText('☐ Skriv en reportage')

  // Switching to other checklist loads d1's ticks AND keeps d2's ticks reachable in #otherVersion
  await d2.getByRole('button', { name: 'Brug den anden tjekliste' }).click()
  await expect(d2.locator('.reqRow input').nth(0)).not.toBeChecked()
  await expect(d2.locator('.reqRow input').nth(1)).toBeChecked()
  await expect(d2.locator('#otherVersion')).toContainText('✓ Skriv en reportage')

  await d2.reload()
  await expect(d2.locator('.reqRow input').nth(0)).not.toBeChecked()
  await expect(d2.locator('.reqRow input').nth(1)).toBeChecked()
  await expect(d2.locator('#otherVersion')).toContainText('✓ Skriv en reportage')
})

test('full storage warns in #estate and retry preserves both versions without loss', async ({ context }) => {
  const a = await openTab(context)
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord.')
  const b = await openTab(context, { deaf: true })

  await b.evaluate(() => {
    const orig = Storage.prototype.setItem
    window.__blockSave = true
    Storage.prototype.setItem = function (k, v) {
      if (window.__blockSave && k.startsWith('skriv9d')) throw new DOMException('full', 'QuotaExceededError')
      return orig.call(this, k, v)
    }
  })
  await b.locator('.reqRow').nth(0).click()
  await expect(b.locator('#estate')).toContainText('kan ikke gemme')

  await a.locator('#draft0').fill('Ny tekst skrevet i fane A.')
  await b.evaluate(() => { window.__blockSave = false; save() })

  await b.reload()
  await expect(b.locator('.reqRow input').nth(0)).toBeChecked()
  await expect(b.locator('#otherVersion')).toContainText('Ny tekst skrevet i fane A.')
})

test('assignment changed in the other tab syncs cleanly or preserves competing unit', async ({ context }) => {
  const a = await openTab(context)
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord.')
  await a.locator('.reqRow').nth(0).click()

  // Clean Tab B receives assignment change from A live, keeping old ticks + notice
  const b = await openTab(context)
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord. Brug en lyd.')
  await expect(b.locator('#etask')).toContainText('Brug en lyd')
  await expect(b.locator('.reqBar')).toContainText('Opgaven er ændret')
  await expect(b.locator('.reqRow input').nth(0)).toBeChecked()

  // Two competing deaf tabs: d1 ticks, d2 edits its own text + assignment -> d1 kept in #otherVersion
  const d1 = await openTab(context, { deaf: true })
  const d2 = await openTab(context, { deaf: true })
  await d1.locator('.reqRow').nth(1).click()
  await d2.locator('#draft0').fill('Tekst i d2')
  await setOwnAssignment(d2, 'Skriv en helt ny nyhedsartikel. Angiv kilden.')
  await expect(d2.locator('#otherVersion')).toBeVisible()
  await expect(d2.locator('#otherVersion')).toContainText('✓ Gengiv en sælgers ord')
})

test('old saved draft from main opens unchanged without mutating storage', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => {
    localStorage.clear()
    const oldWithTask = { parts: ['Gammel reportage', '', '', ''], txt: 'Gammel reportage', task: 'Skriv en reportage. Gengiv en sælgers ord.', free: false, marks: {}, checks: {} }
    const oldNoTask = { parts: ['Gammelt debatindlæg', '', '', ''], txt: 'Gammelt debatindlæg', task: '', free: false, marks: {}, checks: {} }
    localStorage.setItem('skriv9d2', JSON.stringify(oldWithTask))
    localStorage.setItem('skriv9d10', JSON.stringify(oldNoTask))
    localStorage.setItem('skriv9last', '2')
  })
  await page.reload()
  await expect(page.locator('#draft0')).toHaveValue('Gammel reportage')
  await expect(page.locator('.reqRow')).toHaveCount(2)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('skriv9d2')).reqs)).toBeUndefined()

  await page.evaluate(() => easy.chooseType(10))
  await expect(page.locator('#draft0')).toHaveValue('Gammelt debatindlæg')
  await expect(page.locator('.reqRow')).toHaveCount(0)
})

test('keyboard-only flow works for ticking and editing the list', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')

  const cb = page.locator('.reqRow input').nth(0)
  await cb.focus()
  await page.keyboard.press('Space')
  await expect(cb).toBeChecked()

  await page.getByRole('button', { name: 'Ret listen' }).focus()
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('TEXTAREA')
  await page.locator('[data-req-edit-box]').fill('Skriv en reportage\nGengiv en sælgers ord\nSlut med et billede')
  await page.getByRole('button', { name: 'Gem' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.reqRow')).toHaveCount(3)
})

test('print includes checklist with text when used, omits checklist when unused, and preserves guide print', async ({ context }) => {
  const page = await openTab(context)
  await page.locator('#draft0').fill('Birkeby Bibliotek lukker kl. 17. Jeg foreslår åbent til kl. 20.')

  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#printGuideSheet')).toBeVisible()
  await expect(page.locator('#printGuideSheet')).toContainText('Birkeby Bibliotek lukker kl. 17.')
  await expect(page.locator('#printGuideSheet')).not.toContainText('Tjekliste')
  await page.emulateMedia({ media: 'screen' })

  await setOwnAssignment(page, 'Skriv et læserbrev. Giv et forslag og en udtalelse.')
  await page.locator('.reqRow').nth(1).click()

  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#printGuideSheet')).toContainText('Birkeby Bibliotek lukker kl. 17.')
  await expect(page.locator('#printGuideSheet')).toContainText('Tjekliste')
  await expect(page.locator('#printGuideSheet')).toContainText('✓ Giv et forslag')
  await expect(page.locator('#printGuideSheet')).toContainText('☐ Giv en udtalelse')

  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => { window.print = () => {}; easy.printGuide() })
  await expect(page.locator('#printGuideSheet')).toContainText('Skriveguide')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('#printGuideSheet')).toContainText('Tjekliste')
})

test('AI clean-up removes Begynd her, Fem minutters øvelse, and Opgaven rating while keeping fast check', async ({ context }) => {
  const page = await openTab(context)
  const draft = 'Hver tirsdag lukker biblioteket kl. 17. Det er alt for tidligt for mange elever og voksne, som gerne vil låne bøger og læse lektier i ro og mag efter skole og arbejde. Derfor foreslår jeg, at biblioteket holder åbent til kl. 20.'
  await page.locator('#draft0').fill(draft)
  await setOwnAssignment(page, 'Skriv et læserbrev. Giv et forslag.')

  const rendered = await page.evaluate(() => {
    const schema = schemaFor(linesOf(d))
    const sample = JSON.stringify({ A: 1, B: 2, C: 3, D: 0, reader: 2, style: 1 })
    const html = renderJudgement(sample, { doc: d, id: idx })
    return {
      schemaKeys: Object.keys(schema.properties),
      html,
      panel: aiPanel(),
      prompt: promptText(),
      simple: easy.go(2) || document.getElementById('aiEasy')?.innerHTML || ''
    }
  })

  expect(rendered.schemaKeys).not.toContain('task')
  expect(rendered.schemaKeys).not.toContain('focus')
  expect(rendered.html).not.toContain('Begynd her')
  expect(rendered.html).not.toContain('Fem minutters øvelse')
  expect(rendered.html).not.toContain('Opgaven ·')
  expect(rendered.html).toContain('Modtageren ·')
  expect(rendered.html).toContain('Sproget ·')
  expect(rendered.html).toContain('Hvor kan jeg se delene?')
  expect(rendered.panel).toContain('Du tjekker selv kravene')
  expect(rendered.prompt).not.toContain('fem minutter')
  expect(rendered.simple).not.toContain('Se på del')
  expect(rendered.simple).toContain('Du tjekker selv kravene')

  await page.evaluate(() => easy.classic(2))
  await expect(page.locator('#content .coach')).toBeVisible()
  await expect(page.locator('#content .reqSheet')).toBeVisible()
})

test('classic editing and non-destructive assignment change/clear work cleanly', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')
  await page.evaluate(() => easy.classic(1))

  await page.locator('#classicReqs .reqRow').nth(1).click()
  await page.locator('#classicReqs').getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('#classicReqs [data-req-edit-box]').fill('Skriv en skarp reportage\nGengiv en sælgers ord\nEkstra punkt')
  await page.locator('#classicReqs').getByRole('button', { name: 'Gem' }).click()
  await expect(page.locator('#classicReqs .reqRow')).toHaveCount(3)
  await expect(page.locator('#classicReqs .reqRow input').nth(1)).toBeChecked()

  await page.locator('#content summary', { hasText: 'Brug din egen opgaveformulering' }).click()
  const ta = page.getByRole('textbox', { name: 'Din opgave' })
  await ta.fill('Skriv en reportage. Gengiv en sælgers ord. Brug en lyd.')
  await expect(page.locator('#classicReqs .reqBar')).toContainText('Opgaven er ændret')
  await expect(page.locator('#classicReqs .reqRow input').nth(1)).toBeChecked()

  await ta.fill('')
  await expect(page.locator('#classicReqs .reqRow')).toHaveCount(3)
  await expect(page.locator('#classicReqs')).toContainText('Fjern listen')
})

test('Astra final work-loss regressions: conflict swap keeps text, insert keeps ticks, Ret listen sync, duplicate line tick', async ({ context }) => {
  // 1. Duplicate lines: tick 2nd, rename 1st -> 2nd keeps tick
  const p = await openTab(context)
  await setOwnAssignment(p, 'Skriv en reportage. Gengiv en sælgers ord.')
  await p.getByRole('button', { name: 'Ret listen' }).click()
  await p.locator('[data-req-edit-box]').fill('Brug kilde\nBrug kilde')
  await p.getByRole('button', { name: 'Gem' }).click()
  await p.locator('.reqRow').nth(1).click()
  await p.getByRole('button', { name: 'Ret listen' }).click()
  await p.locator('[data-req-edit-box]').fill('Brug kilde 1\nBrug kilde')
  await p.getByRole('button', { name: 'Gem' }).click()
  await expect(p.locator('.reqRow input').nth(0)).not.toBeChecked()
  await expect(p.locator('.reqRow input').nth(1)).toBeChecked()
  await p.evaluate(() => localStorage.clear())
  await p.close()

  // 2. A writes text + ticks item 1; stale B has empty text, ticks item 2 and clicks insertOther -> A's tick stays reachable in #otherVersion
  const a1 = await openTab(context)
  await setOwnAssignment(a1, 'Skriv en reportage. Gengiv en sælgers ord.')
  const b1 = await openTab(context, { deaf: true })
  await a1.locator('#draft0').fill('Tekst fra fane A')
  await a1.locator('.reqRow').nth(0).click()
  await b1.locator('.reqRow').nth(1).click()
  await expect(b1.locator('#otherVersion')).toContainText('Tekst fra fane A')
  await b1.getByRole('button', { name: 'Sæt den ind i min tekst' }).click()
  await expect(b1.locator('#draft3')).toHaveValue('Tekst fra fane A')
  await expect(b1.locator('#otherVersion')).toBeVisible()
  await expect(b1.locator('#otherVersion')).toContainText('✓ Skriv en reportage')

  // 3. Stale B chooses "Brug den anden tjekliste" when A also has unique text & assignment -> A's text/assignment stay in #otherVersion
  const a2 = await openTab(context)
  await a2.evaluate(() => easy.chooseType(3))
  await setOwnAssignment(a2, 'Skriv en nyhed. Angiv kilden.')
  const b2 = await openTab(context, { deaf: true })
  await b2.evaluate(() => easy.chooseType(3))
  await a2.locator('#draft0').fill('Unik tekst fra A')
  await a2.locator('.reqRow').nth(0).click()
  await setOwnAssignment(a2, 'Ny opgave fra A. Angiv kilden.')
  await b2.locator('.reqRow').nth(1).click()
  await b2.getByRole('button', { name: 'Brug den anden tjekliste' }).click()
  await expect(b2.locator('#otherVersion')).toBeVisible()
  await expect(b2.locator('#otherVersion')).toContainText('Unik tekst fra A')
  await expect(b2.locator('#otherVersion')).toContainText('Ny opgave fra A')

  // 4. A opens "Ret listen", B adds & ticks a requirement, A presses "Gem" without editing -> B's work stays!
  const a3 = await openTab(context)
  await a3.evaluate(() => easy.chooseType(4))
  await setOwnAssignment(a3, 'Skriv en artikel. Brug en kilde.')
  const b3 = await openTab(context)
  await b3.evaluate(() => easy.chooseType(4))
  await a3.getByRole('button', { name: 'Ret listen' }).click()
  await b3.getByRole('button', { name: 'Ret listen' }).click()
  await b3.locator('[data-req-edit-box]').fill('Skriv en artikel\nBrug en kilde\nNyt krav fra B')
  await b3.getByRole('button', { name: 'Gem' }).click()
  await b3.locator('.reqRow').nth(2).click()
  await expect(a3.locator('[data-req-edit-box]')).toHaveValue('Skriv en artikel\nBrug en kilde\nNyt krav fra B')
  await a3.getByRole('button', { name: 'Gem' }).click()
  await expect(a3.locator('.reqRow')).toHaveCount(3)
  await expect(a3.locator('.reqRow input').nth(2)).toBeChecked()
})

test('text typed in "Ret listen" is saved on blur, view change, and assignment change without rebuilding while open', async ({ page, browser }) => {
  await page.goto(address)
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')

  // 1. Fortryd still cancels without saving (both desktop click and phone tap when focus leaves the field first)
  await page.getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('[data-req-edit-box]').fill('Skal fortrydes')
  await page.getByRole('button', { name: 'Fortryd' }).click()
  await expect(page.locator('.reqRow')).toHaveCount(2)
  await expect(page.locator('.reqList')).not.toContainText('Skal fortrydes')

  const touchCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await touchCtx.route('**/*', route =>
    route.request().url() === address
      ? route.fulfill({ path: path.join(__dirname, '..', 'index.html'), contentType: 'text/html' })
      : route.abort())
  const tp = await touchCtx.newPage()
  await tp.goto(address)
  await setOwnAssignment(tp, 'Skriv en reportage. Gengiv en sælgers ord.')
  await tp.getByRole('button', { name: 'Ret listen' }).tap()
  await tp.locator('[data-req-edit-box]').fill('Skal også fortrydes på telefon')
  await tp.getByRole('button', { name: 'Fortryd' }).tap()
  await expect(tp.locator('.reqRow')).toHaveCount(2)
  await expect(tp.locator('.reqList')).not.toContainText('Skal også fortrydes på telefon')
  await touchCtx.close()

  // 2. Typing in Ret listen then navigating to Min tekst saves the edits
  await page.getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('[data-req-edit-box]').fill('Skriv en skarp reportage\nGengiv en sælgers ord\nHusk en lyd')
  await page.locator('#enav').getByRole('button', { name: 'Min tekst' }).click()
  await expect(page.locator('.reqRow')).toHaveCount(3)
  await expect(page.locator('.reqList')).toContainText('Husk en lyd')

  // 3. Typing in Ret listen on Trin for trin then going to next step saves the edits
  await page.locator('#enav').getByRole('button', { name: 'Trin for trin' }).click()
  await page.locator('details summary', { hasText: 'Tjekliste fra din opgave' }).click()
  await page.getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('[data-req-edit-box]').fill('Skriv en skarp reportage\nGengiv en sælgers ord\nHusk en lyd\nTjek overskrift')
  await page.locator('#enext').click()
  await page.locator('details summary', { hasText: 'Tjekliste fra din opgave' }).click()
  await expect(page.locator('.reqRow')).toHaveCount(4)
  await expect(page.locator('.reqList')).toContainText('Tjek overskrift')

  // 4. Losing focus into the writing field saves and closes Ret listen
  await page.getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('[data-req-edit-box]').fill('Skriv en skarp reportage\nGengiv en sælgers ord\nHusk en lyd\nTjek overskrift\nTjek slutning')
  await page.locator('#writer').focus()
  await expect(page.locator('[data-req-edit-box]')).toHaveCount(0)
  await expect(page.locator('.reqRow')).toHaveCount(5)
  await expect(page.locator('.reqList')).toContainText('Tjek slutning')

  // 5. Changing the assignment while Ret listen is open saves edits and keeps them instead of rebuilding
  await page.evaluate(() => easy.chooseType(3))
  await setOwnAssignment(page, 'Skriv en nyhed. Angiv kilden.')
  await page.getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('[data-req-edit-box]').fill('Skriv en kort nyhed\nAngiv kilden\nEget ekstra punkt')
  await page.getByRole('button', { name: 'Skift opgave' }).click()
  await page.locator('#ownTask').fill('Skriv en helt anden opgave. Brug to billeder.')
  await page.getByRole('button', { name: 'Brug opgaven' }).click()
  await expect(page.locator('.reqRow')).toHaveCount(3)
  await expect(page.locator('.reqList')).toContainText('Eget ekstra punkt')
  await expect(page.locator('.reqBar')).toContainText('Opgaven er ændret')

  // 6. Never rebuild the list from the assignment while the Ret listen field is still open
  await page.evaluate(() => easy.classic(1))
  await page.evaluate(() => choose(2))
  await page.evaluate(() => show(1))
  await page.locator('#content summary', { hasText: 'Brug din egen opgaveformulering' }).click()
  await page.getByRole('textbox', { name: 'Din opgave' }).fill('Skriv en artikel. Brug en kilde.')
  await page.locator('#classicReqs').getByRole('button', { name: 'Ret listen' }).click()
  await page.locator('#classicReqs [data-req-edit-box]').fill('Min egen linje')
  await page.evaluate(() => classicTaskInput('Ny opgave i klassisk. Brug to kilder.'))
  await expect(page.locator('#classicReqs [data-req-edit-box]')).toHaveValue('Min egen linje')
  await page.locator('#classicReqs [data-req-edit-box]').blur()
  await expect(page.locator('#classicReqs .reqRow')).toHaveCount(1)
  await expect(page.locator('#classicReqs .reqList')).toContainText('Min egen linje')
  await expect(page.locator('#classicReqs .reqBar')).toContainText('Opgaven er ændret')
})

test('#otherVersion redraws when the student changes their own ticks so differing ticks are always shown', async ({ context }) => {
  const a = await openTab(context)
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord.')
  await a.locator('.reqRow').nth(0).click()

  const b = await openTab(context, { deaf: true })
  await expect(b.locator('.reqRow input').nth(0)).toBeChecked()

  // Both tabs have the same tick (item 0), only text differs -> #otherVersion has no checklist diff yet
  await a.locator('#draft0').fill('Tekst fra fane A')
  await b.locator('#draft0').fill('Tekst fra fane B')
  await expect(b.locator('#otherVersion')).toBeVisible()
  await expect(b.locator('#otherVersion')).toContainText('Tekst fra fane A')
  await expect(b.locator('#otherVersion')).not.toContainText('Brug den anden tjekliste')

  // Student changes their own ticks in tab B -> #otherVersion redraws and shows A's differing ticks
  await b.locator('.reqRow').nth(1).click()
  await expect(b.locator('#otherVersion')).toContainText('Tjekliste:')
  await expect(b.locator('#otherVersion')).toContainText('✓ Skriv en reportage')
  await expect(b.locator('#otherVersion')).toContainText('☐ Gengiv en sælgers ord')
  await expect(b.locator('#otherVersion').getByRole('button', { name: 'Brug den anden tjekliste' })).toBeVisible()

  // Unticking item 1 makes ticks match again -> checklist button hides again
  await b.locator('.reqRow').nth(1).click()
  await expect(b.locator('#otherVersion')).not.toContainText('Brug den anden tjekliste')
})

// A tab opened before the checklist existed stores the whole draft again when the student looks around in it.
// It leaves the list out, or writes back the list as it was when that tab last read the draft.
const storeFromOlderTab = (older, i, change) => older.evaluate(([i, change]) => {
  const draft = JSON.parse(localStorage.getItem('skriv9d' + i))
  if (change === 'without list') { delete draft.reqs; delete draft.reqTask } else Object.assign(draft, change)
  localStorage.setItem('skriv9d' + i, JSON.stringify(draft))
}, [i, change])

for (const [name, i] of [['a type with four fields', 3], ['a one-page type', 9]]) {
  test('a tab from before the checklist does not remove list or ticks in ' + name, async ({ context }) => {
    const older = await openTab(context)
    const page = await openTab(context)
    await page.evaluate(i => easy.chooseType(i), i)
    await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
    const ticks = page.locator('#simple [data-req-cb]')
    await ticks.nth(0).check()
    const earlier = await page.evaluate(i => { const { reqs, reqTask } = JSON.parse(localStorage.getItem('skriv9d' + i)); return { reqs, reqTask } }, i)
    await ticks.nth(1).check()

    for (const change of ['without list', earlier]) {
      await storeFromOlderTab(older, i, change)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(ticks.nth(0)).toBeChecked()
      await expect(ticks.nth(1)).toBeChecked()
      const fresh = await openTab(context)
      await fresh.evaluate(i => { easy.chooseType(i); easy.go(references[i] ? 0 : 3) }, i)
      await expect(fresh.locator('#simple [data-req-cb]:checked')).toHaveCount(2)
      await fresh.close()
    }

    // Words written in the older tab arrive, and the list stays.
    await storeFromOlderTab(older, i, { parts: ['Nye ord.', '', '', ''], txt: 'Nye ord.', free: false, ...earlier })
    await expect.poll(() => page.evaluate(() => d.txt)).toBe('Nye ord.')
    await expect(page.locator('#simple [data-req-cb]:checked')).toHaveCount(2)
  })
}

test('a list the student removed does not return from a tab that still has it', async ({ context }) => {
  const older = await openTab(context)
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  await page.locator('#simple [data-req-cb]').first().check()
  const earlier = await page.evaluate(() => { const { reqs, reqTask } = JSON.parse(localStorage.getItem('skriv9d2')); return { reqs, reqTask } })
  page.on('dialog', dialog => dialog.accept())
  await page.evaluate(() => { easy.custom(); easy.setTask(false) })
  await storeFromOlderTab(older, 2, earlier)
  await page.reload()
  expect(await page.evaluate(() => d.reqs)).toBeUndefined()
})

test('a list that cannot be stored together with its draft leaves the stored one alone', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  await page.locator('#simple [data-req-cb]').first().check()
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) { if (key === 'skriv9d2') throw new DOMException('full', 'QuotaExceededError'); return setItem.call(this, key, value) }
  })
  await page.locator('#simple [data-req-cb]').nth(1).check()
  await expect(page.locator('#estate')).toContainText('kan ikke gemme')
  const fresh = await openTab(context)
  await expect(fresh.locator('#simple [data-req-cb]:checked')).toHaveCount(1)
})

test('printing from the browser menu on the examples prints no draft', async ({ context }) => {
  const page = await openTab(context)
  await page.locator('#draft0').fill('Min egen kladde.')
  await setOwnAssignment(page, 'Skriv til min nabo.')
  const sheet = () => page.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); return document.getElementById('printGuideSheet').textContent })
  for (const open of ['easy.go(1)', 'easy.classic(4)', 'easy.classic(0)']) {
    await page.evaluate(open => { (0, eval)(open) }, open)
    const text = await sheet()
    expect(text).toContain('Skriveguide')
    expect(text).not.toContain('Min egen kladde.')
    expect(text).not.toContain('min nabo')
  }
  await page.evaluate(() => easy.back())
  for (const screen of [0, 2, 3]) {
    await page.evaluate(screen => easy.go(screen), screen)
    expect(await sheet()).toContain('Min egen kladde.')
  }
})

for (const [name, i, screen] of [['Overblik', 2, 3], ['Trin for trin', 2, 0], ['Min tekst', 2, 2], ['a one-page type', 9, 0]]) test('words in "Ret listen" stay when another tab removes the assignment: ' + name, async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(i => easy.chooseType(i), i)
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  await page.evaluate(screen => easy.go(screen), screen)
  await page.evaluate(() => document.querySelectorAll('#simple details').forEach(el => { el.open = true }))
  const other = await openTab(context)
  other.on('dialog', dialog => dialog.accept())
  await page.bringToFront()
  await page.locator('#simple [data-req-edit]').click()
  const box = page.locator('#simple [data-req-edit-box]')
  await box.fill('Min egen nye linje')
  await other.evaluate(() => { easy.custom(); easy.setTask(false) })
  await expect.poll(() => page.evaluate(() => d.task)).toBe('')
  await expect(box).toBeVisible()
  await expect(box).toHaveValue('Min egen nye linje')
  await box.press('End')
  await box.pressSequentially(' og mere')
  await page.locator('#simple [data-req-save]').click()
  await expect(page.locator('#simple .reqRow')).toHaveText(['Min egen nye linje og mere'])
  await expect(page.locator('#otherVersion')).toBeHidden()
  await page.reload()
  expect(await page.evaluate(() => d.reqs)).toEqual([{ text: 'Min egen nye linje og mere', done: false }])
})

test('"Ret listen" without changes closes when another tab removes the assignment', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  const other = await openTab(context)
  other.on('dialog', dialog => dialog.accept())
  await page.locator('#simple [data-req-edit]').click()
  await other.evaluate(() => { easy.custom(); easy.setTask(false) })
  await expect(page.locator('#simple [data-req-edit-box]')).toHaveCount(0)
  expect(await page.evaluate(() => reqEditMode)).toBe(false)
  await setOwnAssignment(page, 'Skriv et brev.')
  await expect(page.locator('#simple [data-req-edit-box]')).toHaveCount(0)
  await expect(page.locator('#simple .reqRow')).toHaveCount(1)
})

test('"Start forfra" or a removed assignment in an older tab also removes the list', async ({ context }) => {
  const older = await openTab(context)
  const page = await openTab(context)
  await page.locator('#draft0').fill('Min tekst.')
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  await page.locator('#simple [data-req-cb]').first().check()
  const before = await page.evaluate(() => Object.entries(localStorage))
  for (const change of [{ parts: ['', '', '', ''], txt: '', task: '' }, { task: '' }]) {
    await page.close().catch(() => {})
    await older.evaluate(before => { localStorage.clear(); before.forEach(([key, value]) => localStorage.setItem(key, value)) }, before)
    await storeFromOlderTab(older, 2, change)
    const fresh = await openTab(context)
    expect(await fresh.evaluate(() => d.reqs)).toBeUndefined()
    await expect(fresh.locator('#simple .reqRow')).toHaveCount(0)
    await fresh.close()
  }
})

test('a save that fails halfway does not undo a newer list from another tab', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  await page.locator('#simple [data-req-cb]').nth(1).check()
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    // The other tab finishes its own save between the two writes of this one.
    Storage.prototype.setItem = function (key, value) {
      if (key !== 'skriv9d2') return setItem.call(this, key, value)
      const newer = JSON.parse(value)
      newer.reqs = [{ text: 'Fra den anden fane', done: true }]
      setItem.call(this, 'skriv9r2', JSON.stringify({ reqs: newer.reqs, reqTask: newer.reqTask, task: newer.task }))
      setItem.call(this, key, JSON.stringify(newer))
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await page.locator('#simple [data-req-cb]').first().check()
  const fresh = await openTab(context)
  expect(await fresh.evaluate(() => d.reqs)).toEqual([{ text: 'Fra den anden fane', done: true }])
})

test('an older tab cannot throw away the other list', async ({ context }) => {
  const a = await openTab(context)
  await setOwnAssignment(a, 'Skriv en tekst. Giv to argumenter.')
  const b = await openTab(context, { deaf: true })
  await a.locator('#simple [data-req-cb]').nth(0).check()
  await b.locator('#simple [data-req-cb]').nth(1).check()
  await expect(a.locator('#otherVersion')).toContainText('Brug den anden tjekliste')
  // The earlier version compares text and assignment only, so choosing either button there removes every such entry.
  await b.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('skriv9k2') || '[]').filter(x => x.txt !== d.txt || x.task !== d.task)
    if (list.length) localStorage.setItem('skriv9k2', JSON.stringify(list)); else localStorage.removeItem('skriv9k2')
  })
  const fresh = await openTab(context)
  await expect(fresh.locator('#otherVersion')).toContainText('Brug den anden tjekliste')
  await fresh.locator('#otherVersion').getByRole('button', { name: 'Brug den anden tjekliste' }).click()
  await expect(fresh.locator('#simple [data-req-cb]').nth(0)).toBeChecked()
  await expect(fresh.locator('#simple [data-req-cb]').nth(1)).not.toBeChecked()
})

test('words in "Ret listen" stay when the other version cannot be put aside', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  const other = await openTab(context)
  await page.bringToFront()
  await page.locator('#simple [data-req-edit]').click()
  await page.locator('#simple [data-req-edit-box]').fill('Min egen nye linje')
  await other.locator('#simple [data-req-cb]').first().check()
  await expect.poll(() => page.evaluate(() => d.reqs?.[0].done)).toBe(true)
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    window.full = true
    Storage.prototype.setItem = function (key, value) { if (full && key !== 'skriv9last') throw new DOMException('full', 'QuotaExceededError'); return setItem.call(this, key, value) }
  })
  await page.evaluate(() => easy.go(2))
  await expect(page.locator('#estate')).toContainText('kan ikke gemme')
  await page.evaluate(() => easy.go(3))
  await expect(page.locator('#simple .reqRow')).toHaveText(['Min egen nye linje'])
  await page.evaluate(() => { full = false; save() })
  await page.reload()
  await expect(page.locator('#simple .reqRow')).toHaveText(['Min egen nye linje'])
  await expect(page.locator('#otherVersion')).toContainText('✓ Skriv en tekst')
})

test('an assignment emptied for a moment in an older tab gets its list back', async ({ context }) => {
  const older = await openTab(context)
  const page = await openTab(context)
  await page.locator('#draft0').fill('Min tekst.')
  await setOwnAssignment(page, 'Skriv en tekst. Giv to argumenter.')
  await page.locator('#simple [data-req-cb]').first().check()
  await page.close()

  await storeFromOlderTab(older, 2, { task: '' })
  const fresh = await openTab(context)
  await expect(fresh.locator('#simple .reqRow')).toHaveCount(0)
  await fresh.locator('#draft1').fill('Mere tekst.')
  await storeFromOlderTab(older, 2, { task: 'Skriv en tekst. Giv to argumenter.' })
  await expect(fresh.locator('#simple [data-req-cb]:checked')).toHaveCount(1)

  // A different assignment given here starts with its own list.
  await storeFromOlderTab(older, 2, { task: '' })
  await expect(fresh.locator('#simple .reqRow')).toHaveCount(0)
  await setOwnAssignment(fresh, 'Skriv et brev.')
  await fresh.reload()
  await expect(fresh.locator('#simple .reqRow')).toHaveText(['Skriv et brev'])
})

test('choosing the other list keeps both when the browser store is full', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => {
    const draft = (txt, done) => ({ txt, task: 'Skriv en tekst.', reqs: [{ text: done, done: true }], reqTask: 'Skriv en tekst.' })
    const own = draft('Min tekst.', 'Mit punkt')
    localStorage.setItem('skriv9d2', JSON.stringify({ parts: ['Min tekst.', '', '', ''], free: false, marks: {}, checks: {}, ...own }))
    localStorage.setItem('skriv9l2', JSON.stringify([draft('Min tekst.', 'Det andet punkt')]))
  })
  await page.reload()
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    // Full: nothing may grow, and the draft itself cannot be stored.
    Storage.prototype.setItem = function (key, value) {
      if (key === 'skriv9d2' || value.length > (localStorage.getItem(key) || '').length + 200) throw new DOMException('full', 'QuotaExceededError')
      return setItem.call(this, key, value)
    }
  })
  await page.locator('#otherVersion').getByRole('button', { name: 'Brug den anden tjekliste' }).click()
  await expect(page.locator('#notice')).toContainText('ikke plads')
  const fresh = await openTab(context)
  await expect(fresh.locator('#simple .reqRow')).toHaveText(['Mit punkt'])
  await expect(fresh.locator('#otherVersion')).toContainText('Det andet punkt')
  expect(await fresh.evaluate(() => others().length)).toBe(1)
})

test('choosing a list for a draft without one keeps the list when nothing more can be stored', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => {
    localStorage.setItem('skriv9d2', JSON.stringify({ parts: ['Min nye tekst.', '', '', ''], txt: 'Min nye tekst.', task: '', free: false, marks: {}, checks: {} }))
    localStorage.setItem('skriv9l2', JSON.stringify([{ txt: 'Gammel tekst.', task: 'Skriv en tekst.', reqs: [{ text: 'Mit eget punkt', done: true }], reqTask: 'Skriv en tekst.' }]))
  })
  await page.reload()
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    let writes = 0
    // The first version moves, then the store is full.
    Storage.prototype.setItem = function (key, value) {
      if (key !== 'skriv9last' && ++writes > 1) throw new DOMException('full', 'QuotaExceededError')
      return setItem.call(this, key, value)
    }
  })
  await page.locator('#otherVersion').getByRole('button', { name: 'Brug den anden tjekliste' }).click()
  const fresh = await openTab(context)
  await expect(fresh.locator('#simple #draft0')).toHaveValue('Min nye tekst.')
  expect(await fresh.evaluate(() => JSON.stringify({ others: others(), reqs: d.reqs }))).toContain('Mit eget punkt')
})

const asked = 'Skriv en tekst. Giv to argumenter.'
const comeBack = {
  'in the older tab': (page, older) => storeFromOlderTab(older, 2, { task: asked }),
  'in this version': page => setOwnAssignment(page, asked),
  'letter by letter in the full guide': async page => {
    await page.evaluate(() => easy.classic(1))
    await page.locator('#classic summary', { hasText: 'Brug din egen opgaveformulering' }).click()
    await page.getByLabel('Din opgave', { exact: true }).pressSequentially(asked)
    await page.evaluate(() => easy.back())
  }
}
for (const [name, restore] of Object.entries(comeBack)) for (const text of ['', 'Min tekst.'])
  test('the list waits for the same assignment, typed again ' + name + (text ? ', with a text' : ', without a text'), async ({ context }) => {
    const older = await openTab(context)
    const page = await openTab(context)
    if (text) await page.locator('#draft0').fill(text)
    await setOwnAssignment(page, asked)
    await page.locator('#simple [data-req-cb]').nth(1).check()
    await page.close()
    await storeFromOlderTab(older, 2, { task: '' })
    const fresh = await openTab(context)
    await expect(fresh.locator('#simple .reqRow')).toHaveCount(0)
    await fresh.evaluate(() => easy.go(2))
    await restore(fresh, older)
    await fresh.evaluate(() => easy.go(3))
    await expect(fresh.locator('#simple [data-req-cb]').nth(1)).toBeChecked()
    await fresh.reload()
    await expect(fresh.locator('#simple [data-req-cb]:checked')).toHaveCount(1)
  })

test('"Start forfra" here also deletes a list that waits for its assignment', async ({ context }) => {
  const older = await openTab(context)
  const page = await openTab(context)
  page.on('dialog', dialog => dialog.accept())
  await setOwnAssignment(page, asked)
  await page.locator('#simple [data-req-cb]').first().check()
  await storeFromOlderTab(older, 2, { task: '' })
  await expect(page.locator('#simple .reqRow')).toHaveCount(0)
  await page.evaluate(() => easy.reset())
  await setOwnAssignment(page, asked)
  await expect(page.locator('#simple [data-req-cb]')).toHaveCount(2)
  await expect(page.locator('#simple [data-req-cb]:checked')).toHaveCount(0)
})

for (const [name, own] of [['with the student\'s own changes is put aside', true], ['without own changes is replaced', false]])
  test('a list that still waits when another one is used: ' + name, async ({ context }) => {
    const older = await openTab(context)
    const page = await openTab(context)
    await page.locator('#draft0').fill('Min tekst.')
    await setOwnAssignment(page, asked)
    await page.locator('#simple [data-req-cb]').nth(0).check()
    if (own) {
      await page.locator('#simple [data-req-edit]').click()
      await page.locator('#simple [data-req-edit-box]').fill('Skriv en tekst\nMit eget punkt')
      await page.locator('#simple [data-req-save]').click()
    } else await page.locator('#simple [data-req-cb]').nth(0).uncheck()
    // The older tab first changes the assignment a little, then removes it.
    await storeFromOlderTab(older, 2, { task: asked.slice(0, -1) })
    await expect.poll(() => page.evaluate(() => d.task)).toBe(asked.slice(0, -1))
    await page.locator('#draft1').fill('Mere tekst.')
    await storeFromOlderTab(older, 2, { task: '' })
    await expect(page.locator('#simple .reqRow')).toHaveCount(0)
    await setOwnAssignment(page, asked)
    await page.locator('#simple [data-req-cb]').nth(1).check()
    await page.reload()
    await expect(page.locator('#simple [data-req-cb]').nth(1)).toBeChecked()
    if (!own) return expect(page.locator('#otherVersion')).toBeHidden()
    await expect(page.locator('#otherVersion')).toContainText('✓ Skriv en tekst · ☐ Mit eget punkt')
    // The copy holds the list only, so the draft is not left behind when the student starts over.
    expect(await page.evaluate(() => others().map(x => x.txt))).toEqual([''])
    await page.locator('#otherVersion').getByRole('button', { name: 'Brug den anden tjekliste' }).click()
    await expect(page.locator('#simple .reqRow')).toHaveText(['Skriv en tekst', 'Mit eget punkt'])
  })

test('printing from the browser menu with a dialog open prints no draft', async ({ context }) => {
  const page = await openTab(context)
  await page.locator('#draft0').fill('Min egen kladde.')
  const sheet = () => page.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); return document.getElementById('printGuideSheet').textContent })
  await page.evaluate(() => easy.tools())
  expect(await sheet()).not.toContain('Min egen kladde.')
  await page.evaluate(() => { easy.close(); easy.classic(1) })
  await page.getByRole('button', { name: 'Sådan gør du' }).click()
  await expect(page.locator('dialog[open]')).toBeVisible()
  expect(await sheet()).not.toContain('Min egen kladde.')
  await page.evaluate(() => document.querySelector('dialog[open]').close())
  expect(await sheet()).toContain('Min egen kladde.')
})

const secret = 'Noget helt privat.'
const competing = {
  'two tabs tick differently': async (page, context) => {
    await setOwnAssignment(page, asked)
    await page.locator('#draft0').fill(secret)
    const deaf = await openTab(context, { deaf: true })
    await page.locator('#simple [data-req-cb]').nth(0).check()
    await deaf.locator('#simple [data-req-cb]').nth(1).check()
  },
  'the list is changed in another tab while it is edited': async (page, context) => {
    await setOwnAssignment(page, asked)
    await page.locator('#draft0').fill(secret)
    const other = await openTab(context)
    await page.bringToFront()
    await page.locator('#simple [data-req-edit]').click()
    await page.locator('#simple [data-req-edit-box]').fill('Mit eget punkt')
    await other.locator('#simple [data-req-cb]').first().check()
    await expect.poll(() => page.evaluate(() => d.reqs?.[0].done)).toBe(true)
    await page.evaluate(() => easy.go(3))
  },
  'an earlier assignment is put into the draft': async (page, context) => {
    const older = await openTab(context)
    await setOwnAssignment(page, asked)
    await page.locator('#simple [data-req-cb]').first().check()
    await storeFromOlderTab(older, 2, { task: '' })
    await expect(page.locator('#simple .reqRow')).toHaveCount(0)
    await setOwnAssignment(page, 'Skriv et brev. Brug to argumenter.')
    await page.locator('#draft0').fill(secret)
    await page.locator('#simple [data-req-cb]').first().check()
    await page.locator('#otherVersion').getByRole('button', { name: 'Sæt den ind i min tekst' }).click()
  }
}
for (const [name, conflict] of Object.entries(competing))
  test('a list put aside keeps no copy of the draft: ' + name, async ({ context }) => {
    const page = await openTab(context)
    page.on('dialog', dialog => dialog.accept())
    await conflict(page, context)
    await expect(page.locator('#otherVersion')).toContainText('Tjekliste:')
    await expect(page.locator('#otherVersion')).toContainText('Din tjekliste er også ændret')
    await expect(page.locator('#otherVersion')).not.toContainText(secret)
    await page.evaluate(() => easy.reset())
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(secret)
  })

test('a list made again in another tab leaves no copy of the draft when the open list is saved', async ({ context }) => {
  const page = await openTab(context)
  const other = await openTab(context)
  for (const tab of [page, other]) tab.on('dialog', dialog => dialog.accept())
  await page.bringToFront()
  await setOwnAssignment(page, asked)
  await page.locator('#draft0').fill(secret)
  await page.locator('#simple [data-req-cb]').first().check()
  await page.locator('#simple [data-req-edit]').click()
  await setOwnAssignment(other, 'Skriv et brev.')
  await other.getByRole('button', { name: 'Lav listen igen' }).first().click()
  await expect.poll(() => page.evaluate(() => [d.task, Array.isArray(d.reqs)])).toEqual(['Skriv et brev.', false])
  await page.locator('#simple [data-req-edit-box]').fill('Mit eget punkt')
  await page.locator('#simple [data-req-save]').click()
  await expect(page.locator('#simple .reqRow')).toHaveText(['Mit eget punkt'])
  await page.evaluate(() => easy.reset())
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(secret)
})

test('an assignment put aside keeps no copy of the draft', async ({ context }) => {
  const page = await openTab(context)
  const other = await openTab(context)
  page.on('dialog', dialog => dialog.accept())
  await setOwnAssignment(page, asked)
  await page.locator('#draft0').fill(secret)
  await page.bringToFront()
  await page.evaluate(() => easy.custom())
  await setOwnAssignment(other, 'Skriv et brev.')
  await expect.poll(() => page.evaluate(() => d.task)).toBe('Skriv et brev.')
  await page.locator('#ownTask').fill('Skriv en tale.')
  await page.getByRole('button', { name: 'Brug opgaven' }).click()
  await expect(page.locator('#otherVersion')).toContainText('Skriv et brev.')
  await page.evaluate(() => easy.reset())
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(secret)
})

for (const [name, i] of [['a type with four fields', 2], ['a one-page type', 0]])
  test('saving an open list without real changes leaves nothing behind in ' + name, async ({ context }) => {
    const page = await openTab(context)
    page.on('dialog', dialog => dialog.accept())
    await page.evaluate(i => easy.chooseType(i), i)
    await setOwnAssignment(page, asked)
    await page.evaluate(([i, secret]) => { if (references[i]) easy.writeRef(secret); else easy.partInput(0, secret) }, [i, secret])
    await page.locator('#simple [data-req-cb]').nth(1).check()
    const other = await openTab(context)
    await other.evaluate(i => { easy.chooseType(i); easy.go(references[i] ? 0 : 3) }, i)
    await page.bringToFront()
    await page.locator('#simple [data-req-edit]').click()
    const box = page.locator('#simple [data-req-edit-box]')
    await box.fill(await box.inputValue() + '\n')
    await other.locator('#simple [data-req-cb]').nth(0).check()
    await expect.poll(() => page.evaluate(() => d.reqs[0].done)).toBe(true)
    await page.locator('#simple [data-req-save]').click()
    await expect(page.locator('#simple [data-req-cb]:checked')).toHaveCount(2)
    expect(await page.evaluate(() => Object.keys(replaced))).toEqual([])
    await page.evaluate(() => easy.reset())
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(secret)
    await expect(page.locator('#otherVersion')).toBeHidden()
  })

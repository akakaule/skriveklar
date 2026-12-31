const { test, expect } = require('@playwright/test')
const fs = require('node:fs')
const path = require('node:path')

const address = 'http://skriveklar.test/'
const readerLetter = 10

const trialCasesPath = path.resolve(__dirname, '..', '..', '..', 'skriveklar-trial', 'cases.json')
const trialExtraPath = path.resolve(__dirname, '..', '..', '..', 'skriveklar-trial', 'extra_cases.json')

const FALLBACK_LIBRARY = {
  drafts: {
    reason_early: 'Hold biblioteket åbent om aftenen\n\nHver tirsdag og torsdag lukker Birkeby Bibliotek allerede klokken 17. For mange elever og voksne er det umuligt at nå derind efter skole, sport eller arbejde, og flere mangler et roligt sted at lave lektier og låne bøger sidst på dagen.\n\nDerfor foreslår jeg, at kommunen holder biblioteket åbent til klokken 20 tirsdag og torsdag. Det behøver ikke være med fuld betjening hele aftenen, hvis man kan lukke sig ind med sundhedskortet.\n\nJeg håber, at kulturudvalget vil prøve de længere åbningstider i et halvt år og se, hvor mange der bruger tilbuddet.\n\nNora, 9. klasse'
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

function contrastRatio(rgbA, rgbB) {
  const parse = s => s.match(/\d+/g).slice(0, 3).map(Number)
  const lum = ([r, g, b]) => [r, g, b].map(v => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0)
  const l1 = lum(parse(rgbA)), l2 = lum(parse(rgbB))
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

test('splits all 38 trial assignments and prints a review table', async ({ context }) => {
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
    task: c.task,
    points: splitAssignment(c.task)
  })), cases)

  // Every assignment produces >= 2 non-empty multi-word points; check reviewed expectations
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

    // Flag cases where an "og" joins two distinct demands inside one point or a repeated verb reads awkwardly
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

  // Tricky Danish edge cases, lists, and quoted draft sentences
  const tricky = await page.evaluate(() => ({
    contactRel: splitAssignment('Vis to følelser, du har på samme tid.'),
    contactRel2: splitAssignment('Fortæl om noget, I har oplevet sammen.'),
    relVerbOg: splitAssignment('Beskriv en person, der går og taler.'),
    relVerbOgNoComma: splitAssignment('Beskriv en person der går og taler.'),
    sharedObj: splitAssignment('Start og slut med en ledig stol.'),
    quoteContext: splitAssignment('»Lea tog den sidste billet. Ali gik uden et ord.« Fortæl historien som Ali.'),
    quantScope: splitAssignment('Brug højst tre kilder og eksempler.'),
    bullets: splitAssignment('Krav:\n- Beskriv stedet\n- Brug en kilde\n- Slut med et spørgsmål'),
    numbered: splitAssignment('1. Vælg en film\n2. Beskriv en scene\n3. Anbefal filmen'),
    quotedDraft: draftSentences('»Jeg er klar.« Vi går hjem.')
  }))
  expect(tricky.contactRel).toEqual(['Vis to følelser, du har på samme tid'])
  expect(tricky.contactRel2).toEqual(['Fortæl om noget, I har oplevet sammen'])
  expect(tricky.relVerbOg).toEqual(['Beskriv en person, der går og taler'])
  expect(tricky.relVerbOgNoComma).toEqual(['Beskriv en person der går og taler'])
  expect(tricky.sharedObj).toEqual(['Start og slut med en ledig stol'])
  expect(tricky.quoteContext).toEqual(['»Lea tog den sidste billet. Ali gik uden et ord.« Fortæl historien som Ali'])
  expect(tricky.quantScope).toEqual(['Brug højst tre kilder og eksempler'])
  expect(tricky.bullets).toEqual(['Beskriv stedet', 'Brug en kilde', 'Slut med et spørgsmål'])
  expect(tricky.numbered).toEqual(['Vælg en film', 'Beskriv en scene', 'Anbefal filmen'])
  expect(tricky.quotedDraft).toEqual(['»Jeg er klar.«', 'Vi går hjem.'])
})

test('library example: one demand, two demands, missing demand, and no assignment', async ({ context }) => {
  const extra = fs.existsSync(trialExtraPath)
    ? JSON.parse(fs.readFileSync(trialExtraPath, 'utf8'))
    : FALLBACK_LIBRARY
  const page = await openTab(context)
  await page.evaluate(i => easy.chooseType(i), readerLetter)

  // 0 demands (empty assignment): no checklist, no claim, only a kind line
  await expect(page.locator('.reqItem')).toHaveCount(0)
  await page.evaluate(() => easy.go(2))
  await expect(page.locator('#ework')).toContainText('opgave')
  await expect(page.locator('#ework')).not.toContainText('Du har markeret alle krav')
  await expect(page.locator('.reqItem')).toHaveCount(0)

  // Put the library draft in freeform mode
  await page.evaluate(txt => { d.free = true; d.txt = txt; save(); easy.go(3) }, extra.drafts.reason_early)

  // 1 demand
  await setOwnAssignment(page, 'Skriv et læserbrev til lokalavisen om bibliotekets åbningstider. Giv et konkret forslag.')
  await expect(page.locator('.reqSheet')).toContainText('Tjek selv, om alle krav er med')
  await expect(page.locator('.reqItem')).toHaveCount(2)

  // 2 demands (Assignment A: proposal + reason): mark all as in place -> student-attributed done + read aloud, no invented change
  await setOwnAssignment(page, extra.assignments.A)
  const itemsA = page.locator('.reqItem')
  await expect(itemsA).toHaveCount(3)
  for (let i = 0; i < 3; i++) {
    await itemsA.nth(i).getByRole('button', { name: 'Det har jeg med' }).click()
  }
  await expect(page.locator('.reqNext')).toContainText('Du har markeret alle krav')
  await expect(page.locator('.reqNext')).toContainText('højt')

  // Assignment B (+ user statement): mark user statement as Mangler -> next step points directly to it
  page.once('dialog', dialog => dialog.accept())
  await setOwnAssignment(page, extra.assignments.B)
  const itemsB = page.locator('.reqItem')
  await expect(itemsB).toHaveCount(4)
  await itemsB.nth(3).getByRole('button', { name: 'Mangler' }).click()
  await expect(page.locator('.reqNext')).toContainText('udtalelse fra en bruger af biblioteket')
  await expect(page.locator('.reqNext')).not.toContainText('Du har markeret alle krav')
})

test('student can edit, add, remove, merge, and reset points with proper contrast and priority', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en kort reportage. Gengiv en sælgers ord. Brug en lyd.')
  await expect(page.locator('.reqItem')).toHaveCount(3)

  // Edit point 1
  await page.locator('.reqItem').nth(0).getByRole('button', { name: 'Ret' }).click()
  const editInput = page.locator('.reqItem').nth(0).locator('input[type="text"]')
  await editInput.fill('Skriv en kort reportage fra markedet')
  await editInput.press('Enter')
  await expect(page.locator('.reqItem').nth(0)).toContainText('Skriv en kort reportage fra markedet')

  // Add a point
  await page.locator('.reqAdd input').fill('Slut med et billede')
  await page.getByRole('button', { name: 'Tilføj punkt' }).click()
  await expect(page.locator('.reqItem')).toHaveCount(4)
  await expect(page.locator('.reqItem').nth(3)).toContainText('Slut med et billede')

  // Merge point 2 and 3
  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Slå sammen med næste' }).click()
  await expect(page.locator('.reqItem')).toHaveCount(3)
  await expect(page.locator('.reqItem').nth(1)).toContainText('Gengiv en sælgers ord')
  await expect(page.locator('.reqItem').nth(1)).toContainText('Brug en lyd')

  // Remove last point
  await page.locator('.reqItem').nth(2).getByRole('button', { name: 'Fjern' }).click()
  await expect(page.locator('.reqItem')).toHaveCount(2)

  // Priority: Mangler > Ved ikke > unmarked + check WCAG AA contrast (>= 4.5) on all 3 selected button states
  for (const label of ['Det har jeg med', 'Mangler', 'Ved ikke']) {
    const btn = page.locator('.reqItem').nth(0).getByRole('button', { name: label })
    await btn.click()
    const colors = await btn.evaluate(el => {
      const st = getComputedStyle(el)
      return { fg: st.color, bg: st.backgroundColor }
    })
    expect(contrastRatio(colors.fg, colors.bg)).toBeGreaterThanOrEqual(4.5)
  }

  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Ved ikke' }).click()
  await page.locator('.reqItem').nth(0).getByRole('button', { name: 'Mangler' }).click()
  await expect(page.locator('.reqNext')).toContainText('Skriv en kort reportage fra markedet')
  await page.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' }).click()
  await expect(page.locator('.reqNext')).toContainText('Gengiv en sælgers ord')
  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' }).click()
  await expect(page.locator('.reqNext')).toContainText('Du har markeret alle krav')

  // Empty list never claims all requirements are met, and "Del opgaven igen" restores points cleanly
  await page.locator('.reqItem').nth(0).getByRole('button', { name: 'Fjern' }).click()
  await page.locator('.reqItem').nth(0).getByRole('button', { name: 'Fjern' }).click()
  await expect(page.locator('.reqItem')).toHaveCount(0)
  await expect(page.locator('.reqNext')).not.toContainText('Du har markeret alle krav')

  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Del opgaven igen' }).click()
  await expect(page.locator('.reqItem')).toHaveCount(3)
  await page.reload()
  await expect(page.locator('.reqItem')).toHaveCount(3)
  await expect(page.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'false')
})

test('marks and sentence link survive reload and flag when sentence changes, duplicate is removed, or context shifts', async ({ context }) => {
  const page = await openTab(context)
  await page.locator('#draft0').fill('Regnen falder på taget. Sælgeren smiler og siger hej.')
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')

  const item1 = page.locator('.reqItem').nth(1)
  await item1.getByRole('button', { name: 'Det har jeg med' }).click()
  await item1.locator('select').selectOption({ index: 2 })
  await expect(item1).toContainText('Sælgeren smiler og siger hej.')

  // Reload preserves mark & sentence link
  await page.reload()
  const reloadedItem = page.locator('.reqItem').nth(1)
  await expect(reloadedItem.getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')
  await expect(reloadedItem).toContainText('Sælgeren smiler og siger hej.')
  await expect(reloadedItem.locator('.reqStale')).toHaveCount(0)

  // Changing the linked sentence asks to be looked at again
  await page.locator('#draft0').fill('Regnen falder på taget. Sælgeren pakker ned uden et ord.')
  await expect(page.locator('.reqItem').nth(1).locator('.reqStale')).toBeVisible()
  await expect(page.locator('.reqNext')).not.toContainText('Du har markeret alle krav')

  // Confirming clears stale permanently (even after another edit)
  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' }).click()
  await expect(page.locator('.reqItem').nth(1).locator('.reqStale')).toHaveCount(0)
  await page.locator('#draft1').fill('Et nyt afsnit.')
  await expect(page.locator('.reqItem').nth(1).locator('.reqStale')).toHaveCount(0)

  // Duplicate sentence: pick 2nd occurrence, then delete 2nd occurrence -> must flag stale
  await page.locator('#draft0').fill('Det regner. Det regner.')
  await page.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' }).click()
  await page.locator('.reqItem').nth(0).locator('select').selectOption({ index: 2 })
  await expect(page.locator('.reqItem').nth(0).locator('.reqStale')).toHaveCount(0)
  await page.locator('#draft0').fill('Det regner.')
  await expect(page.locator('.reqItem').nth(0).locator('.reqStale')).toBeVisible()

  // Unique sentence duplicated elsewhere while original is replaced -> must flag stale
  await page.locator('#draft1').fill('')
  await page.locator('#draft0').fill('Første sætning. Anden sætning.')
  await page.locator('.reqItem').nth(0).locator('select').selectOption({ index: 1 })
  await expect(page.locator('.reqItem').nth(0).locator('.reqStale')).toHaveCount(0)
  await page.locator('#draft0').fill('Helt ny start. Anden sætning. Første sætning.')
  await expect(page.locator('.reqItem').nth(0).locator('.reqStale')).toBeVisible()
})

test('checklist marks survive two tabs, sleeping tab, concurrent edits, and cross-tab assignment edits', async ({ context }) => {
  const a = await openTab(context)
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord.')
  const b = await openTab(context)
  await expect(b.locator('.reqItem')).toHaveCount(2)

  // Mark in tab A syncs live to tab B
  await a.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' }).click()
  await expect(b.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')

  // Sleeping tab navigates steps without overwriting A's mark
  const sleeper = await openTab(context, { deaf: true })
  await a.locator('.reqItem').nth(1).getByRole('button', { name: 'Mangler' }).click()
  await sleeper.evaluate(() => easy.step(1))
  await a.reload()
  await expect(a.locator('.reqItem').nth(1).getByRole('button', { name: 'Mangler' })).toHaveAttribute('aria-pressed', 'true')

  // Concurrent independent marks in two tabs both survive
  const d1 = await openTab(context, { deaf: true })
  const d2 = await openTab(context, { deaf: true })
  await d1.locator('.reqItem').nth(0).getByRole('button', { name: 'Ved ikke' }).click()
  await d2.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' }).click()
  await a.reload()
  await expect(a.locator('.reqItem').nth(0).getByRole('button', { name: 'Ved ikke' })).toHaveAttribute('aria-pressed', 'true')
  await expect(a.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')

  // Cross-tab assignment change + mark: Tab A marks point, sleeping Tab B adds a 3rd demand -> A's mark survives
  const tA = await openTab(context, { deaf: true })
  const tB = await openTab(context, { deaf: true })
  await tA.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' }).click()
  tB.once('dialog', dialog => dialog.accept())
  await setOwnAssignment(tB, 'Skriv en reportage. Gengiv en sælgers ord. Brug en lyd.')
  await a.reload()
  await expect(a.locator('.reqItem')).toHaveCount(3)
  await expect(a.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')
})

test('conflict recovery preserves saved checklist marks on insert', async ({ context }) => {
  const a = await openTab(context, { deaf: true })
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord.')
  const b = await openTab(context)
  await b.locator('#draft0').fill('Tekst fra fane B.')
  await b.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' }).click()
  await a.locator('#draft0').fill('Tekst fra fane A.')
  await expect(a.locator('#otherVersion')).toBeVisible()
  await a.getByRole('button', { name: 'Sæt den ind i min tekst' }).click()
  await expect(a.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')
})

test('old saved drafts open unchanged and without inventing claims', async ({ context }) => {
  const page = await openTab(context)
  await page.evaluate(() => {
    localStorage.clear()
    const oldWithTask = { parts: ['Gammel reportage', '', '', ''], txt: 'Gammel reportage', task: 'Skriv en reportage. Gengiv en sælgers ord.', free: false, marks: {}, checks: {} }
    const oldNoTask = { parts: ['Gammelt debatindlæg', '', '', ''], txt: 'Gammelt debatindlæg', task: '', free: false, marks: {}, checks: {} }
    localStorage.setItem('skriv9d0', JSON.stringify(oldWithTask))
    localStorage.setItem('skriv9d9', JSON.stringify(oldNoTask))
    localStorage.setItem('skriv9last', '0')
  })
  await page.reload()
  await expect(page.locator('#draft0')).toHaveValue('Gammel reportage')
  await expect(page.locator('.reqItem')).toHaveCount(2)

  // Draft without task opens cleanly with zero checklist items
  await page.evaluate(() => easy.chooseType(9))
  await expect(page.locator('#draft0')).toHaveValue('Gammelt debatindlæg')
  await expect(page.locator('.reqItem')).toHaveCount(0)
})

test('phone widths (375px and 320px) have no horizontal overflow even with largest text and long quotes', async ({ context }) => {
  const page = await openTab(context, { viewport: { width: 375, height: 812 } })
  await page.locator('#draft0').fill('Regnen trommer på taget over skolegården hele formiddagen, mens eleverne løber mellem boderne med kasser fulde af gamle bøger og varme vafler.')
  await setOwnAssignment(page, 'Skriv en kort reportage til skolebladet fra loppemarkedet. Gengiv en sælgers ord.')
  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Mangler' }).click()
  await page.locator('.reqItem').nth(0).locator('select').selectOption({ index: 1 })

  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)

  // Largest reading setting + extra spacing at 375px
  await page.evaluate(() => { easy.update('size', 2); easy.update('spacing', true); easy.close() })
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)

  // Narrow 320px viewport in normal size
  await page.evaluate(() => { easy.update('size', 0); easy.update('spacing', false); easy.close() })
  await page.setViewportSize({ width: 320, height: 640 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
})

test('keyboard-only flow works for marking, editing, adding and removing points', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')

  // Focus first status button and toggle with Space
  const okBtn = page.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' })
  await okBtn.focus()
  await page.keyboard.press('Space')
  await expect(okBtn).toHaveAttribute('aria-pressed', 'true')

  // Edit via keyboard Enter & Escape
  const editBtn = page.locator('.reqItem').nth(0).getByRole('button', { name: 'Ret' })
  await editBtn.focus()
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('INPUT')
  await page.keyboard.type(' – rettet')
  await page.keyboard.press('Escape')
  await expect(page.locator('.reqItem').nth(0)).not.toContainText('rettet')

  // Add via keyboard Enter
  const addInput = page.locator('.reqAdd input')
  await addInput.focus()
  await page.keyboard.type('Nyt krav med tastatur')
  await page.keyboard.press('Enter')
  await expect(page.locator('.reqItem')).toHaveCount(3)

  // Remove keeps focus inside checklist (not dropped to body)
  await page.locator('.reqItem').nth(2).getByRole('button', { name: 'Fjern' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.reqItem')).toHaveCount(2)
  expect(await page.evaluate(() => !!document.activeElement?.closest('.reqSheet'))).toBe(true)
})

test('print includes checklist with text when used, omits checklist when unused, and preserves guide print', async ({ context }) => {
  const page = await openTab(context)
  await page.locator('#draft0').fill('Birkeby Bibliotek lukker kl. 17. Jeg foreslår åbent til kl. 20.')

  // Without assignment: print shows text and NO checklist
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#printGuideSheet')).toBeVisible()
  await expect(page.locator('#printGuideSheet')).toContainText('Birkeby Bibliotek lukker kl. 17.')
  await expect(page.locator('#printGuideSheet')).not.toContainText('Tjekliste')
  await page.emulateMedia({ media: 'screen' })

  // With assignment + marks + sentence: print shows text AND checklist
  await setOwnAssignment(page, 'Skriv et læserbrev. Giv et forslag og en udtalelse.')
  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' }).click()
  await page.locator('.reqItem').nth(1).locator('select').selectOption({ index: 2 })
  await page.locator('.reqItem').nth(2).getByRole('button', { name: 'Mangler' }).click()

  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#printGuideSheet')).toContainText('Birkeby Bibliotek lukker kl. 17.')
  await expect(page.locator('#printGuideSheet')).toContainText('Tjekliste')
  await expect(page.locator('#printGuideSheet')).toContainText('Det har jeg med')
  await expect(page.locator('#printGuideSheet')).toContainText('Mangler')
  await expect(page.locator('#printGuideSheet')).toContainText('Jeg foreslår åbent til kl. 20.')

  // Explicit guide print still prints the guide and resets cleanly
  await page.emulateMedia({ media: 'screen' })
  await page.evaluate(() => { window.print = () => {}; easy.printGuide() })
  await expect(page.locator('#printGuideSheet')).toContainText('Skriveguide')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(page.locator('#printGuideSheet')).toContainText('Tjekliste')
})

test('AI output removes Begynd her, Fem minutters øvelse, and Opgaven rating while keeping fast check', async ({ context }) => {
  const page = await openTab(context)
  const draft = 'Hver tirsdag lukker biblioteket kl. 17. Det er alt for tidligt for mange elever og voksne, som gerne vil låne bøger og læse lektier i ro og mag efter skole og arbejde. Derfor foreslår jeg, at biblioteket holder åbent til kl. 20.'
  await page.locator('#draft0').fill(draft)
  await setOwnAssignment(page, 'Skriv et læserbrev. Giv et forslag.')

  const rendered = await page.evaluate(() => {
    const schema = schemaFor(linesOf(d))
    const sample = JSON.stringify({ A: 1, B: 2, C: 3, D: 0, reader: 2, style: 1 })
    const html = renderJudgement(sample, { doc: d, id: idx })
    const readyNoReportPanel = (() => { const prev = ready; ready = true; const p = aiPanel(); ready = prev; return p })()
    return {
      schemaKeys: Object.keys(schema.properties),
      html,
      panel: aiPanel(),
      readyNoReportPanel,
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
  expect(rendered.readyNoReportPanel).toContain('Du tjekker selv kravene')
  expect(rendered.prompt).not.toContain('fem minutter')
  expect(rendered.simple).not.toContain('Se på del')
  expect(rendered.simple).toContain('Du tjekker selv kravene')

  // Classic Feedback keeps fast check ("Prøv først" or "Arbejd med sammenhængen") AND shows checklist
  await page.evaluate(() => easy.classic(2))
  await expect(page.locator('#content .coach')).toBeVisible()
  await expect(page.locator('#content .reqSheet')).toBeVisible()
})

test('classic editing, adding, sync, and non-destructive typo/clear work cleanly', async ({ context }) => {
  const page = await openTab(context)
  // Start with a Simple assignment so hidden Simple host existed previously
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')
  await page.evaluate(() => easy.classic(1))

  // Edit and add inside Classic must target Classic controls, NOT hidden Simple ones
  await page.locator('#classicReqs .reqItem').nth(0).getByRole('button', { name: 'Ret' }).click()
  const editInp = page.locator('#classicReqs [data-req-edit-input]')
  await editInp.fill('Skriv en skarp reportage')
  await editInp.press('Enter')
  await expect(page.locator('#classicReqs .reqItem').nth(0)).toContainText('Skriv en skarp reportage')

  await page.locator('#classicReqs [data-req-add-input]').fill('Ekstra punkt i klassisk')
  await page.locator('#classicReqs').getByRole('button', { name: 'Tilføj punkt' }).click()
  await expect(page.locator('#classicReqs .reqItem')).toHaveCount(3)

  await page.locator('#classicReqs .reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' }).click()

  // Fix a typo or add a demand in Classic textarea -> does NOT wipe marks, shows "Opdatér tjekliste"
  await page.locator('#content summary', { hasText: 'Brug din egen opgaveformulering' }).click()
  const ta = page.getByRole('textbox', { name: 'Din opgave' })
  await ta.fill('Skriv en reportage. Gengiv en sælgers ord. Brug en lyd.')
  await expect(page.locator('#classicReqs .reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#classicReqs')).toContainText('Opdatér tjekliste')

  // Ordinary mark does NOT dismiss the "Opdatér tjekliste" bar
  await page.locator('#classicReqs .reqItem').nth(0).getByRole('button', { name: 'Ved ikke' }).click()
  await expect(page.locator('#classicReqs')).toContainText('Opdatér tjekliste')

  // Clicking "Opdatér tjekliste" actually updates points AND persists across reload while keeping unchanged mark
  page.once('dialog', dialog => dialog.accept())
  await page.locator('#classicReqs').getByRole('button', { name: 'Opdatér tjekliste' }).click()
  await expect(page.locator('#classicReqs .reqItem')).toHaveCount(3)
  await expect(page.locator('#classicReqs .reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(page.locator('.reqItem')).toHaveCount(3)
  await expect(page.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')

  // Clearing Classic textarea temporarily does NOT destroy marked checklist until confirmed
  await page.evaluate(() => easy.classic(1))
  await page.locator('#content summary', { hasText: 'Brug din egen opgaveformulering' }).click()
  await page.getByRole('textbox', { name: 'Din opgave' }).fill('')
  await expect(page.locator('#classicReqs .reqItem')).toHaveCount(3)
  await expect(page.locator('#classicReqs')).toContainText('Fjern tjekliste')
})

test('text change in one tab, storage failure warning in #estate, and retry all work', async ({ context }) => {
  const a = await openTab(context)
  await setOwnAssignment(a, 'Skriv en reportage. Gengiv en sælgers ord.')
  const b = await openTab(context, { deaf: true })

  // B fails to save its mark -> #estate must immediately warn the student!
  await b.evaluate(() => {
    const orig = Storage.prototype.setItem
    window.__blockSave = true
    Storage.prototype.setItem = function (k, v) {
      if (window.__blockSave && k.startsWith('skriv9d')) throw new DOMException('full', 'QuotaExceededError')
      return orig.call(this, k, v)
    }
  })
  await b.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' }).click()
  await expect(b.locator('#estate')).toContainText('kan ikke gemme')

  await a.locator('#draft0').fill('Ny tekst skrevet i fane A.')
  await b.evaluate(() => { window.__blockSave = false; save() })

  await a.reload()
  await expect(a.locator('#draft0')).toHaveValue('Ny tekst skrevet i fane A.')
  await expect(a.locator('.reqItem').nth(0).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')
})

test('read-aloud controls are visible outside #simple in Classic mode', async ({ context }) => {
  const page = await openTab(context)
  await page.addInitScript(() => {
    window.SpeechSynthesisUtterance = function (text) { this.text = text }
    window.speechSynthesis.getVoices = () => [{ lang: 'da-DK', localService: true, name: 'Test Danish' }]
    window.speechSynthesis.speak = () => {}
    window.speechSynthesis.cancel = () => {}
  })
  await page.reload()
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')
  await page.evaluate(() => easy.classic(1))
  await page.locator('#classicReqs').getByRole('button', { name: 'Læs op' }).click()
  await expect(page.locator('#reader')).toBeVisible()
  await expect(page.locator('#saying')).toContainText('Tjekliste fra din opgave')
  await page.locator('#reader').getByRole('button', { name: 'Stop' }).click()
  await expect(page.locator('#reader')).toBeHidden()
})

test('Round 2 regressions: consecutive Ret, Classic clear + Simple restore, duplicate conflict insert, concurrent sync', async ({ context }) => {
  const page = await openTab(context)
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')

  // Clicking Ret on point 1 then Ret on point 2 must NOT copy point 1's text into point 2's editor
  await page.locator('.reqItem').nth(0).getByRole('button', { name: 'Ret' }).click()
  await page.locator('[data-req-edit-input]').fill('Midlertidig redigering 1')
  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Ret' }).click()
  await expect(page.locator('[data-req-edit-input]')).toHaveValue('Gengiv en sælgers ord')
  await page.locator('[data-req-edit-input]').press('Escape')

  // Classic clear preserves marks, and restoring the same assignment in Simple keeps those marks
  await page.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' }).click()
  await page.evaluate(() => easy.classic(1))
  await page.locator('#content summary', { hasText: 'Brug din egen opgaveformulering' }).click()
  await page.getByRole('textbox', { name: 'Din opgave' }).fill('')
  await page.evaluate(() => easy.back())
  await setOwnAssignment(page, 'Skriv en reportage. Gengiv en sælgers ord.')
  await expect(page.locator('.reqItem').nth(1).getByRole('button', { name: 'Det har jeg med' })).toHaveAttribute('aria-pressed', 'true')

  // Conflict insert with duplicate requirement texts (only 2nd marked) must NOT mark both
  const dupResult = await page.evaluate(() => {
    const base = [
      { id: 'a1', text: 'Brug en kilde', status: '', quote: '' },
      { id: 'a2', text: 'Brug en kilde', status: 'ok', quote: '' }
    ]
    const extra = [
      { id: 'a1', text: 'Brug en kilde', status: '', quote: '' },
      { id: 'a2', text: 'Brug en kilde', status: 'ok', quote: '' }
    ]
    return mergeConflictReqs(base, extra).map(r => r.status)
  })
  expect(dupResult).toEqual(['', 'ok'])

  // Concurrent sync in one tab + ordinary mark in another keeps BOTH the new reqTask and the mark
  const syncMerge = await page.evaluate(() => {
    const base = { reqTask: 'T1', reqs: [{ id: '1', text: 'Krav A', status: '', quote: '' }, { id: '2', text: 'Krav B', status: '', quote: '' }] }
    const localMark = { reqTask: 'T1', reqs: [{ id: '1', text: 'Krav A', status: 'ok', quote: '' }, { id: '2', text: 'Krav B', status: '', quote: '' }] }
    const remoteSync = { reqTask: 'T2', reqs: [{ id: '9', text: 'Krav A', status: '', quote: '' }, { id: '10', text: 'Krav B', status: '', quote: '' }, { id: '11', text: 'Krav C', status: '', quote: '' }] }
    return mergeReqs(base, localMark, remoteSync)
  })
  expect(syncMerge.reqTask).toBe('T2')
  expect(syncMerge.reqs).toHaveLength(3)
  expect(syncMerge.reqs[0].status).toBe('ok')
})

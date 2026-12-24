// Devices running KPI drill-down: the count matches the rows, the rows exclude lights and off devices, the power button
// switches a device off (count and list follow), clicking a row selects the item in the home and closes the popover,
// clicking outside closes it, Escape closes it and gives the focus back to the tile (and leaves an open search palette
// its own Escape), the keyboard focus is never dropped, and the list stays on screen: where the tiles wrap, while the
// window is resized, and at every wide width in a language with long tile texts. `npm run dev` must be running first.
// Run: npm run check:devices
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1600, height: 900 }, locale: 'en-US' })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.goto(BASE)
await p.waitForFunction(() => Boolean(window.__homescape?.getState), null, { timeout: 60_000 })

const plan = {
  version: 1,
  levels: [
    {
      id: 'lvl',
      name: 'Ground floor',
      elevation: 0,
      rooms: [{ id: 'living', name: 'Living room', floor: 'wood', x: 0, z: 0, w: 5, d: 4 }],
      items: [
        { id: 'plug', kind: 'powerStrip', x: 1, z: 0.4, rot: 0, entityId: 'switch.test_plug' },
        { id: 'tv', kind: 'tv', x: 3, z: 0.4, rot: 0, entityId: 'media_player.test_tv' },
        { id: 'lamp', kind: 'pendant', x: 2, z: 2, rot: 0, entityId: 'light.test_lamp' },
        { id: 'off', kind: 'powerStrip', x: 4, z: 0.4, rot: 0, entityId: 'switch.test_off' },
      ],
    },
  ],
}
await p.evaluate((plan) => {
  const h = window.__homescape
  h.getState().layout.setLayout(plan)
  h.setEntity({ entity_id: 'switch.test_plug', state: 'on', attributes: { friendly_name: 'Desk plug' } })
  h.setEntity({ entity_id: 'media_player.test_tv', state: 'playing', attributes: { friendly_name: 'TV' } })
  h.setEntity({ entity_id: 'light.test_lamp', state: 'on', attributes: { friendly_name: 'Lamp' } })
  h.setEntity({ entity_id: 'switch.test_off', state: 'off', attributes: { friendly_name: 'Off plug' } })
  h.setMode('view')
  h.focusRoom('living')
}, plan)
await p.waitForSelector('body[data-ready="1"]', { state: 'attached', timeout: 60_000 })
await p.waitForTimeout(2000)

const DIALOG = '[role="dialog"][aria-label="Devices running"]'
const focused = () => p.evaluate(() => document.activeElement?.id ?? '')
const tileValue = async () => (await p.textContent('#kpi-devices')).replace(/\s+/g, ' ').trim()
ok(/Devices running\s*2/.test(await tileValue()), `KPI counts 2 running devices, not lights or off devices (${await tileValue()})`)

await p.click('#kpi-devices')
await p.waitForSelector('[role="dialog"][aria-label="Devices running"]')
const dialog = await p.textContent('[role="dialog"][aria-label="Devices running"]')
ok(/Desk plug/.test(dialog) && /TV/.test(dialog), 'Drill-down lists the two running devices')
ok(!/Lamp/.test(dialog) && !/Off plug/.test(dialog), 'The list excludes lights and off devices')
ok((await p.locator('[role="dialog"][aria-label="Devices running"] button[title="Turn off"]').count()) === 2, 'Each running device has a power button')

// Power off the plug: count and list must follow.
const rows = p.locator('[role="dialog"][aria-label="Devices running"] button[title="Turn off"]')
await rows.first().focus()
await p.keyboard.press('Enter')
await p.waitForTimeout(900)
ok((await focused()) === 'kpi-devices', `When the focused row goes away the focus moves to the tile (${await focused()})`)
const after = await p.textContent('[role="dialog"][aria-label="Devices running"]')
ok(/TV/.test(after) && !/Desk plug/.test(after), 'Switching a device off removes it from the list')
ok(/Devices running\s*1/.test(await tileValue()), `KPI count follows the list (${await tileValue()})`)

// Clicking a row selects its item in the 3D view and closes the drill-down.
await p.locator('[role="dialog"][aria-label="Devices running"] button[title="Show in the home"]').first().click()
await p.waitForTimeout(600)
const selected = await p.evaluate(() => window.__homescape.getState().layout.selection)
ok(selected?.type === 'item' && selected.id === 'tv', `Clicking a row selects the item in the home (${JSON.stringify(selected)})`)
ok(!(await p.$('[role="dialog"][aria-label="Devices running"]')), 'Drill-down closes after navigating')
ok((await focused()) === 'kpi-devices', `Navigating leaves the focus on the tile (${await focused()})`)

// Clicking outside closes it too.
await p.click('#kpi-devices')
await p.waitForSelector('[role="dialog"][aria-label="Devices running"]')
await p.mouse.click(800, 700)
await p.waitForTimeout(300)
ok(!(await p.$('[role="dialog"][aria-label="Devices running"]')), 'Clicking outside closes the drill-down')

// Escape closes it and the focus goes back to the tile, from the tile and from inside the list.
await p.evaluate(() => window.__homescape.getState().layout.select({ type: 'item', id: 'tv' }))
await p.click('#kpi-devices')
await p.waitForSelector(DIALOG)
await p.keyboard.press('Escape')
await p.waitForTimeout(300)
ok(!(await p.$(DIALOG)), 'Escape closes the drill-down')
ok((await focused()) === 'kpi-devices', `Escape leaves the focus on the tile (${await focused()})`)
await p.click('#kpi-devices')
await p.waitForSelector(DIALOG)
await p.locator(`${DIALOG} button[title="Show in the home"]`).first().focus()
await p.keyboard.press('Escape')
await p.waitForTimeout(300)
ok(!(await p.$(DIALOG)), 'Escape closes the drill-down from a row')
ok((await focused()) === 'kpi-devices', `Escape from a row returns the focus to the tile (${await focused()})`)
const kept = await p.evaluate(() => window.__homescape.getState().layout.selection)
ok(kept?.type === 'item' && kept.id === 'tv', `Escape closes only the drill-down, the selection stays (${JSON.stringify(kept)})`)

// The search palette opens by keyboard over the open list: Escape must reach the palette, and the focus must not be
// pulled out of it.
await p.click('#kpi-devices')
await p.waitForSelector(DIALOG)
await p.keyboard.press('Control+k')
await p.waitForSelector('#search-palette')
await p.waitForTimeout(300)
await p.keyboard.press('Escape')
await p.waitForTimeout(300)
ok(!(await p.$('#search-palette')) && !(await p.$(DIALOG)), 'Escape closes the search palette opened over the drill-down, and the drill-down')
if (await p.$('#search-palette')) {
  await p.focus('#search-palette')
  await p.keyboard.press('Escape')
}

// The narrowest width that shows the tiles: they wrap, and the list must stay on screen, starting no further left than
// the tile row, whichever tile row it hangs from.
const inside = async (page, width) => {
  const box = await page.locator(DIALOG).boundingBox()
  const row = await page.locator('#kpi-tiles').boundingBox()
  return { good: Boolean(box && row && box.x >= row.x - 0.5 && box.x + box.width <= width), box }
}
await p.setViewportSize({ width: 1024, height: 768 })
await p.waitForTimeout(600)
await p.click('#kpi-devices')
await p.waitForSelector(DIALOG)
const narrow = await inside(p, 1024)
ok(narrow.good && narrow.box.y + narrow.box.height <= 768, `The drill-down stays on screen at 1024 wide (${JSON.stringify(narrow.box)})`)
await p.keyboard.press('Escape')

// Resizing the window with the list open: it follows the tile.
await p.setViewportSize({ width: 1600, height: 900 })
await p.waitForTimeout(600)
await p.click('#kpi-devices')
await p.waitForSelector(DIALOG)
await p.setViewportSize({ width: 1024, height: 768 })
await p.waitForTimeout(600)
const resized = await inside(p, 1024)
ok(resized.good, `The open drill-down stays on screen when the window narrows (${JSON.stringify(resized.box)})`)
await p.keyboard.press('Escape')

// Opening changes the tile's own text ("click to close"), which in a language with long texts widens the tile and can
// wrap it to the start of the next row: the list must follow. Every wide width in Hindi, with the demo home.
const ctx = await b.newContext({ viewport: { width: 1280, height: 768 }, locale: 'en-US' })
await ctx.addInitScript(() => {
  try {
    localStorage.setItem('homescape-lang', 'hi')
  } catch {
    /* no storage */
  }
})
const h = await ctx.newPage()
h.on('pageerror', (e) => errors.push(e.message))
await h.goto(BASE)
await h.waitForSelector('body[data-ready="1"]', { state: 'attached', timeout: 60_000 })
await h.evaluate(() => window.__homescape.setMode('view'))
await h.waitForTimeout(1500)
const off = []
let wrapped = 0
for (let w = 1280; w <= 1920; w += 4) {
  await h.setViewportSize({ width: w, height: 768 })
  await h.waitForTimeout(60)
  const before = await h.locator('#kpi-devices').boundingBox()
  await h.click('#kpi-devices')
  await h.waitForSelector('#kpi-tiles [role="dialog"]')
  const after = await h.locator('#kpi-devices').boundingBox()
  if (after.y > before.y + 1) wrapped += 1
  const box = await h.locator('#kpi-tiles [role="dialog"]').boundingBox()
  if (box.x < 0 || box.x + box.width > w) off.push(`${w}: x=${box.x.toFixed(0)}`)
  await h.keyboard.press('Escape')
}
ok(off.length === 0, `The drill-down stays on screen in Hindi from 1280 to 1920 wide (${off.slice(0, 3).join(', ')})`)
ok(wrapped > 0, `The sweep covers widths where opening wraps the tile to the next row (${wrapped})`)
await ctx.close()

ok(errors.length === 0, `No page errors (${errors.slice(0, 3).join(' / ')})`)
await b.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nAll drill-down checks passed')
process.exit(failures ? 1 : 0)

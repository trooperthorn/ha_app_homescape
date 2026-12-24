// Devices running KPI drill-down: the count matches the rows, the rows exclude lights and off devices, the power button
// switches a device off (count and list follow), clicking a row selects the item in the home and closes the popover,
// clicking outside closes it, Escape closes it and gives the focus back to the tile, and at the narrowest width that shows
// the tiles the list stays on screen. `npm run dev` must be running first. Run: npm run check:devices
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
ok((await rows.count()) === 2, 'Two power buttons present')
await rows.first().click()
await p.waitForTimeout(900)
const after = await p.textContent('[role="dialog"][aria-label="Devices running"]')
ok(/TV/.test(after) && !/Desk plug/.test(after), 'Switching a device off removes it from the list')
ok(/Devices running\s*1/.test(await tileValue()), `KPI count follows the list (${await tileValue()})`)

// Clicking a row selects its item in the 3D view and closes the drill-down.
await p.locator('[role="dialog"][aria-label="Devices running"] button[title="Show in the home"]').first().click()
await p.waitForTimeout(600)
const selected = await p.evaluate(() => window.__homescape.getState().layout.selection)
ok(selected?.type === 'item' && selected.id === 'tv', `Clicking a row selects the item in the home (${JSON.stringify(selected)})`)
ok(!(await p.$('[role="dialog"][aria-label="Devices running"]')), 'Drill-down closes after navigating')

// Clicking outside closes it too.
await p.click('#kpi-devices')
await p.waitForSelector('[role="dialog"][aria-label="Devices running"]')
await p.mouse.click(800, 700)
await p.waitForTimeout(300)
ok(!(await p.$('[role="dialog"][aria-label="Devices running"]')), 'Clicking outside closes the drill-down')

// Escape closes it and the focus goes back to the tile, from the tile and from inside the list.
const DIALOG = '[role="dialog"][aria-label="Devices running"]'
const focused = () => p.evaluate(() => document.activeElement?.id ?? '')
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

// The narrowest width that shows the tiles: they wrap, and the list must stay on screen whichever tile row it hangs from.
await p.setViewportSize({ width: 1024, height: 768 })
await p.waitForTimeout(600)
await p.click('#kpi-devices')
await p.waitForSelector(DIALOG)
const box = await p.locator(DIALOG).boundingBox()
ok(box && box.x >= 0 && box.x + box.width <= 1024 && box.y + box.height <= 768, `The drill-down stays on screen at 1024 wide (${JSON.stringify(box)})`)
await p.keyboard.press('Escape')

ok(errors.length === 0, `No page errors (${errors.slice(0, 3).join(' / ')})`)
await b.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nAll drill-down checks passed')
process.exit(failures ? 1 : 0)

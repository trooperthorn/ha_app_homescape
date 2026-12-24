// Room heights, vaulted ceiling, wall thickness and the end of a wall beside an opening: a ceiling height per room (a
// shared wall takes the taller room's), a vault with gables on the walls across its ridge, a thick wall with the items on
// it moved to its faces, and no post left at the free end of a wall whose opening reaches that end. `npm run dev` must be
// running first. Run: npm run check:heights   Screenshots: shots/heights-*.png
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

mkdirSync('shots', { recursive: true })
let failures = 0
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const p = await b.newPage({ viewport: { width: 1600, height: 900 }, locale: 'en-US' })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
await p.goto(BASE)
await p.waitForFunction(() => Boolean(window.__homescape?.getState), null, { timeout: 60_000 })

const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const settle = (ms = 900) => p.waitForTimeout(ms)
const room = (id) => p.evaluate((id) => window.__homescape.getState().layout.layout.levels[0].rooms.find((r) => r.id === id), id)
const item = (id) => p.evaluate((id) => window.__homescape.getState().layout.layout.levels[0].items.find((i) => i.id === id), id)
// Height of the first thing under a point, seen from above (0: the floor)
const top = (x, z) => p.evaluate(([x, z]) => window.__homescape.pick(x, 12, z, 0, -1, 0).then((h) => (h ? +h.y.toFixed(2) : null)), [x, z])

// A dining room and a kitchen that are one open space, a great room in front of both. The wall between the kitchen and the
// great room (z = 4, x 2..5) ends freely at x = 2: the dining room has no wall to either. A wall opening up to the ceiling
// sits at that end, a TV hangs on the wall further along. A bedroom to the right shares the wall x = 5 with the kitchen.
const plan = {
  version: 1,
  levels: [
    {
      id: 'lvl',
      name: 'Ground floor',
      elevation: 0,
      rooms: [
        { id: 'dining', name: 'Dining room', floor: 'wood', x: 0, z: 0, w: 2, d: 4, open: ['kitchen', 'great'] },
        { id: 'kitchen', name: 'Kitchen', floor: 'tile', x: 2, z: 0, w: 3, d: 4 },
        { id: 'great', name: 'Great room', floor: 'wood', x: 0, z: 4, w: 5, d: 4 },
        { id: 'bed', name: 'Bedroom', floor: 'wood', x: 5, z: 0, w: 4, d: 4 },
      ],
      items: [
        { id: 'gap', kind: 'door', variant: 'opening', x: 2.55, z: 3.79, rot: Math.PI, len: 1, len2: 2.6 },
        { id: 'tv', kind: 'tv', x: 4.2, z: 3.84, rot: Math.PI },
      ],
    },
  ],
}
await p.evaluate((plan) => {
  const h = window.__homescape
  h.getState().layout.setLayout(plan)
  h.setTheme('day')
  h.setMode('view')
}, plan)
await p.waitForSelector('body[data-ready="1"]', { state: 'attached', timeout: 60_000 })
await settle(2500)

// --- The free end of a wall: an opening that reaches it leaves no post (no stub of wall, no casing) ---
const post = []
for (const z of [3.98, 4.02]) for (let x = 1.9; x <= 2.12; x += 0.02) if ((await top(x, z)) > 0.5) post.push(`${x.toFixed(2)},${z}`)
ok(post.length === 0, `No post at the free end of the wall beside the opening (hits: ${post.join(' ') || 'none'})`)
ok((await top(2.55, 4)) === 0 && (await top(3.6, 4)) === 2.6, 'The opening is clear and the wall after it stands')
const ends = await p.evaluate(async () => {
  const geo = await import('/src/model/geometry.ts')
  const lv = window.__homescape.getState().layout.layout.levels[0]
  const gap = lv.items.find((i) => i.id === 'gap')
  // Mid-wall the same opening keeps both sides of its casing
  return [geo.openingFreeEnds(gap, lv.rooms), geo.openingFreeEnds({ ...gap, x: 3.5 }, lv.rooms)]
})
ok(ends[0] === 'pos' && ends[1] === null, `Only the end at the free end of the wall loses its casing (${ends.join(', ')})`)
await p.screenshot({ path: 'shots/heights-end.png' })

// --- Ceiling height per room: a shared wall takes the taller room's, an opening up to the ceiling follows ---
await p.evaluate(() => {
  window.__homescape.setMode('edit')
  window.__homescape.select({ type: 'room', id: 'great' })
})
await p.waitForSelector('#h-great')
await p.locator('#h-great').fill('3.4 m')
await p.locator('#h-great').press('Enter')
await settle()
ok((await room('great')).height === 3.4, 'The room card sets the ceiling height')
const heights = await p.evaluate(async () => {
  const geo = await import('/src/model/geometry.ts')
  const rules = await import('/src/model/rules.ts')
  const lv = window.__homescape.getState().layout.layout.levels[0]
  const find = (id) => lv.rooms.find((r) => r.id === id)
  const run = (id, horizontal, line) => geo.wallRuns(find(id), lv.rooms, 'walls', true).find((r) => r.horizontal === horizontal && Math.abs(r.line - line) < 1e-6)
  return {
    shared: run('kitchen', true, 4).h,
    own: run('kitchen', true, 0).h,
    plate: geo.plateHeight(lv.rooms),
    high: rules.mountRange('tv', undefined, undefined, rules.ceilingOver(lv, { x: 2.5, z: 6 })).max,
    low: rules.mountRange('tv', undefined, undefined, rules.ceilingOver(lv, { x: 7, z: 2 })).max,
  }
})
ok(heights.shared === 3.4 && heights.own === 2.6 && heights.plate === 3.4, `The wall to the taller room is as high as it, the others keep their own height (${heights.shared} / ${heights.own} m)`)
ok(Math.abs(heights.high - heights.low - 0.8) < 1e-6, `Wall items can hang higher in the taller room (up to ${heights.high} m, ${heights.low} m elsewhere)`)
await p.evaluate(() => {
  window.__homescape.select(null)
  window.__homescape.setMode('view')
})
await settle(1500)
ok((await top(3.6, 4)) === 3.4 && (await top(2.55, 4)) === 0, 'The shared wall is drawn 3.4 m high, with no wall above the opening up to the ceiling')

// --- Vaulted ceiling: two slopes up to a ridge, gables on the walls across it ---
await p.evaluate(() => {
  window.__homescape.setMode('edit')
  window.__homescape.select({ type: 'room', id: 'bed' })
})
await p.waitForSelector('[data-vault="x"]')
await p.click('[data-vault="x"]')
await settle()
const vault = await p.evaluate(async () => {
  const geo = await import('/src/model/geometry.ts')
  const bed = window.__homescape.getState().layout.layout.levels[0].rooms.find((r) => r.id === 'bed')
  return { vault: bed.vault, ridge: geo.ceilingAt(bed, 7, 2), quarter: geo.ceilingAt(bed, 7, 1), edge: geo.ceilingAt(bed, 7, 0), rise: Boolean(document.querySelector('#vault-rise-bed')) }
})
ok(vault.vault?.axis === 'x' && vault.vault.rise === 1 && vault.rise, 'The room card makes the ceiling a vault and offers its rise')
ok(Math.abs(vault.ridge - 3.6) < 1e-6 && Math.abs(vault.quarter - 3.1) < 1e-6 && Math.abs(vault.edge - 2.6) < 1e-6, `The ceiling rises from the walls to the ridge (${vault.edge} / ${vault.quarter} / ${vault.ridge} m)`)
await p.evaluate(() => {
  window.__homescape.select(null)
  window.__homescape.setMode('view')
})
await settle(1500)
// The wall to the kitchen (x = 5) lies across the ridge: its gable peaks in the middle
const gable = [await top(5, 0.6), await top(5, 2), await top(5, 3.4)]
ok(Math.abs(gable[1] - 3.6) < 0.02 && Math.abs(gable[0] - 2.9) < 0.03 && Math.abs(gable[2] - 2.9) < 0.03, `The wall across the ridge carries a gable (${gable.join(' / ')} m)`)
await p.screenshot({ path: 'shots/heights-vault.png' })
await p.evaluate(() => {
  window.__homescape.setMode('edit')
  window.__homescape.select({ type: 'room', id: 'bed' })
})
await p.click('[data-vault="flat"]')
await settle()
ok((await room('bed')).vault === undefined, 'Flat takes the vault away')

// --- Wall thickness: the wall grows on both sides, the items on it stay on its face ---
await p.evaluate(() => window.__homescape.select({ type: 'wall', id: 'kitchen', wall: 'great' }))
await p.waitForSelector('#wall-thick')
await p.locator('#wall-thick').fill('0.4 m')
await p.locator('#wall-thick').press('Enter')
await settle()
const tv = await item('tv')
ok((await room('kitchen')).thick?.great === 0.4 && Math.abs(tv.z - 3.69) < 0.002, `The wall card sets the thickness and the TV moves with the face of the wall (z ${tv.z.toFixed(3)})`)
const fits = await p.evaluate(async () => {
  const rules = await import('/src/model/rules.ts')
  const geo = await import('/src/model/geometry.ts')
  const lv = window.__homescape.getState().layout.layout.levels[0]
  const tv = lv.items.find((i) => i.id === 'tv')
  const snap = geo.wallSnap(lv.rooms, 4.2, 3.6, 0.2)
  return { check: rules.checkItem(lv, tv, 'tv').ok, snapZ: snap?.z }
})
ok(fits.check && Math.abs(fits.snapZ - 3.69) < 0.002, `Items snap to the face of the thick wall (z ${fits.snapZ})`)
await p.evaluate(() => {
  window.__homescape.select(null)
  window.__homescape.setMode('view')
})
await settle(1500)
ok((await top(3.3, 3.84)) === 3.4 && (await top(3.3, 4.16)) === 3.4 && (await top(3.3, 3.74)) === 0, 'The wall is drawn 40 cm thick, centered on the room boundary')
await p.screenshot({ path: 'shots/heights-thick.png' })

// --- The plan file keeps the new fields; a plan without them is unchanged ---
const file = await p.evaluate(async () => {
  const pf = await import('/src/model/planFile.ts')
  const layout = window.__homescape.getState().layout.layout
  const bad = JSON.parse(JSON.stringify(layout))
  bad.levels[0].rooms[0].height = -1
  return { good: pf.isPlan(JSON.parse(JSON.stringify(layout))), bad: pf.isPlan(bad) }
})
ok(file.good && !file.bad, 'A plan with heights and thick walls is a valid plan file; a negative height is refused')
await p.keyboard.press('ControlOrMeta+z')
await settle()
ok((await room('kitchen')).thick === undefined && Math.abs((await item('tv')).z - 3.84) < 0.002, 'Undo puts the wall and the TV back')

// --- The roof sits on the highest ceiling: it rises when a room's height is raised without moving the room ---
const rp = await b.newPage({ viewport: { width: 1600, height: 900 }, locale: 'en-US' })
rp.on('pageerror', (e) => errors.push(e.message))
// Roof always shown (floor menu > Roof > Always)
await rp.addInitScript(() => localStorage.setItem('homescape-roof-v2', 'on'))
await rp.goto(BASE)
await rp.waitForFunction(() => Boolean(window.__homescape?.getState), null, { timeout: 60_000 })
await rp.evaluate((plan) => {
  const h = window.__homescape
  h.getState().layout.setLayout(plan)
  h.setTheme('day')
  h.setMode('view')
}, plan)
await rp.waitForSelector('body[data-ready="1"]', { state: 'attached', timeout: 60_000 })
await rp.waitForTimeout(2500)
// The roof is not clickable, so pick() passes through it: its meshes are read from the scene (the wide ones over the home
// that take no ray), the highest point is the ridge
const roofTop = () =>
  rp.evaluate(async () => {
    const { sceneRef } = await import('/src/scene/frame.ts')
    let y = null
    sceneRef.scene.traverse((o) => {
      if (!o.isMesh || !Object.hasOwn(o, 'raycast')) return
      for (let q = o; q; q = q.parent) if (!q.visible) return
      o.geometry.computeBoundingBox()
      const bb = o.geometry.boundingBox
      if (bb.max.x - bb.min.x < 5 || bb.min.x < -1.5 || bb.max.x > 10.5 || bb.min.z < -1.5 || bb.max.z > 9.5) return
      y = Math.max(y ?? -Infinity, +(o.getWorldPosition(o.position.clone()).y + bb.max.y).toFixed(2))
    })
    const alpha = Object.values((await window.__homescape.roof()).alpha)
    return { y, shown: alpha.length > 0 && alpha.every((a) => a > 0.99) }
  })
const roof0 = await roofTop()
await rp.evaluate(() => window.__homescape.getState().layout.updateRoom('great', { height: 3.4 }))
await rp.waitForTimeout(1500)
const roof1 = await roofTop()
ok(roof0.shown && roof1.shown && roof0.y > 2.6 && Math.abs(roof1.y - roof0.y - 0.8) < 0.02, `Raising a room's ceiling by 80 cm raises the roof by as much (ridge at ${roof0.y} m, then ${roof1.y} m)`)
await rp.screenshot({ path: 'shots/heights-roof.png' })
await rp.close()

ok(errors.length === 0, `No page errors (${errors.slice(0, 3).join(' / ')})`)
await b.close()
console.log(failures ? `\n${failures} check(s) failed` : '\nAll height checks passed')
process.exit(failures ? 1 : 0)

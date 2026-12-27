// Home plan sync regression test (user request, 9 Oct 2026: "the same home does not show on the iPad, I need to see it like
// on the PC; if the home is connected to Home Assistant, that data should drive it"; ha/planSync.ts). The fake live source
// (dev/fakeLive.ts) imitates HA's user storage inside the page; each context is a separate device. Never connects to a real HA.
// Run with the dev server open: `npm run check:sync`
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'

let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
/** New device: a separate browser context (its own local storage) */
const device = async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 820 }, locale: 'en-US' })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE)
  await p.waitForSelector('body[data-ready="1"]')
  await p.waitForTimeout(800)
  return p
}
const H = (p, fn, ...a) => p.evaluate(([f, args]) => window.__homescape[f](...args), [fn, a])
const live = (p) => H(p, 'fakeLive')
const remote = (p) => H(p, 'fakeRemote')
const put = (p, v) => p.evaluate((v) => window.__homescape.fakeRemote(v), v)
const sync = (p) => H(p, 'sync')
const rooms = (p) => p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms.map((r) => r.name))
const toast = (p) => p.evaluate(() => document.querySelector('[role="status"]')?.textContent ?? '')
const addRoom = (p, name, x) => p.evaluate(([name, x]) => window.__homescape.getState().layout.addRoom({ name, x, z: 40, w: 2, d: 2, floor: 'wood', areaId: null }), [name, x])
const remoteRooms = (r) => r?.homes?.[0]?.layout?.levels?.[0]?.rooms?.map((x) => x.name) ?? []

// --- A: no sync on the demo connection; on live, a fresh plan is not written while HA is empty ---
const A = await device()
ok((await sync(A)).status === 'off', 'Sync is off on the demo connection')
await live(A)
await A.waitForTimeout(700)
let s = await sync(A)
ok(s.status === 'waiting' && (await remote(A)) === null, `A fresh plan (not hand-edited) is not written to HA while HA is empty, it waits (${s.status})`)
await A.click('#home-switcher')
const waitingText = await A.isVisible('text=No home plan is stored in Home Assistant yet')
await A.keyboard.press('Escape')
ok(waitingText, 'The home menu says no plan is stored in HA')

// --- Hand-editing on A: written to HA ---
await addRoom(A, 'Pantry A', 20)
await A.waitForTimeout(1700)
let r = await remote(A)
s = await sync(A)
const saved = await toast(A)
ok(s.status === 'synced' && r?.homes?.length === 1 && remoteRooms(r).includes('Pantry A') && r.device === s.meta.device, `A hand-edited plan is saved to HA (${r?.homes?.length} home, ${remoteRooms(r).length} rooms)`)
ok(/saved/.test(saved), `Notice on the first save: "${saved}"`)

// --- Another device writes to HA: A picks it up right away ---
const other = JSON.parse(JSON.stringify(r))
other.device = 'other-device'
other.updatedAt = new Date(Date.now() + 1000).toISOString()
other.homes[0].layout.levels[0].rooms[0].name = 'Remote Living Room'
await put(A, other)
await A.waitForTimeout(500)
s = await sync(A)
ok((await rooms(A))[0] === 'Remote Living Room' && s.meta.base === other.updatedAt, `A change another device wrote to HA arrives right away (${(await rooms(A))[0]})`)

// --- A edits again: HA is updated ---
await A.evaluate(() => {
  const st = window.__homescape.getState().layout
  st.updateRoom(st.layout.levels[0].rooms[1].id, { name: 'A Kitchen' })
})
await A.waitForTimeout(1700)
r = await remote(A)
ok(remoteRooms(r)[1] === 'A Kitchen' && r.device === (await sync(A)).meta.device, 'The next edit on this device goes to HA too')

// --- The sample home is not synced; switching homes does not count as an edit ---
const edited0 = (await sync(A)).meta.editedAt
const usId = await H(A, 'loadDemo', 'american')
await A.waitForTimeout(2500)
await A.evaluate(() => {
  const st = window.__homescape.getState().layout
  st.switchHome(st.homes.find((h) => h.name === 'My home').id)
})
await A.waitForTimeout(1800)
r = await remote(A)
s = await sync(A)
ok(Boolean(usId) && r.homes.map((h) => h.name).join() === 'My home' && s.meta.editedAt === edited0, `The sample home is not written to HA (in HA: ${r.homes.map((h) => h.name).join(', ')}), switching homes does not count as an edit`)

// --- B: fresh device, HA has a plan: takes it ---
const B = await device()
await put(B, r)
const before = (await rooms(B)).length
await live(B)
await B.waitForTimeout(900)
const bRooms = await rooms(B)
const got = await toast(B)
ok(bRooms.length === remoteRooms(r).length && bRooms[0] === 'Remote Living Room' && (await sync(B)).status === 'synced', `A new device (like an iPad) takes the plan in HA (${before} -> ${bRooms.length} rooms)`)
ok(/loaded/.test(got) && !(await B.evaluate(() => localStorage.getItem('homescape-sync-backup'))), `Notice: "${got}"; no backup is kept of the fresh plan`)

// --- C: hand-edited plan that was never synced, HA has a different plan: asks; picks the one in HA ---
const C = await device()
await addRoom(C, 'C Room', 30)
await C.waitForTimeout(1700)
await put(C, r)
await live(C)
await C.waitForSelector('#sync-prompt', { timeout: 3000 }).catch(() => null)
const asked = await C.isVisible('#sync-prompt')
ok(asked && (await remote(C)).updatedAt === r.updatedAt, 'If the edited plan on this device differs from the one in HA, it asks; nothing is written to HA')
if (asked) await C.click('#sync-use-remote')
await C.waitForTimeout(400)
const backup = await C.evaluate(() => JSON.parse(localStorage.getItem('homescape-sync-backup') ?? '[]')[0])
ok(!(await C.isVisible('#sync-prompt')) && !(await rooms(C)).includes('C Room') && backup?.homes?.[0]?.layout?.levels?.[0]?.rooms?.some((x) => x.name === 'C Room'), '"Use the one in Home Assistant": the HA plan arrives, the plan on this device is backed up')

// --- D: same question, saves the one on this device ---
const D = await device()
await addRoom(D, 'D Room', 32)
await D.waitForTimeout(1700)
await put(D, r)
await live(D)
await D.waitForSelector('#sync-prompt', { timeout: 3000 }).catch(() => null)
if (await D.isVisible('#sync-prompt')) await D.click('#sync-use-local')
await D.waitForTimeout(600)
const rd = await remote(D)
ok(remoteRooms(rd).includes('D Room') && rd.device === (await sync(D)).meta.device, '"Save the one on this device": the plan in HA is replaced by this device\'s')

// --- E: a second edit while the first is being written, and the page goes to the background before the answer ---
const E = await device()
await H(E, 'fakeUser', { noSubscribe: true })
await live(E)
await addRoom(E, 'First Room', 20)
await E.waitForTimeout(1900)
await H(E, 'fakeUser', { delay: 500 })
await addRoom(E, 'Second Room', 24)
// Saved 1.2 s after the edit: read, then written (500 ms each)
await E.waitForTimeout(1900)
await addRoom(E, 'Third Room', 28)
await E.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
})
await E.waitForTimeout(4000)
ok((await rooms(E)).includes('Third Room') && remoteRooms(await remote(E)).includes('Third Room'), 'An edit made while the one before is being written is kept and written, also when the page is hidden')

// --- F: the same with a Home Assistant that reports changes: the report of the first write arrives before the second edit is recorded ---
const F = await device()
await live(F)
await addRoom(F, 'First Room', 20)
await F.waitForTimeout(1900)
await H(F, 'fakeUser', { delay: 500 })
await addRoom(F, 'Second Room', 24)
await F.waitForTimeout(1900)
await addRoom(F, 'Third Room', 28)
await F.waitForTimeout(4000)
ok((await rooms(F)).includes('Third Room') && remoteRooms(await remote(F)).includes('Third Room'), 'An edit made while the one before is being written is not replaced by the report of that write')

// A change from another device arrives right after an edit here: the latest edit stays (the rule for two changed sides)
await H(F, 'fakeUser', { delay: 0 })
const seen = await remote(F)
await addRoom(F, 'Fourth Room', 32)
await put(F, { ...seen, updatedAt: new Date().toISOString(), device: 'device-other', homes: [{ ...seen.homes[0], name: 'Renamed' }] })
await F.waitForTimeout(2500)
ok((await rooms(F)).includes('Fourth Room') && remoteRooms(await remote(F)).includes('Fourth Room'), 'An edit not recorded yet counts when a change from another device arrives')

// --- G to J: other changes while a write is under way, on devices with a slow Home Assistant that reports changes ---
// The devices above are done: Chrome runs out of memory with all of them open
for (const c of b.contexts()) await c.close()
const act = (p, fn, ...a) => p.evaluate(([fn, a]) => window.__homescape.getState().layout[fn](...a), [fn, a])
const slow = async (first) => {
  const p = await device()
  await live(p)
  if (first) {
    await addRoom(p, 'First Room', 20)
    await p.waitForTimeout(1900)
  }
  await H(p, 'fakeUser', { delay: 1500 })
  await addRoom(p, 'Second Room', 24)
  // Read 1.2 s after the edit (on a device that synced before also the backups), then written: 1500 ms each
  await p.waitForTimeout(first ? 4900 : 3400)
  // Only the write under way stays slow
  await H(p, 'fakeUser', { delay: 0 })
  return p
}
const [undone, begun, dragged, busy] = await Promise.all([
  (async () => {
    const p = await slow(true)
    await act(p, 'undo')
    await p.waitForTimeout(4500)
    return !(await rooms(p)).includes('Second Room') && !remoteRooms(await remote(p)).includes('Second Room')
  })(),
  (async () => {
    const p = await slow(false)
    await addRoom(p, 'Third Room', 28)
    await p.waitForTimeout(4500)
    return !(await p.isVisible('#sync-prompt')) && (await rooms(p)).includes('Third Room') && remoteRooms(await remote(p)).includes('Third Room')
  })(),
  (async () => {
    const p = await slow(true)
    const x = (q) => q.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms[0].x)
    const was = await x(p)
    const id = await p.evaluate(() => window.__homescape.getState().layout.layout.levels[0].rooms[0].id)
    await act(p, 'checkpoint')
    await act(p, 'updateRoom', id, { x: was + 40 }, false)
    await p.waitForTimeout(900)
    await act(p, 'revertCheckpoint')
    await p.waitForTimeout(4500)
    return (await x(p)) === was && (await remote(p)).homes[0].layout.levels[0].rooms[0].x === was
  })(),
  (async () => {
    const p = await slow(true)
    await H(p, 'fakeUser', { delay: 50 })
    return p.evaluate(async () => {
      const h = window.__homescape
      const seen = new Set()
      const l = h.getState().layout
      const id = l.layout.levels[0].rooms[0].id
      for (let i = 0; i < 80; i++) {
        l.updateRoom(id, { name: `Room ${i}` }, false)
        seen.add((await h.fakeRemote()).updatedAt)
        await new Promise((done) => setTimeout(done, 40))
      }
      await new Promise((done) => setTimeout(done, 2500))
      return seen.size <= 3 && (await h.fakeRemote()).homes[0].layout.levels[0].rooms[0].name === 'Room 79'
    })
  })(),
])
for (const c of b.contexts()) await c.close()
const [overlap, lost, latest, account, untouched] = await Promise.all([
  (async () => {
    const p = await device()
    await live(p)
    await addRoom(p, 'First Room', 20)
    await p.waitForTimeout(1900)
    // Timed inside the page: the backups are being saved (5.2 to 7.2 s after the edit) when the next edit is compared, without any wait
    await p.evaluate(async () => {
      const h = window.__homescape
      const wait = (ms) => new Promise((done) => setTimeout(done, ms))
      const add = (name, x) => h.getState().layout.addRoom({ name, x, z: 40, w: 2, d: 2, floor: 'wood', areaId: null })
      await h.fakeUser({ delay: 2000 })
      add('Second Room', 24)
      await wait(4900)
      add('Third Room', 28)
      await wait(700)
      await h.fakeUser({ delay: 0 })
      await wait(5500)
    })
    return [await rooms(p), remoteRooms(await remote(p))].every((r) => r.includes('Second Room') && r.includes('Third Room'))
  })(),
  (async () => {
    const p = await device()
    await H(p, 'fakeUser', { noSubscribe: true })
    await live(p)
    await addRoom(p, 'First Room', 20)
    await p.waitForTimeout(1900)
    await H(p, 'fakeUser', { delay: 1500, loseAnswers: true })
    await addRoom(p, 'Second Room', 24)
    await p.waitForTimeout(6200)
    await act(p, 'undo')
    await p.waitForTimeout(2500)
    const arrived = remoteRooms(await remote(p)).includes('Second Room')
    await H(p, 'fakeUser', { delay: 0, loseAnswers: false })
    await live(p)
    await p.waitForTimeout(3000)
    return arrived && !(await rooms(p)).includes('Second Room') && !remoteRooms(await remote(p)).includes('Second Room')
  })(),
  (async () => {
    const p = await device()
    await live(p)
    await addRoom(p, 'First Room', 20)
    await p.waitForTimeout(1900)
    // Another device's newer edit arrives while the backups are being saved, before this device's plan is sent
    await p.evaluate(async () => {
      const h = window.__homescape
      const wait = (ms) => new Promise((done) => setTimeout(done, ms))
      await h.fakeUser({ delay: 2000 })
      h.getState().layout.addRoom({ name: 'Second Room', x: 24, z: 40, w: 2, d: 2, floor: 'wood', areaId: null })
      await wait(6000)
      const other = structuredClone(await h.fakeRemote())
      other.homes[0].layout.levels[0].rooms[0].name = 'Other Device Room'
      await h.fakeUser({ delay: 0 })
      await h.fakeRemote({ ...other, device: 'other', updatedAt: new Date().toISOString() })
      await wait(4000)
    })
    const kept = await p.evaluate(() => localStorage.getItem('homescape-sync-backup') ?? '')
    return [await rooms(p), remoteRooms(await remote(p))].every((r) => r.includes('Other Device Room')) && kept.includes('Second Room')
  })(),
  (async () => {
    const p = await device()
    await H(p, 'fakeUser', { noSubscribe: true })
    await live(p)
    await H(p, 'fakeUser', { loseAnswers: true })
    await addRoom(p, 'First Room', 20)
    await p.waitForTimeout(1900)
    const first = await remote(p)
    await H(p, 'fakeUser', { user: 'user-b', loseAnswers: false })
    await put(p, null)
    await live(p)
    await p.waitForTimeout(300)
    await addRoom(p, 'Room of B', 24)
    await H(p, 'fakeUser', { failing: true })
    await p.waitForTimeout(1900)
    await H(p, 'fakeUser', { user: 'user-a', failing: false })
    await put(p, first)
    await live(p)
    await p.waitForTimeout(500)
    return remoteRooms(first).includes('First Room') && (await p.isVisible('#sync-prompt')) && !remoteRooms(await remote(p)).includes('Room of B')
  })(),
  (async () => {
    const p = await device()
    await live(p)
    await addRoom(p, 'First Room', 20)
    await p.waitForTimeout(1900)
    // The same moment, but the other device runs a newer Homescape
    return p.evaluate(async () => {
      const h = window.__homescape
      const wait = (ms) => new Promise((done) => setTimeout(done, ms))
      await h.fakeUser({ delay: 2000 })
      h.getState().layout.addRoom({ name: 'Second Room', x: 24, z: 40, w: 2, d: 2, floor: 'wood', areaId: null })
      await wait(6000)
      const other = structuredClone(await h.fakeRemote())
      await h.fakeUser({ delay: 0 })
      await h.fakeRemote({ ...other, device: 'other', schema: 999, updatedAt: new Date().toISOString() })
      await wait(3000)
      return (await h.fakeRemote()).schema === 999
    })
  })(),
])
ok(undone, 'Undo while the edit is being written: the room stays away, here and in HA')
ok(begun, 'A second edit during the very first write: no question about our own write, both edits are written')
ok(dragged, 'A drag that is taken back while a write is under way leaves no trace of the place in between')
ok(overlap, 'A write never overtakes the one before it: the second edit stays, here and in HA')
ok(lost, 'Undo during a write whose answer is lost: the room stays away after the connection is back')
ok(latest, 'A newer edit of another device that arrives before the plan is sent stays, and the plan here is backed up')
ok(account, 'The first user is back after another one edited here: it asks, also when an answer was lost')
ok(untouched, 'A plan from a newer version that arrives before the plan is sent is not overwritten')
ok(busy, 'Changes in a row are written after they stop, not once for every report of a write')

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `${failures} checks failed` : 'All checks passed')
process.exit(failures ? 1 : 0)

// Shared home plan regression test (ha/sharedPlan.ts): an administrator shares their homes, users without a plan of their own
// see them view only, and a shared plan never becomes, replaces or gets saved as someone's own. The fake live source
// (dev/fakeLive.ts) imitates Home Assistant's storage inside the page; each context is a separate device, and what one
// device wrote is carried to the next by hand. Never connects to a real Home Assistant.
// Run with the dev server open: `npm run check:shared`
import { chromium } from 'playwright'

const BASE = process.env.HOMESCAPE_URL ?? 'http://localhost:5190/'
let failures = 0
const ok = (c, m) => {
  if (!c) failures += 1
  console.log(`${c ? 'PASS ' : 'FAIL '} ${m}`)
}
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const errors = []
const ready = async (p) => {
  await p.waitForSelector('body[data-ready="1"]')
  await p.waitForTimeout(800)
}
const open = []
/** Closes the devices of a finished group: Chrome runs out of memory with all of them open */
const closeAll = async () => {
  for (const c of open.splice(0)) await c.close()
}
const device = async (query = '') => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 820 }, locale: 'en-US' })
  open.push(ctx)
  const p = await ctx.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(BASE + query)
  await ready(p)
  return p
}
const H = (p, fn, ...a) => p.evaluate(([f, args]) => window.__homescape[f](...args), [fn, a])
const live = async (p, user, shared, more = {}) => {
  await H(p, 'fakeUser', { user, ...more })
  if (shared !== undefined) await H(p, 'fakeShared', shared)
  await H(p, 'fakeLive')
  await p.waitForTimeout(900)
}
const own = (p) => H(p, 'fakeRemote')
const shared = (p) => H(p, 'fakeShared')
const store = (p) =>
  p.evaluate(() => {
    const s = window.__homescape.getState().layout
    return { rooms: s.layout?.levels[0].rooms.map((r) => r.name) ?? [], viewing: s.own !== null, mode: s.mode, selection: s.selection, homes: s.homes.map((h) => h.name), active: s.homes.find((h) => h.id === s.homeId)?.name }
  })
const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('homescape-layout-v1')).state)
const cached = (p) => p.evaluate(() => localStorage.getItem('homescape-shared') !== null)
const addRoom = (p, name, x) => p.evaluate(([name, x]) => window.__homescape.getState().layout.addRoom({ name, x, z: 40, w: 2, d: 2, floor: 'wood', areaId: 'shared_area' }), [name, x])
const roomsOf = (r) => r?.homes?.[0]?.layout?.levels?.[0]?.rooms?.map((x) => x.name) ?? []
const SAVE = 1900

// --- The administrator shares: off by default, and the copy follows their plan ---
const A = await device()
await live(A, 'user-a', undefined, { admin: true })
await addRoom(A, 'Shared Pantry', 20)
await A.waitForTimeout(SAVE)
ok((await shared(A)) === null, 'Nothing is shared until an administrator turns it on')
await A.click('#home-switcher')
ok(!(await A.isChecked('#plan-share')), 'The home menu of an administrator offers sharing, off')
await A.click('#plan-share')
await A.waitForTimeout(300)
let s = await shared(A)
ok(s?.owner === 'user-a' && s.updatedAt === (await own(A)).updatedAt && roomsOf(s).includes('Shared Pantry') && (await A.isChecked('#plan-share')), `Turned on: the plan stored for this user is shared (${roomsOf(s).length} rooms)`)
await A.keyboard.press('Escape')
await addRoom(A, 'Later Room', 24)
await A.waitForTimeout(SAVE)
s = await shared(A)
ok(roomsOf(s).includes('Later Room') && s.owner === 'user-a', 'A later change of the plan reaches the shared copy')
ok(!(await store(A)).viewing, 'The one who shares keeps editing their own plan')

const first = await Promise.all([
  // --- A user without a plan of their own: sees it, view only ---
  (async () => {
    const out = []
    const say = (c, m) => out.push([c, m])
    const p = await device()
    const before = await store(p)
    await live(p, 'tablet', s)
    let v = await store(p)
    say(v.viewing && v.rooms.includes('Shared Pantry') && v.rooms.length === roomsOf(s).length, `A user without a plan sees the shared homes (${before.rooms.length} -> ${v.rooms.length} rooms)`)
    say(!(await p.isVisible('[role="tab"][aria-label="Edit"]')) && (await p.isVisible('text=View only')), 'There is no Edit tab, and the panel says "View only"')
    say(!(await p.isVisible('#plan-bearing')) && !(await p.isVisible('text=Edit to shape the home')), 'The panel offers no plan setting and does not point to Edit')
    await p.click('#home-switcher')
    const menu = await Promise.all(['#home-add', '#plan-history-open', '#home-demo-american', '#plan-share', '[title="Rename"]'].map((q) => p.isVisible(q)))
    const told = await p.isVisible('text=An administrator shares these homes with you')
    await p.keyboard.press('Escape')
    await p.click('#floor-switcher')
    const floors = await p.isVisible('#floor-add-up')
    await p.keyboard.press('Escape')
    say(!menu.some(Boolean) && !floors && told, 'The home and floor menus say so and offer no changes')
    await p.click('[role="tab"][aria-label="Dashboard"]')
    await p.waitForSelector('#dashboard')
    say(!(await p.isVisible('#dash-customize')), 'The Dashboard cannot be customized')
    await p.click('[role="tab"][aria-label="View"]')
    await p.evaluate(() => {
      const st = window.__homescape.getState().layout
      const id = st.layout.levels[0].rooms[0].id
      st.setMode('edit')
      st.updateRoom(id, { name: 'Changed' })
      st.deleteRoom(id)
      st.addLevel()
      st.addHome('Mine')
      st.renameHome(st.homes[0].id, 'Mine')
      st.updateDashboard(() => ({ hidden: ['scenes'] }))
      st.undo()
      st.clearAll()
      st.setTheme('night')
    })
    await p.waitForTimeout(SAVE)
    v = await store(p)
    say(v.mode === 'view' && v.rooms.join() === roomsOf(s).join() && !v.homes.includes('Mine'), 'Changes do nothing and Edit mode does not open')
    const disk = await saved(p)
    say((await own(p)) === null && disk.layout.levels[0].rooms.map((r) => r.name).join() === before.rooms.join() && disk.theme === 'night', "Nothing is saved as this user's plan; the browser still keeps this device's own plan (and the theme)")
    // The shared plan changes while it is on the screen
    const next = JSON.parse(JSON.stringify(s))
    next.updatedAt = new Date(Date.now() + 1000).toISOString()
    next.homes[0].layout.levels[0].rooms[0].name = 'Renamed Room'
    await H(p, 'fakeShared', next)
    await p.waitForTimeout(300)
    say((await store(p)).rooms[0] === 'Renamed Room', 'A change the administrator makes shows right away')
    // Reload while Home Assistant cannot be reached (nothing listens on that port): the shared homes are there already
    await p.evaluate(() => {
      const hassUrl = 'http://127.0.0.1:9'
      localStorage.setItem('homescape-connection', JSON.stringify({ mode: 'live', hassUrl, token: null }))
      localStorage.setItem('homescape-auth', JSON.stringify({ hassUrl, clientId: null, access_token: 'test', refresh_token: 'test', expires: Date.now() + 3_600_000, expires_in: 3600 }))
    })
    await p.reload()
    await ready(p)
    v = await store(p)
    say(v.viewing && v.rooms[0] === 'Renamed Room', 'After a reload the shared homes show before the connection is up')
    await H(p, 'fakeUser', { user: 'tablet', failing: true })
    await H(p, 'fakeLive')
    await p.waitForTimeout(700)
    say((await store(p)).viewing, 'A failed read is not "nothing shared": the homes stay')
    await live(p, 'tablet', next, { failing: false })
    await p.waitForTimeout(SAVE)
    say((await store(p)).viewing && (await own(p)) === null, 'After the reload the shared plan is still not written as this user\'s')
    await H(p, 'fakeShared', null)
    await p.waitForTimeout(SAVE)
    v = await store(p)
    say(!v.viewing && v.rooms.join() === before.rooms.join() && !(await cached(p)) && (await own(p)) === null, "Sharing turned off: this device's plan is back, nothing is written")
    await p.click('[role="tab"][aria-label="Edit"]')
    say((await store(p)).mode === 'edit', 'and it can be edited again')
    return out
  })(),
  // --- A user with a plan of their own keeps it ---
  (async () => {
    const out = []
    const p = await device()
    await H(p, 'fakeShared', s)
    await addRoom(p, 'My Room', 20)
    await p.waitForTimeout(SAVE)
    await live(p, 'user-b', undefined)
    await p.waitForTimeout(600)
    let v = await store(p)
    out.push([!v.viewing && v.rooms.includes('My Room') && roomsOf(await own(p)).includes('My Room') && !(await cached(p)), 'A user with a plan of their own keeps seeing and saving that one'])
    out.push([!(await p.evaluate(() => { document.querySelector('#home-switcher').click(); return new Promise((r) => setTimeout(() => r(Boolean(document.querySelector('#plan-share'))), 200)) })), 'A user who is not an administrator gets no sharing setting'])
    // A viewer who gets a plan of their own (written on another device) sees that one
    const q = await device()
    await live(q, 'user-b', s)
    const was = (await store(q)).viewing
    await H(q, 'fakeRemote', { ...(await own(p)), updatedAt: new Date(Date.now() + 1000).toISOString() })
    await q.waitForTimeout(400)
    v = await store(q)
    out.push([was && !v.viewing && v.rooms.includes('My Room') && !v.rooms.includes('Shared Pantry'), 'A plan of their own saved on another device replaces the shared one'])
    return out
  })(),
  // --- Another administrator: does not overwrite the shared plan by editing ---
  (async () => {
    const out = []
    const p = await device()
    await H(p, 'fakeShared', s)
    await addRoom(p, 'C Room', 20)
    await p.waitForTimeout(SAVE)
    await live(p, 'user-c', undefined, { admin: true })
    await addRoom(p, 'C Second', 24)
    await p.waitForTimeout(SAVE)
    out.push([(await shared(p)).owner === 'user-a' && !roomsOf(await shared(p)).includes('C Room'), "Another administrator's edits do not touch the shared plan"])
    await p.click('#home-switcher')
    out.push([(await p.isChecked('#plan-share')) && (await p.isVisible('text=another administrator shares')), 'Their home menu says that another administrator shares'])
    await p.click('#plan-share')
    await p.waitForTimeout(300)
    out.push([(await shared(p)) === null, 'and lets them turn it off'])
    return out
  })(),
  // --- Room link: opened on the shared house ---
  (async () => {
    const p = await device('?room=shared_area')
    await live(p, 'tablet', s)
    await p.waitForTimeout(600)
    const v = await store(p)
    const id = s.homes[0].layout.levels[0].rooms.find((r) => r.areaId === 'shared_area').id
    const q = await device()
    await live(q, 'tablet', undefined, { noSystemData: true })
    return [
      [v.viewing && v.selection?.id === id, 'A room link opens its room in the shared house'],
      [!(await store(q)).viewing && (await H(q, 'sync')).status === 'waiting', 'A Home Assistant without this storage works as before'],
    ]
  })(),
  // --- Data this version cannot read is not shown ---
  (async () => {
    const p = await device()
    const rooms = (await store(p)).rooms.join()
    const out = []
    for (const [bad, what] of [[{ ...s, schema: 99 }, 'saved by a newer version'], [{ v: 1, homes: 'x' }, 'that cannot be read']]) {
      await live(p, 'tablet', bad)
      const v = await store(p)
      out.push([!v.viewing && v.rooms.join() === rooms && JSON.stringify(await shared(p)) === JSON.stringify(bad), `A shared plan ${what} is not shown and not touched`])
    }
    return out
  })(),
])
await closeAll()
const second = await Promise.all([
  // --- The browser an administrator set up is then used by a user without a plan ---
  (async () => {
    const p = await device()
    await live(p, 'user-a', undefined, { admin: true })
    await addRoom(p, 'Left Here', 20)
    await p.waitForTimeout(SAVE)
    await H(p, 'demo')
    await H(p, 'fakeRemote', null)
    await live(p, 'tablet', s, { admin: false })
    await p.waitForTimeout(SAVE)
    const v = await store(p)
    const out = [[v.viewing && v.rooms.includes('Shared Pantry') && (await own(p)) === null, "Another user in the same browser: the plan left there is not saved as theirs, and they see the shared homes"]]
    await H(p, 'fakeShared', null)
    await p.waitForTimeout(300)
    await addRoom(p, 'Now Mine', 28)
    await p.waitForTimeout(SAVE)
    out.push([roomsOf(await own(p)).includes('Now Mine'), 'Once they edit it, it is saved as theirs'])
    return out
  })(),
  // --- Turned off while a copy of the last change is on its way ---
  (async () => {
    const p = await device()
    await live(p, 'user-a', undefined, { admin: true })
    await addRoom(p, 'Pantry', 20)
    await p.waitForTimeout(SAVE)
    await p.click('#home-switcher')
    await p.click('#plan-share')
    await p.waitForTimeout(300)
    const on = (await shared(p)) !== null
    await H(p, 'fakeUser', { delay: 400 })
    // As if another device of this user saved a change: the copy starts to follow
    await H(p, 'fakeRemote', { ...(await own(p)), updatedAt: new Date(Date.now() + 1000).toISOString() })
    await p.waitForTimeout(100)
    await p.click('#plan-share')
    await p.waitForTimeout(1800)
    return [[on && (await shared(p)) === null && !(await p.isChecked('#plan-share')), 'Turning sharing off stays off while a copy is on its way']]
  })(),
  // --- Work in progress is not covered by a shared plan ---
  (async () => {
    const p = await device()
    await live(p, 'tablet', null)
    await H(p, 'setMode', 'edit')
    await H(p, 'fakeShared', s)
    await p.waitForTimeout(1200)
    let v = await store(p)
    const out = [[!v.viewing && v.mode === 'edit', 'A shared plan does not appear over Edit mode']]
    await H(p, 'setMode', 'view')
    await p.waitForTimeout(1200)
    out.push([(await store(p)).viewing, 'It appears once Edit mode is left without a change'])
    const q = await device()
    await live(q, 'user-d', null)
    await addRoom(q, 'First Room', 20)
    await H(q, 'fakeShared', s)
    await q.waitForTimeout(SAVE + 900)
    v = await store(q)
    out.push([!v.viewing && v.rooms.includes('First Room') && roomsOf(await own(q)).includes('First Room'), 'A first edit is kept and saved when sharing starts right after it'])
    return out
  })(),
  // --- A device without any plan yet: switching shared homes is no edit, the generated plan is not saved ---
  (async () => {
    const p = await device()
    const two = JSON.parse(JSON.stringify(s))
    two.homes.push({ ...JSON.parse(JSON.stringify(two.homes[0])), id: 'home-two', name: 'Cabin' })
    await p.evaluate((two) => {
      const hassUrl = 'http://127.0.0.1:9'
      localStorage.setItem('homescape-connection', JSON.stringify({ mode: 'live', hassUrl, token: null }))
      localStorage.setItem('homescape-auth', JSON.stringify({ hassUrl, clientId: null, access_token: 'test', refresh_token: 'test', expires: Date.now() + 3_600_000, expires_in: 3600 }))
      localStorage.setItem('homescape-shared', JSON.stringify(two))
      const disk = JSON.parse(localStorage.getItem('homescape-layout-v1'))
      disk.state.layout = null
      localStorage.setItem('homescape-layout-v1', JSON.stringify(disk))
    }, two)
    await p.reload()
    await ready(p)
    await live(p, 'tablet', two)
    const was = (await store(p)).viewing && (await saved(p)).layout === null
    await p.evaluate(() => window.__homescape.getState().layout.switchHome('home-two'))
    await p.waitForTimeout(300)
    await H(p, 'fakeShared', null)
    await p.waitForTimeout(SAVE + 400)
    const v = await store(p)
    return [[was && !v.viewing && v.rooms.length > 0 && (await own(p)) === null, 'After sharing ends, a plan generated for this device is not saved as an edit']]
  })(),
  // --- Only the sample home on the device ---
  (async () => {
    const p = await device()
    await H(p, 'loadDemo', 'american')
    await p.evaluate(() => {
      const st = window.__homescape.getState().layout
      st.deleteHome(st.homes.find((h) => h.name !== 'Sample home').id)
    })
    await live(p, 'tablet', s)
    const out = [[(await store(p)).viewing && (await own(p)) === null, 'A device with only the sample home shows the shared homes']]
    await H(p, 'fakeRemote', { ...s, updatedAt: new Date(Date.now() + 1000).toISOString(), homes: [{ ...s.homes[0], id: 'home-mine', name: 'Mine' }] })
    await p.waitForTimeout(500)
    const v = await store(p)
    out.push([!v.viewing && v.active === 'Mine' && v.homes.includes('Sample home'), 'and their own plan when they get one'])
    return out
  })(),
])
/** Signs another user in, in the same browser */
const switchUser = async (p, user, remote, sharedNow, more = {}) => {
  await H(p, 'demo')
  await H(p, 'fakeUser', { failing: false, admin: false })
  await H(p, 'fakeRemote', remote)
  await live(p, user, sharedNow, more)
}
const mine = (rooms) => ({ ...s, updatedAt: new Date(Date.now() + 1000).toISOString(), homes: [{ ...s.homes[0], id: 'home-mine', name: 'Mine', layout: { ...s.homes[0].layout, levels: s.homes[0].layout.levels.map((l) => ({ ...l, rooms: l.rooms.map((r, k) => (k ? r : { ...r, name: rooms })) })) } }] })
await closeAll()
const third = await Promise.all([
  // --- Someone's plan that never reached Home Assistant is still theirs after another user was here ---
  (async () => {
    const p = await device()
    await live(p, 'ann', null)
    await H(p, 'fakeUser', { failing: true })
    await addRoom(p, 'Ann Work', 20)
    await p.waitForTimeout(SAVE)
    await switchUser(p, 'bob', null, s)
    await p.waitForTimeout(SAVE)
    const out = [[(await store(p)).viewing && (await own(p)) === null, "An unsaved plan of one user is not saved as another's"]]
    await switchUser(p, 'ann', null, s)
    await p.waitForTimeout(SAVE)
    const v = await store(p)
    out.push([!v.viewing && v.rooms.includes('Ann Work') && roomsOf(await own(p)).includes('Ann Work'), 'It is saved as theirs when they sign in again, and no shared plan covers it'])
    return out
  })(),
  // --- A plan drawn without a connection belongs to whoever connects next ---
  (async () => {
    const p = await device()
    await live(p, 'ann', null)
    await H(p, 'demo')
    await addRoom(p, 'Drawn Offline', 20)
    await p.waitForTimeout(SAVE)
    await H(p, 'fakeRemote', null)
    await live(p, 'bob', s)
    await p.waitForTimeout(SAVE)
    const v = await store(p)
    return [[!v.viewing && roomsOf(await own(p)).includes('Drawn Offline'), 'A plan drawn before connecting is saved for the user who connects']]
  })(),
  // --- The shared homes over a plan someone else left: this user's own plan arrives ---
  (async () => {
    const p = await device()
    await live(p, 'ann', null)
    await addRoom(p, 'Left Here', 20)
    await p.waitForTimeout(SAVE)
    await switchUser(p, 'tablet', null, s)
    const was = (await store(p)).viewing
    await H(p, 'fakeRemote', mine('Tablet Own'))
    await p.waitForTimeout(700)
    const v = await store(p)
    return [[was && !v.viewing && v.rooms.includes('Tablet Own') && !(await p.isVisible('#sync-use-local')), "A user's own plan takes over from the shared one without a question about a plan someone else left"]]
  })(),
])
await closeAll()
const fourth = await Promise.all([
  // --- A conflict is answered while homes are shared, and the write fails ---
  (async () => {
    const p = await device()
    await live(p, 'ann', null)
    await addRoom(p, 'Left Here', 20)
    await p.waitForTimeout(SAVE)
    await switchUser(p, 'bob', mine('Bob Own'), s)
    const asked = await p.isVisible('#sync-use-local')
    await H(p, 'fakeUser', { failing: true })
    await p.click('#sync-use-local')
    await p.waitForTimeout(700)
    const v = await store(p)
    return [[asked && !v.viewing && v.rooms.includes('Left Here'), 'The shared homes do not cover the plan chosen in a conflict, also when it cannot be saved']]
  })(),
  // --- The page closes right after the first edit of a plan someone else left ---
  (async () => {
    const p = await device()
    await live(p, 'ann', null)
    await addRoom(p, 'Left Here', 20)
    await p.waitForTimeout(SAVE)
    await switchUser(p, 'bob', null, null)
    await addRoom(p, 'Bob Work', 28)
    await p.waitForTimeout(300)
    await p.reload()
    await ready(p)
    await H(p, 'fakeRemote', null)
    await live(p, 'bob', s)
    await p.waitForTimeout(SAVE)
    const v = await store(p)
    return [[!v.viewing && roomsOf(await own(p)).includes('Bob Work'), 'An edit made just before the page closes is saved on the next start']]
  })(),
  // --- The user's own plan comes from a newer version ---
  (async () => {
    const p = await device()
    await live(p, 'tablet', s)
    const was = (await store(p)).viewing
    const newer = { ...mine('From Newer'), schema: 99 }
    await H(p, 'fakeRemote', newer)
    await p.waitForTimeout(500)
    return [[was && !(await store(p)).viewing && (await own(p)).schema === 99, "The shared homes give way to a user's own plan this version cannot read, and it stays untouched"]]
  })(),
])
for (const [c, m] of [...first, ...second, ...third, ...fourth].flat()) ok(c, m)

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `${failures} checks failed` : 'All checks passed')
process.exit(failures ? 1 : 0)

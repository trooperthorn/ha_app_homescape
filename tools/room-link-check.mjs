// Room deep link (src/model/roomLink.ts, App.tsx > useRoomLink): reading the `room` value from the query string and the
// hash, its length limit, the order area id > room id > name, and the app opened with a link: the room's floor and home,
// the selection, the camera, the right panel, the address of the page around the app, a link that matches nothing, and a plan
// from Home Assistant that arrives after the first one on the screen (one saved later must not move the view).
// `npm run dev` must be running first. Run: npm run check:room-link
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

const schema = await p.evaluate(() => JSON.parse(localStorage.getItem('homescape-layout-v1')).version)
const room = (id, name, x, extra = {}) => ({ id, name, floor: 'wood', x, z: 0, w: 4, d: 4, ...extra })
const plan = {
  version: 1,
  levels: [
    // "bedroom" is this room's id and the area of a room upstairs: the area wins
    { id: 'ground', name: 'Ground floor', elevation: 0, rooms: [room('living', 'Living Room', 0, { areaId: 'living_room' }), room('bedroom', 'Study', 4), room('r3', 'Küche Süd', 8)], items: [] },
    // "living" is this room's name and the id of a room downstairs: the id wins
    { id: 'upper', name: 'First floor', elevation: 1, rooms: [room('bed', 'Bedroom', 0, { areaId: 'bedroom' }), room('r5', 'Living', 4)], items: [] },
  ],
}
const cabin = { version: 1, levels: [{ id: 'cabin-ground', name: 'Ground floor', elevation: 0, rooms: [room('sauna', 'Sauna', 0, { areaId: 'cabin_sauna' })], items: [] }] }

// --- Pure functions ---
const pure = await p.evaluate(async (plan) => {
  const m = await import('/src/model/roomLink.ts')
  const at = (search, hash = '') => m.roomParam({ search, hash })
  const find = (v) => m.findLinkedRoom(plan, v)?.roomId ?? null
  return {
    query: at('?room=kitchen'),
    among: at('?a=1&room=living_room&auth_callback=1'),
    hash: at('', '#room=kitchen'),
    queryFirst: at('?room=kitchen', '#room=office'),
    emptyQuery: at('?room=', '#room=office'),
    decoded: at('?room=k%C3%BCche%20s'),
    labs: [at('', '#pets'), at('', '#sounds'), at('', '#characters?is=sit'), at('', '#rooms=kitchen'), at('', '#x&room=kitchen')],
    missing: [at(''), at('?rooms=kitchen'), at('?room=%20')],
    atLimit: at(`?room=${'a'.repeat(m.ROOM_LINK_MAX)}`)?.length ?? null,
    overLimit: at(`?room=${'a'.repeat(m.ROOM_LINK_MAX + 1)}`),
    overLimitHash: at('', `#room=${'a'.repeat(m.ROOM_LINK_MAX + 1)}`),
    slugs: [m.areaSlug('Living Room'), m.areaSlug('  Küche / Süd! '), m.areaSlug("Kid's Room #2"), m.areaSlug('---')],
    area: find('living_room'),
    areaOverId: find('bedroom'),
    idOverName: find('living'),
    id: find('r5'),
    name: find('kuche_sud'),
    none: [find('garage'), find('Living Room'), find('<img src=x onerror=alert(1)>'), find('__proto__')],
    level: m.findLinkedRoom(plan, 'bedroom')?.levelId,
    empty: m.findLinkedRoom({ version: 1, levels: [] }, 'kitchen'),
  }
}, plan)
ok(pure.query === 'kitchen' && pure.among === 'living_room', `The value is read from the query string (${pure.query}, ${pure.among})`)
ok(pure.hash === 'kitchen', `The value is read from a #room= hash (${pure.hash})`)
ok(pure.queryFirst === 'kitchen' && pure.emptyQuery === 'office', `The query string comes before the hash; an empty one does not hide the hash (${pure.queryFirst}, ${pure.emptyQuery})`)
ok(pure.decoded === 'küche s', `The value is decoded (${pure.decoded})`)
ok(pure.labs.every((v) => v === null), `The developer lab hashes and other hashes are not room links (${JSON.stringify(pure.labs)})`)
ok(pure.missing.every((v) => v === null), `No value, another parameter and a blank value give nothing (${JSON.stringify(pure.missing)})`)
ok(pure.atLimit === 100 && pure.overLimit === null && pure.overLimitHash === null, `A value of 100 characters is read, a longer one is dropped (${pure.atLimit}, ${pure.overLimit}, ${pure.overLimitHash})`)
ok(pure.slugs.join() === 'living_room,kuche_sud,kid_s_room_2,', `Names become area ids the way Home Assistant makes them (${pure.slugs.join()})`)
ok(pure.area === 'living' && pure.id === 'r5' && pure.name === 'r3', `A room is found by its area, its id and its name (${pure.area}, ${pure.id}, ${pure.name})`)
ok(pure.areaOverId === 'bed' && pure.level === 'upper', `The area comes before a room id, on any floor (${pure.areaOverId} on ${pure.level})`)
ok(pure.idOverName === 'living', `A room id comes before a name (${pure.idOverName})`)
ok(pure.none.every((v) => v === null) && pure.empty === null, `Values that match no room give nothing (${JSON.stringify(pure.none)})`)

// --- The app opened with a link ---
// Two homes in this browser's storage (the first one active), the right panel closed
const homeId = await p.evaluate(
  ({ plan, cabin }) => {
    const L = () => window.__homescape.getState().layout
    L().setLayout(plan)
    const first = L().homeId ?? L().homes[0]?.id ?? 'home-main'
    L().addHome('Cabin')
    L().setLayout(cabin)
    L().switchHome(first)
    localStorage.setItem('homescape-panel', JSON.stringify({ open: false, width: 380, sheet: 0.5 }))
    return first
  },
  { plan, cabin },
)
await p.waitForTimeout(500)

const state = (target = p) =>
  target.evaluate(() => {
    const s = window.__homescape.getState().layout
    const panel = document.querySelector('#side-panel')
    return {
      home: s.homeId,
      level: s.levelId,
      selection: s.selection,
      mode: s.mode,
      panel: panel?.getAttribute('data-open'),
      card: panel?.textContent ?? '',
      dashboard: Boolean(document.querySelector('#dashboard')),
      distance: window.__homescape.camera()?.distance ?? null,
      target: window.__homescape.camera()?.target ?? null,
    }
  })
const open = async (suffix) => {
  // A hash-only change would not load the page again
  await p.goto('about:blank')
  await p.goto(BASE + suffix)
  await p.waitForSelector('body[data-ready="1"]', { state: 'attached', timeout: 60_000 })
  await p.waitForTimeout(2500)
  // The panel stays open once a link opened it: close it again for the next case
  const s = await state()
  await p.evaluate(() => localStorage.setItem('homescape-panel', JSON.stringify({ open: false, width: 380, sheet: 0.5 })))
  return s
}

const none = await open('?room=garage')
ok(none.selection === null && none.level === 'ground' && none.home === homeId && none.panel === '0', `A link that matches no room changes nothing (${JSON.stringify({ ...none, card: undefined })})`)

const plain = await open('')
ok(plain.selection === null && plain.panel === '0', 'Without a link nothing is selected and the panel stays closed')

const area = await open('?room=living_room')
ok(area.selection?.type === 'room' && area.selection.id === 'living' && area.level === 'ground', `?room=<area id> selects the room linked to that area (${JSON.stringify(area.selection)})`)
ok(area.panel === '1' && /Living Room/.test(area.card) && area.mode === 'view' && !area.dashboard, `The right panel opens with the room's card (open ${area.panel})`)
ok(area.distance !== null && plain.distance !== null && area.distance < plain.distance - 0.5 && Math.abs(area.target[0] - 2) < 1.5, `The camera frames the room (distance ${area.distance?.toFixed(1)} against ${plain.distance?.toFixed(1)} for the home, target x ${area.target?.[0].toFixed(1)})`)

const upstairs = await open('?room=bedroom')
ok(upstairs.level === 'upper' && upstairs.selection?.id === 'bed' && upstairs.panel === '1' && /Bedroom/.test(upstairs.card), `A room on another floor: the floor is switched (${upstairs.level}, ${JSON.stringify(upstairs.selection)})`)

const hash = await open('#room=kuche_sud')
ok(hash.selection?.id === 'r3' && hash.panel === '1', `#room=<name as an area id> selects the room with that name (${JSON.stringify(hash.selection)})`)

const other = await open('?room=cabin_sauna')
ok(other.home !== homeId && other.level === 'cabin-ground' && other.selection?.id === 'sauna' && /Sauna/.test(other.card), `A room of another home: the home is switched (${other.home}, ${JSON.stringify(other.selection)})`)
await p.evaluate((id) => window.__homescape.getState().layout.switchHome(id), homeId)
await p.waitForTimeout(500)

// --- Inside another page of the same origin (like Home Assistant's panel): the link is on the page around the app ---
await p.route(`${BASE}room-link-frame*`, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><body style="margin:0"><iframe src="${BASE}" style="border:0;width:100vw;height:100vh"></iframe>` }))
await p.goto(`${BASE}room-link-frame?room=bedroom`)
const frame = p.frames().find((f) => f !== p.mainFrame())
await frame.waitForSelector('body[data-ready="1"]', { state: 'attached', timeout: 60_000 })
await p.waitForTimeout(2500)
const framed = await state(frame)
ok(framed.level === 'upper' && framed.selection?.id === 'bed' && framed.panel === '1', `The link of the page around the app is used (${framed.level}, ${JSON.stringify(framed.selection)})`)

// --- The plan that stays arrives after the first one on the screen (fake live source, dev/fakeLive.ts): each case is a new browser ---
await p.close()
const H = (q, fn, ...a) => q.evaluate(([f, args]) => window.__homescape[f](...args), [fn, a])
const fresh = async (link, cached) => {
  const ctx = await b.newContext({ viewport: { width: 1600, height: 900 }, locale: 'en-US' })
  const q = await ctx.newPage()
  q.on('pageerror', (e) => errors.push(e.message))
  if (cached) {
    await q.route(`${BASE}room-link-storage`, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
    await q.goto(`${BASE}room-link-storage`)
    // Home Assistant cannot be reached (nothing listens on that port), so the remembered plan stays on the screen meanwhile
    await q.evaluate((v) => {
      const hassUrl = 'http://127.0.0.1:9'
      localStorage.setItem('homescape-shared', JSON.stringify(v))
      localStorage.setItem('homescape-connection', JSON.stringify({ mode: 'live', hassUrl, token: null }))
      localStorage.setItem('homescape-auth', JSON.stringify({ hassUrl, clientId: null, access_token: 'test', refresh_token: 'test', expires: Date.now() + 3_600_000, expires_in: 3600 }))
    }, cached)
  }
  await q.goto(BASE + link)
  await q.waitForSelector('body[data-ready="1"]', { state: 'attached', timeout: 60_000 })
  await q.waitForTimeout(1500)
  return q
}
/** A plan as Home Assistant holds it, saved `later` seconds from now */
const record = (layout, later = 0) => ({ v: 1, schema, updatedAt: new Date(Date.now() + later * 1000).toISOString(), device: 'other', homeId: 'home-main', homes: [{ id: 'home-main', name: 'Home', layout }] })
const attic = { ...plan, levels: plan.levels.map((l) => (l.id === 'upper' ? { ...l, rooms: [...l.rooms, room('attic', 'Attic', 8, { areaId: 'attic' })] } : l)) }
/** Connects to a Home Assistant that holds this plan (fakeRemote: the user's own, fakeShared: the shared one) */
const connect = async (q, what, value) => {
  await H(q, 'fakeUser', { user: 'tablet' })
  await H(q, what, value)
  await H(q, 'fakeLive')
  await q.waitForTimeout(2500)
}
const WHOLE_HOME = 'button[title="Whole home (F)"]'
const DASHBOARD_TAB = 'button[role="tab"][aria-label="Dashboard"]'
const moved = (a, c) => Math.hypot(a.target[0] - c.target[0], a.target[2] - c.target[2]) + Math.abs(a.distance - c.distance)
const brief = (s) => JSON.stringify({ level: s.level, selection: s.selection, distance: s.distance?.toFixed(1) })
/** Another device saves a plan later: whether the view stays as it is, with nothing selected */
const stays = async (q, what, value) => {
  const before = await state(q)
  await H(q, what, value)
  await q.waitForTimeout(2000)
  const after = await state(q)
  return [before.selection === null && after.selection === null && after.level === before.level && moved(before, after) < 0.1, brief(after)]
}

{
  // The house generated on first start has a bedroom too
  const q = await fresh('?room=bedroom')
  const was = await state(q)
  await q.evaluate(() => {
    window.linkPath = []
    const frame = () => {
      const c = window.__homescape.camera()
      if (c) window.linkPath.push(c.distance)
      requestAnimationFrame(frame)
    }
    frame()
  })
  await connect(q, 'fakeRemote', record(plan))
  const now = await state(q)
  const far = await q.evaluate(() => Math.max(...window.linkPath))
  ok(was.selection?.type === 'room' && was.selection.id !== 'bed' && now.level === 'upper' && now.selection?.id === 'bed' && now.panel === '1' && /Bedroom/.test(now.card), `The user's own plan arrives over the generated house: the link opens its room there (${brief(was)} -> ${brief(now)})`)
  ok(now.selection?.id === 'bed' && far < Math.max(was.distance, now.distance) + 0.5, `The camera goes from room to room without flying out to the home first (farthest ${far.toFixed(1)}, ${was.distance.toFixed(1)} -> ${now.distance.toFixed(1)})`)
  await q.keyboard.press('Escape')
  const [still, seen] = await stays(q, 'fakeRemote', record(attic, 60))
  ok(still, `A later save does not open the room again (${seen})`)
  await q.context().close()
}
{
  const q = await fresh('?room=attic')
  await connect(q, 'fakeRemote', record(plan))
  const [still, seen] = await stays(q, 'fakeRemote', record(attic, 60))
  ok(still, `A room added to the user's own plan after the start does not move the view (${seen})`)
  // The connection comes back: the first answer of the new connection is not the first one since the app was opened
  const before = await state(q)
  await H(q, 'fakeLive')
  await q.waitForTimeout(2500)
  const after = await state(q)
  ok(after.selection === null && after.level === before.level && moved(before, after) < 0.1, `A reconnect does not open the room either (${brief(after)})`)
  await q.context().close()
}
{
  // The shared plan this browser remembers has no attic yet
  const q = await fresh('?room=attic', record(plan))
  const was = await state(q)
  await connect(q, 'fakeShared', record(attic, 5))
  const now = await state(q)
  ok(was.selection === null && now.level === 'upper' && now.selection?.id === 'attic' && now.panel === '1' && now.distance < was.distance - 0.5, `A newer shared plan arrives over the remembered one: the link opens the room it adds (${brief(was)} -> ${brief(now)})`)
  await q.context().close()
}
{
  const q = await fresh('?room=attic', record(plan))
  await connect(q, 'fakeShared', record(plan, 5))
  const [still, seen] = await stays(q, 'fakeShared', record(attic, 60))
  ok(still, `A room added to the shared plan after the start does not move the view (${seen})`)
  await q.context().close()
}
{
  // Somebody uses the app before Home Assistant has answered; a shared plan cannot be edited, so Edit is tried on the generated house
  const L = (q, fn, ...a) => q.evaluate(([f, args]) => window.__homescape.getState().layout[f](...args), [fn, a])
  // The second home has the same floors, so switching to it changes the home only
  const homes = (r) => ({ ...r, homes: [...r.homes, { id: 'home-2', name: 'Cabin', layout: r.homes[0].layout }] })
  const acts = {
    home: (q) => L(q, 'switchHome', 'home-2'),
    floor: (q) => L(q, 'setLevel', 'upper'),
    room: (q) => L(q, 'select', { type: 'room', id: 'living' }).then(() => L(q, 'select', null)),
    edit: (q) => L(q, 'setMode', 'edit').then(() => L(q, 'setMode', 'view')),
    'whole home': (q) => q.click(WHOLE_HOME),
    'whole home, own plan': (q) => q.click(WHOLE_HOME),
    dashboard: (q) => q.click(DASHBOARD_TAB),
    'dashboard, own plan': (q) => q.click(DASHBOARD_TAB),
  }
  const got = []
  for (const [name, act] of Object.entries(acts)) {
    const own = name === 'edit' || name.endsWith('own plan')
    const held = name === 'home' ? homes : (r) => r
    const q = await fresh('?room=attic', own ? undefined : held(record(plan)))
    await act(q)
    await connect(q, own ? 'fakeRemote' : 'fakeShared', held(record(attic, 5)))
    got.push({ name, ...(await state(q)), arrived: await q.evaluate(() => JSON.stringify(window.__homescape.getState().layout.layout).includes('attic')) })
    await q.context().close()
  }
  ok(got.every((s) => s.arrived && s.selection === null), `Once the user changed the home or the floor, selected something, edited, framed the whole home or opened the Dashboard, the link is not applied to the plan that arrives (${got.map((s) => `${s.name}: ${brief(s)}`).join(', ')})`)
  const dash = got.filter((s) => s.name.startsWith('dashboard'))
  ok(dash.length === 2 && dash.every((s) => s.arrived && s.dashboard), `A Dashboard the user opened stays open when the plan arrives (${dash.map((s) => `${s.name}: ${s.dashboard}`).join(', ')})`)
}
{
  // Home Assistant answers with the plan that is on the screen already
  const same = record(plan)
  const q = await fresh('?room=bedroom', same)
  const room = await state(q)
  await q.click(WHOLE_HOME)
  await q.waitForTimeout(1500)
  const before = await state(q)
  await connect(q, 'fakeShared', same)
  const after = await state(q)
  ok(room.selection?.id === 'bed' && before.distance > room.distance + 0.5 && moved(before, after) < 0.1, `After "Whole home" the first answer does not pull the camera back to the room (${room.distance.toFixed(1)} -> ${before.distance.toFixed(1)} -> ${after.distance.toFixed(1)})`)
  await q.context().close()
}
{
  const q = await fresh('?room=bedroom', record(plan))
  await H(q, 'cameraPan', 4, 0)
  await q.waitForTimeout(1500)
  const before = await state(q)
  await connect(q, 'fakeShared', record(attic, 5))
  const after = await state(q)
  ok(before.selection?.id === 'bed' && after.selection?.id === 'bed' && moved(before, after) < 0.1, `A room that is open already is not framed again (${brief(after)})`)
  await q.context().close()
}

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `${failures} checks failed` : 'All checks passed')
process.exit(failures ? 1 : 0)

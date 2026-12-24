// Room deep link (src/model/roomLink.ts, App.tsx > useRoomLink): reading the `room` value from the query string and the
// hash, its length limit, the order area id > room id > name, and the app opened with a link: the room's floor and home,
// the selection, the camera, the right panel, the address of the page around the app, and a link that matches nothing.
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

ok(errors.length === 0, `No page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
await b.close()
console.log(failures ? `${failures} checks failed` : 'All checks passed')
process.exit(failures ? 1 : 0)

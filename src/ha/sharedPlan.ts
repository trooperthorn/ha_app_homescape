import { create } from 'zustand'
import { t } from '@/i18n'
import { activeHomeId, emptyLayout, homesOf, useLayout } from '@/model/layoutStore'
import { usePlacement } from '@/model/placement'
import type { Layout } from '@/model/types'
import { useView } from '@/scene/camera'
import { applyQuietly, classify, editPending, FIRST_SCHEMA, KEY, upgraded, useSync, type Remote, type Stored } from './planSync'
import { useHa } from './store'
import type { HaSource } from './types'

/*
 * One home plan for every user. A plan belongs to one Home Assistant user (ha/planSync.ts); an administrator can share
 * theirs: a copy is then kept in Home Assistant's storage for all users (frontend system data, key `homescape-shared-plan`),
 * in the same format plus `owner`, the user who shares it. Off until an administrator turns it on.
 *
 * - The one who shares: whenever their plan in Home Assistant changes, the copy follows. It is made from what is stored
 *   there, never from this device's plan, and only while the copy names this user as its owner.
 * - A user without a plan of their own sees the shared homes, read-only (layoutStore `own`). Their device's plan waits
 *   untouched and is still the only one saved and synced: a shared plan never becomes someone's own.
 * - A user with a plan of their own keeps seeing that one.
 *
 * The last shared plan is remembered in this browser (`homescape-shared`), so a wall tablet does not start with another
 * house on the screen while it connects.
 */

const SHARED_KEY = 'homescape-shared-plan'
const CACHE_KEY = 'homescape-shared'
/** After a failed read: try again after this long */
const RETRY_MS = 30_000
type Shared = Remote & { owner?: string }

/** value: what Home Assistant holds (null: not known yet); mine: this user shares it */
export const useShared = create<{ value: Stored | null; admin: boolean; mine: boolean }>(() => ({ value: null, admin: false, mine: false }))

let src: HaSource | null = null
let user: string | null = null
let off: (() => void) | null = null
let retry: ReturnType<typeof setTimeout> | undefined
let later: ReturnType<typeof setTimeout> | undefined
/** Sharing is being turned off: a copy already on its way must not turn it on again */
let stopping = false

/** Remembers the shared plan for the next start; null forgets it */
export function remember(shared: Remote | null) {
  try {
    if (shared) localStorage.setItem(CACHE_KEY, JSON.stringify(shared))
    else localStorage.removeItem(CACHE_KEY)
  } catch {
    /* storage unavailable or full: the next start shows the shared plan once connected */
  }
}

function show(r: Remote) {
  const s = useLayout.getState()
  const first = !s.own
  const homes = upgraded(r.homes, r.schema ?? FIRST_SCHEMA)
  const cur = first ? undefined : activeHomeId(s)
  const active = homes.find((h) => h.id === cur) ?? homes.find((h) => h.id === r.homeId) ?? homes[0]
  const level = (id: string, layout: Layout) => {
    const was = first ? undefined : id === cur ? s.levelId : homesOf(s).find((h) => h.id === id)?.levelId
    return layout.levels.some((l) => l.id === was) ? was! : ((layout.levels.find((l) => (l.elevation ?? 0) === 0) ?? layout.levels[0])?.id ?? null)
  }
  const list = homes.map((h) => {
    const layout = h.layout ?? emptyLayout()
    return { id: h.id, name: h.name, layout, levelId: level(h.id, layout) }
  })
  const { layout, levelId } = list.find((h) => h.id === active.id)!
  const sel = s.selection
  const kept = !first && sel && layout.levels.some((l) => (sel.type === 'item' ? l.items : l.rooms).some((x) => x.id === sel.id))
  applyQuietly(() => {
    s.showShared({ homes: list.map((h) => (h.id === active.id ? { id: h.id, name: h.name } : h)), homeId: active.id, layout, levelId })
    if (!kept) s.select(null)
  })
  if (first && !useView.getState().fps) applyQuietly(() => useView.getState().request({ kind: 'house' }))
}

function leave() {
  remember(null)
  applyQuietly(() => useLayout.getState().leaveShared())
}

/** What is on the screen now: signature of the shared plan (its time of saving) */
let shown: string | null = null

/** Decides whether the shared homes are shown. Until Home Assistant has answered, what is on the screen stays */
function decide() {
  clearTimeout(later)
  const viewing = Boolean(useLayout.getState().own)
  const { value } = useShared.getState()
  const { status, conflict } = useSync.getState()
  const source = useHa.getState().source
  if (!source) return
  if (source.kind !== 'live' || status === 'synced' || status === 'blocked' || conflict || value?.kind === 'none') {
    shown = null
    if (viewing || source.kind === 'live') leave()
    return
  }
  if (value?.kind !== 'plan' || (!viewing && status !== 'waiting')) return
  if (viewing && shown === value.remote.updatedAt) return
  // Not over someone's work: in Edit mode, or with an edit that is about to make this plan their own
  if (!viewing && (useLayout.getState().mode === 'edit' || usePlacement.getState().moving || editPending())) {
    later = setTimeout(decide, 800)
    return
  }
  shown = value.remote.updatedAt
  show(value.remote)
  remember(value.remote)
}

/** The plan this user has in Home Assistant, as it is stored there */
async function stored(source: HaSource): Promise<Remote | null> {
  const own = classify(await source.userData!.get(KEY))
  return own.kind === 'plan' ? own.remote : null
}

/** Keeps the shared copy equal to the plan of the user who shares it */
async function follow() {
  const source = src
  const { value, mine, admin } = useShared.getState()
  const { status, at } = useSync.getState()
  if (stopping || !source?.systemData || !mine || !admin || status !== 'synced' || value?.kind !== 'plan' || value.remote.updatedAt === at) return
  try {
    const plan = await stored(source)
    const now = useShared.getState()
    if (stopping || !plan || src !== source || !now.mine || now.value?.kind !== 'plan' || now.value.remote.updatedAt === plan.updatedAt) return
    await source.systemData.set(SHARED_KEY, { ...plan, owner: user })
  } catch {
    /* connection lost: tried again on the next change and when the connection is back */
  }
}

/** Turns sharing on (with this user's plan) or off for everyone; the administrator's choice in the home menu */
export async function setSharing(on: boolean) {
  const source = src
  if (!source?.systemData || !user) return
  stopping = !on
  try {
    const plan = on ? await stored(source) : null
    if (on && !plan) return
    await source.systemData.set(SHARED_KEY, plan && { ...plan, owner: user })
  } catch (err) {
    useHa.setState({ notice: t('Could not send the command: {error}', { error: err instanceof Error ? err.message : t('Unknown error.') }) })
  } finally {
    stopping = false
  }
}

async function start(source: HaSource | null) {
  clearTimeout(retry)
  off?.()
  off = null
  src = source
  user = null
  useShared.setState({ value: null, admin: false, mine: false })
  decide()
  if (!source?.systemData || !source.userData) return
  const [id, admin] = await Promise.all([source.userData.owner?.() ?? null, source.systemData.admin()])
  if (src !== source) return
  user = id
  useShared.setState({ admin })
  let stop: (() => void) | null
  try {
    stop = await source.systemData.subscribe(SHARED_KEY, (v) => {
      if (src !== source) return
      const value = classify(v)
      useShared.setState({ value, mine: value.kind === 'plan' && Boolean(user) && (value.remote as Shared).owner === user })
      decide()
      void follow()
    })
  } catch {
    // A failed read is not "nothing shared": what is on the screen stays
    if (src === source) retry = setTimeout(() => src === source && void start(source), RETRY_MS)
    return
  }
  if (src !== source) return stop?.()
  off = stop
  // A Home Assistant version without this storage: nothing is shared
  if (!stop) {
    useShared.setState({ value: { kind: 'none' }, admin: false })
    decide()
  }
}

/** Starts watching the shared plan: set up again when the connection changes. After startPlanSync */
export function startSharedPlan() {
  try {
    const last = classify(JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null'))
    if (last.kind === 'plan') show(last.remote)
  } catch {
    /* storage unavailable or damaged */
  }
  const offHa = useHa.subscribe((s, p) => {
    if (s.source !== p.source) void start(s.source)
  })
  const offSync = useSync.subscribe(() => {
    decide()
    void follow()
  })
  void start(useHa.getState().source)
  return () => {
    offHa()
    offSync()
    clearTimeout(retry)
    clearTimeout(later)
    off?.()
    off = null
    src = null
  }
}

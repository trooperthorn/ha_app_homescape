import { useHa } from '@/ha/store'
import type { Entities, HaArea, HaSource } from '@/ha/types'

/*
 * Test hook (window.__homescape.fakeLive): a source that imitates a live HA connection. It connects to no real home; it
 * records the service calls it receives (to check that the sample home's commands never reach the real HA). It carries a
 * single "real" light. demo() switches back to the demo connection.
 */

export const fakeCalls: { domain: string; service: string; data: Record<string, unknown> }[] = []

/*
 * User data store of the fake HA (for the page's lifetime; plan sync test, ha/planSync.ts). put imitates a write from
 * another device: it notifies subscribers (the real HA also echoes its own writes to subscribers).
 */
const copy = (v: unknown) => (v == null ? null : (JSON.parse(JSON.stringify(v)) as unknown))
function fakeStore() {
  const values = new Map<string, unknown>()
  const subs = new Map<string, Set<(v: unknown) => void>>()
  return {
    get: (key: string) => copy(values.get(key)),
    put(key: string, value: unknown) {
      if (value == null) values.delete(key)
      else values.set(key, copy(value))
      for (const cb of subs.get(key) ?? []) cb(copy(values.get(key)))
    },
    subscribe(key: string, cb: (v: unknown) => void) {
      const set = subs.get(key) ?? new Set()
      subs.set(key, set)
      set.add(cb)
      // HA also sends the current value on subscribe
      queueMicrotask(() => cb(copy(values.get(key))))
      return () => void set.delete(cb)
    },
  }
}
/** Storage for all users (shared plan test, ha/sharedPlan.ts) */
export const fakeSystemData = fakeStore()
export const fakeUserData = {
  ...fakeStore(),
  /** While true every read and write fails, like a dropped connection */
  failing: false,
  /** Home Assistant user of the connection (plan sync tells accounts apart) */
  user: 'user-a',
  admin: false,
  /** A Home Assistant version without storage for all users */
  noSystemData: false,
  /** A Home Assistant version that does not report changes of the user's storage */
  noSubscribe: false,
  /** The connection drops after a plan has arrived: it is stored, and the writer gets an error */
  loseAnswers: false,
  /** Answers to reads and writes take this many ms (ha/sharedPlan.ts: writes that cross) */
  delay: 0,
}
const answer = () => new Promise((done) => setTimeout(done, fakeUserData.delay))

/** hidden: entities the user hid in Home Assistant */
export async function fakeLive(areas: HaArea[] = [], hidden: string[] = []) {
  fakeCalls.length = 0
  const entities: Entities = { 'light.real_lamp': { entity_id: 'light.real_lamp', state: 'off', attributes: { friendly_name: 'Real lamp' } } }
  const source: HaSource = {
    kind: 'live',
    label: 'Test',
    subscribe(cb) {
      cb(entities)
      return () => {}
    },
    async callService(domain, service, data) {
      fakeCalls.push({ domain, service, data })
    },
    async registry() {
      return { areas, entityArea: {}, skip: [], hidden }
    },
    async lengthUnit() {
      return 'km'
    },
    userData: {
      async get(key) {
        if (fakeUserData.failing) throw new Error('connection lost')
        if (fakeUserData.delay) await answer()
        return fakeUserData.get(key)
      },
      async set(key, value) {
        if (fakeUserData.failing) throw new Error('connection lost')
        if (fakeUserData.delay) await answer()
        fakeUserData.put(key, value)
        if (fakeUserData.loseAnswers && key === 'homescape-plan') throw new Error('connection lost')
      },
      async owner() {
        return fakeUserData.user
      },
      async subscribe(key, cb) {
        return fakeUserData.noSubscribe ? null : fakeUserData.subscribe(key, cb)
      },
    },
    systemData: {
      async set(key, value) {
        if (fakeUserData.failing) throw new Error('connection lost')
        if (!fakeUserData.admin) throw new Error('Unauthorized')
        if (fakeUserData.delay) await answer()
        fakeSystemData.put(key, value)
      },
      async subscribe(key, cb) {
        if (fakeUserData.failing) throw new Error('connection lost')
        return fakeUserData.noSystemData ? null : fakeSystemData.subscribe(key, cb)
      },
      async admin() {
        return fakeUserData.admin
      },
    },
    close() {},
  }
  await useHa.getState().attach(source)
  return true
}

import type { Layout } from './types'

/*
 * Room deep link: opening the app with a `room` parameter shows that room (App.tsx > useRoomLink). A Home Assistant
 * dashboard button navigates to the Homescape panel with it (docs/home-assistant.md, "Opening a room from a dashboard").
 * The value comes from the address, so it is untrusted: it has a length limit and is only compared with the ids and names
 * of the plan, never written into the page or into an address.
 */

export const ROOM_LINK_MAX = 100

/**
 * The `room` value of one address: the query string first, then a hash of the form #room=<value> (the developer labs keep
 * #pets, #sounds and #characters, boot.tsx). Null when missing, empty or longer than ROOM_LINK_MAX.
 */
export function roomParam({ search, hash }: { search: string; hash: string }): string | null {
  const value = (new URLSearchParams(search).get('room') || (hash.startsWith('#room=') ? new URLSearchParams(hash.slice(1)).get('room') : null))?.trim()
  return value && value.length <= ROOM_LINK_MAX ? value : null
}

/**
 * The `room` value the app was opened with: its own address first, then the address of the page around it when it is shown
 * inside Home Assistant (a same-origin iframe, ha/embed.ts), where the dashboard's navigation path ends up.
 */
export function bootRoomLink(): string | null {
  const own = roomParam(location)
  if (own) return own
  try {
    return window.parent === window ? null : roomParam(window.parent.location)
  } catch {
    // A cross-origin parent does not show its address
    return null
  }
}

/** A name the way Home Assistant makes an area id from it: lower case, accents dropped, everything else an underscore */
export const areaSlug = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

/**
 * The room a link value means, on any level: first the room linked to that Home Assistant area, then the room with that
 * id, then the room whose name gives that area id. Null when no room matches.
 */
export function findLinkedRoom(layout: Layout, value: string): { levelId: string; roomId: string } | null {
  const tests = [(r: { areaId?: string | null }) => r.areaId === value, (r: { id: string }) => r.id === value, (r: { name: string }) => areaSlug(r.name) === value]
  for (const test of tests) {
    for (const level of layout.levels) {
      const room = level.rooms.find(test)
      if (room) return { levelId: level.id, roomId: room.id }
    }
  }
  return null
}

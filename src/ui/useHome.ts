import { useMemo } from 'react'
import { deviceClass, domainOf, isActive, num } from '@/ha/derive'
import { useHa } from '@/ha/store'
import type { HassEntity } from '@/ha/types'
import { bindingsOf, itemLightIds } from '@/model/bindings'
import { isLightKind, isWallOpening } from '@/model/catalog'
import { isOutdoor, ownsItem } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import type { Item } from '@/model/types'
import { formatNumber } from '@/i18n'

/* Derived home data the UI needs: room statistics, counters */

export interface RoomStats {
  temp: number | null
  humidity: number | null
  lightsOn: number
  lights: number
  lightEntities: HassEntity[]
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)


export function useRoomStats(): Record<string, RoomStats> {
  const level = useLayout((s) => activeLevel(s))
  const entities = useHa((s) => s.entities)
  const registry = useHa((s) => s.registry)

  return useMemo(() => {
    const out: Record<string, RoomStats> = {}
    if (!level) return out
    const byArea = new Map<string, HassEntity[]>()
    if (registry) {
      for (const [id, area] of Object.entries(registry.entityArea)) {
        if (!area || !entities[id]) continue
        if (!byArea.has(area)) byArea.set(area, [])
        byArea.get(area)!.push(entities[id])
      }
    }
    for (const r of level.rooms) {
      const areaEnts = (r.areaId && byArea.get(r.areaId)) || []
      const items = level.items.filter((it) => ownsItem(r, it, level.rooms))
      // All entities bound to the items in the room (main + extras) and the entities in the room's HA area
      const itemEnts = items.flatMap(bindingsOf).map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e))
      const pool = [...new Set([...areaEnts, ...itemEnts])]
      const reading = (dc: string) =>
        pool
          .filter((e) => e.attributes.device_class === dc && e.entity_id.startsWith('sensor.'))
          .map((e) => num(e.state))
          .filter((n): n is number => n != null)
      const temps = reading('temperature')
      const hums = reading('humidity')
      // Lamps and lights bound to items (headboard, counter LED, TV backlight...)
      const lightEntities = [...new Set(items.flatMap(itemLightIds))].map((id) => entities[id]).filter((e): e is HassEntity => Boolean(e))
      out[r.id] = {
        temp: avg(temps),
        humidity: avg(hums),
        lights: lightEntities.length,
        lightsOn: lightEntities.filter(isActive).length,
        lightEntities,
      }
    }
    return out
  }, [level, entities, registry])
}

/** Domains counted as "running" on the Devices running tile (lights have their own tile). */
const RUNNING_DOMAINS = ['switch', 'media_player', 'climate', 'fan', 'humidifier', 'vacuum', 'lawn_mower', 'water_heater', 'valve', 'siren']

export interface RunningDevice {
  item: Item
  entity: HassEntity
}

/**
 * Non-light items of the active level whose main entity is currently active. Shared by the tile's count and its drill-down
 * list so the number and the rows can never disagree (model/hooks: no UI concerns here).
 */
export function runningDevices(items: Item[], entities: Record<string, HassEntity>): RunningDevice[] {
  return items
    .filter((it) => it.entityId && entities[it.entityId])
    .filter((it) => !isLightKind(it.kind) && RUNNING_DOMAINS.includes(domainOf(it.entityId!)) && isActive(entities[it.entityId!]))
    .map((it) => ({ item: it, entity: entities[it.entityId!] }))
}

export interface HomeTotals {
  lightsOn: number
  lights: number
  avgTemp: number | null
  openings: number
  devicesOn: number
  /** The devices behind devicesOn, for the tile's drill-down (useHome.ts > runningDevices). */
  devicesOnItems: RunningDevice[]
}

export function useHomeTotals(stats: Record<string, RoomStats>): HomeTotals {
  const level = useLayout((s) => activeLevel(s))
  const entities = useHa((s) => s.entities)
  return useMemo(() => {
    const items = level?.items ?? []
    const running = runningDevices(items, entities)
    const st = Object.values(stats)
    // A door / window is open when its bound door / window sensor or door / window type cover (garage, garden gate) is open.
    // An open curtain, blind or shade (cover: curtain, blind, shade, shutter, awning) does not count as an open window.
    const isOpening = (e?: HassEntity) =>
      Boolean(e) &&
      ((domainOf(e!.entity_id) === 'cover' && ['door', 'garage', 'gate', 'window'].includes(deviceClass(e))) || (domainOf(e!.entity_id) === 'binary_sensor' && ['door', 'window', 'opening', 'garage_door'].includes(deviceClass(e)))) &&
      isActive(e)
    return {
      lights: st.reduce((a, s) => a + s.lights, 0),
      lightsOn: st.reduce((a, s) => a + s.lightsOn, 0),
      // Indoor rooms only: a terrace, balcony or garden sensor reads the weather, not the home
      avgTemp: avg((level?.rooms ?? []).filter((r) => !isOutdoor(r)).map((r) => stats[r.id]?.temp).filter((n): n is number => n != null)),
      // A fixed window (Item.fixed) never opens, whatever a sensor bound to it says; a doorless wall opening is no door
      openings: items.filter((it) => ['door', 'window', 'garageDoor', 'gate'].includes(it.kind) && !(it.kind === 'window' && it.fixed) && !isWallOpening(it) && bindingsOf(it).some((id) => isOpening(entities[id]))).length,
      devicesOn: running.length,
      devicesOnItems: running,
    }
  }, [level, entities, stats])
}

/** Number with a fixed number of decimals for display; '-' when missing */
export const fmt = (n: number | null, digits = 1) => formatNumber(n, digits, digits)

import { DoorOpen, Lightbulb, type LucideIcon, Plug, Power, ShieldHalf, Thermometer } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { canToggle, toggle } from '@/ha/actions'
import { isActive, stateLabel } from '@/ha/derive'
import { useHa } from '@/ha/store'
import { inRoom } from '@/model/geometry'
import { activeLevel, useLayout } from '@/model/layoutStore'
import { t } from '@/i18n'
import { useView } from '@/scene/camera'
import { AlarmControl, alarmTone } from './AlarmControl'
import { itemName } from './Bindings'
import { KIND_ICON } from './kindIcons'
import { fmt, type HomeTotals, type RunningDevice } from './useHome'
import { WeatherTile } from './WeatherTile'

function Tile({ icon: Icon, label, value, sub, hot }: { icon: LucideIcon; label: string; value: string; sub: string; hot?: boolean }) {
  return (
    <div className="glass flex items-center gap-2.5 rounded-2xl py-2 pl-2 pr-3 xl:gap-3 xl:py-2.5 xl:pl-2.5 xl:pr-4">
      <div className={`grid size-9 place-items-center rounded-xl xl:size-11 ${hot ? 'bg-sun-50 text-sun' : 'icon-tile'}`}>
        <Icon className="size-[18px] xl:size-5" strokeWidth={2.2} />
      </div>
      <div className="leading-tight">
        <p className="text-[12px] font-medium text-ink-2">{label}</p>
        <p className="font-mono text-[16px] font-semibold tabular-nums xl:text-[19px]">{value}</p>
        <p className="hidden text-[11px] text-ink-3 xl:block">{sub}</p>
      </div>
    </div>
  )
}

/** Security tile: the mode of the Home Assistant alarm; clicking opens the mode buttons below (AlarmControl). Hidden without an alarm. */
function SecurityTile() {
  const alarm = useHa((s) => Object.values(s.entities).find((e) => e.entity_id.startsWith('alarm_control_panel.')))
  const [open, setOpen] = useState(false)
  if (!alarm) return null
  const tone = alarmTone(alarm.state)
  return (
    <div className="relative">
      <button type="button" id="kpi-security" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="glass flex items-center gap-2.5 rounded-2xl py-2 pl-2 pr-3 text-left xl:gap-3 xl:py-2.5 xl:pl-2.5 xl:pr-4">
        <div className={`grid size-9 place-items-center rounded-xl xl:size-11 ${alarm.state === 'disarmed' ? 'icon-tile' : tone}`}>
          <ShieldHalf className="size-[18px] xl:size-5" strokeWidth={2.2} />
        </div>
        <div className="leading-tight">
          <p className="text-[12px] font-medium text-ink-2">{t('Security')}</p>
          <p className="font-mono text-[16px] font-semibold xl:text-[19px]">{stateLabel(alarm)}</p>
          <p className="hidden text-[11px] text-ink-3 xl:block">{open ? t('click to close') : t('change mode')}</p>
        </div>
      </button>
      {open && (
        <div className="glass absolute left-0 top-[calc(100%+8px)] w-[300px] rounded-2xl p-3" role="dialog" aria-label={t('Security mode')}>
          <AlarmControl e={alarm} />
        </div>
      )}
    </div>
  )
}

/** Width of the drill-down list in pixels (w-[360px] below) */
const LIST_W = 360

/**
 * Drill-down tile: clicking "Devices running" opens a list of the devices behind the count. Each row shows the item's
 * name and HA state, a power button, and a click that selects the item in the 3D view and focuses its room (the same
 * navigation as the search palette and the dashboard). Uses useHomeTotals > devicesOnItems so the number and the rows
 * always agree. Escape closes the list. With the focus on the tile, in the list or nowhere, the key stops there (it does
 * not also clear the selection, App.tsx) and the focus goes back to the tile; with the focus somewhere else (the search
 * palette opened over the list) the key and the focus are left to that. The list hangs from the tile's right edge, moved
 * right as far as needed to start no further left than the tile row. That is measured with the list open, because
 * opening changes the tile's own text and can wrap it to the next row, and again when the window is resized.
 */
function RunningDevicesTile({ devices }: { devices: RunningDevice[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      const at = document.activeElement
      if (at && at !== document.body && !ref.current?.contains(at)) return
      e.stopPropagation()
      button.current?.focus()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const tile = ref.current
      if (!tile || !list.current) return
      const box = tile.getBoundingClientRect()
      const rowLeft = tile.parentElement?.getBoundingClientRect().left ?? 0
      list.current.style.left = `${Math.max(rowLeft, box.right - LIST_W) - box.left}px`
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])
  // Switching a device off removes its row, and with it the focused power button: keep the keyboard on the tile.
  useEffect(() => {
    if (open && document.activeElement === document.body) button.current?.focus()
  }, [open, devices.length])
  const go = (item: RunningDevice['item']) => {
    const L = useLayout.getState()
    const v = useView.getState()
    const level = activeLevel(L)
    if (level && L.levelId !== level.id) L.setLevel(level.id)
    L.select({ type: 'item', id: item.id })
    const room = level?.rooms.find((r) => inRoom(r, item.x, item.z))
    if (room) v.request({ kind: 'room', id: room.id })
    setOpen(false)
    button.current?.focus()
  }
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        ref={button}
        id="kpi-devices"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={t('Devices running')}
        className="glass flex items-center gap-2.5 rounded-2xl py-2 pl-2 pr-3 text-left xl:gap-3 xl:py-2.5 xl:pl-2.5 xl:pr-4"
      >
        <div className={`grid size-9 place-items-center rounded-xl xl:size-11 ${devices.length ? 'bg-sun-50 text-sun' : 'icon-tile'}`}>
          <Plug className="size-[18px] xl:size-5" strokeWidth={2.2} />
        </div>
        <div className="leading-tight">
          <p className="text-[12px] font-medium text-ink-2">{t('Devices running')}</p>
          <p className="font-mono text-[16px] font-semibold tabular-nums xl:text-[19px]">{String(devices.length)}</p>
          <p className="hidden text-[11px] text-ink-3 xl:block">{open ? t('click to close') : t('plugs, TVs, climate')}</p>
        </div>
      </button>
      {open && (
        <div ref={list} className="glass absolute top-[calc(100%+8px)] z-50 w-[360px] rounded-2xl p-2" role="dialog" aria-label={t('Devices running')}>
          <div className="max-h-[min(60dvh,420px)] overflow-y-auto">
            {devices.length === 0 ? (
              <p className="px-3 py-4 text-center text-[12px] text-ink-3">{t('Nothing running')}</p>
            ) : (
              devices.map(({ item, entity }) => {
                const Icon = KIND_ICON[item.kind]
                return (
                  <div key={item.id} className="flex items-center gap-1.5 rounded-xl px-1 py-1 hover:bg-surface-2">
                    <button type="button" onClick={() => go(item)} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1 text-left" title={t('Show in the home')}>
                      <Icon className="size-4 shrink-0 text-ink-2" size={16} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-semibold text-ink">{itemName(item, entity)}</span>
                        <span className="block truncate text-[11px] text-ink-3">{stateLabel(entity)}</span>
                      </span>
                    </button>
                    {canToggle(entity) && (
                      <button
                        type="button"
                        onClick={() => void toggle(entity)}
                        title={isActive(entity) ? t('Turn off') : t('Turn on')}
                        aria-label={isActive(entity) ? t('Turn off') : t('Turn on')}
                        className={`grid size-8 shrink-0 place-items-center rounded-lg ${isActive(entity) ? 'bg-sun-50 text-sun' : 'bg-surface-2 text-ink-2 hover:bg-surface'}`}
                      >
                        <Power size={15} />
                      </button>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function KpiTiles({ totals }: { totals: HomeTotals }) {
  return (
    // Also shown at laptop widths (1024-1280): smaller tiles that wrap without running into the right panel and the controls.
    // When the right panel narrows or closes (ui/panelState.ts, --panel) the tiles widen; the quick pill avoids them (#kpi-tiles).
    // Only the tiles take the pointer: when they wrap, the empty end of the second row lets the scene below be hovered
    <div id="kpi-tiles" className="pointer-events-none absolute left-4 top-4 z-30 hidden max-w-[calc(100%-var(--panel)-76px)] flex-wrap gap-2 *:pointer-events-auto lg:flex xl:gap-3">
      <Tile icon={Lightbulb} label={t('Lights on')} value={`${totals.lightsOn}/${totals.lights}`} sub={t('lights in the plan')} hot={totals.lightsOn > 0} />
      <Tile icon={Thermometer} label={t('Average temperature')} value={`${fmt(totals.avgTemp)}°`} sub={t('rooms with sensors')} />
      <WeatherTile />
      <Tile icon={DoorOpen} label={t('Doors / windows')} value={totals.openings ? t('{count} open', { count: totals.openings }) : t('Closed')} sub={t('the ones with sensors')} hot={totals.openings > 0} />
      <RunningDevicesTile devices={totals.devicesOnItems} />
      <SecurityTile />
    </div>
  )
}

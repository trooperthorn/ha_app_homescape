import { Download, History, RotateCw, TriangleAlert } from 'lucide-react'
import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react'
import { exportHomes } from '@/ha/planSync'
import { remember } from '@/ha/sharedPlan'
import { t } from '@/i18n'
import { useLayout, useReadOnly } from '@/model/layoutStore'
import PlanHistory from './PlanHistory'
import { usePlanHistory } from './planHistoryState'

/*
 * Top-level error boundary (boot.tsx). Without it an error while rendering leaves a blank page, and since the plan that
 * caused it is saved, every reload ends the same way. The recovery screen leaves the saved plan alone and offers a reload,
 * the plan history (copies kept before a plan was replaced, ha/planSync.ts > keepBackup) and a download of all homes.
 * When the plan changes (a copy restored, a plan from Home Assistant), the app is tried again.
 */

interface BoundaryProps {
  children: ReactNode
  fallback: (retry: () => void, error: Error) => ReactNode
}

class Boundary extends Component<BoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Homescape could not render', error, info.componentStack)
  }
  retry = () => this.setState({ error: null })
  render() {
    return this.state.error ? this.props.fallback(this.retry, this.state.error) : this.props.children
  }
}

export default function Recovery({ children }: { children: ReactNode }) {
  return <Boundary fallback={(retry, error) => <Screen retry={retry} error={error} />}>{children}</Boundary>
}

function Screen({ retry, error }: { retry: () => void; error: Error }) {
  // The browser cannot draw 3D at all (no WebGL, a blocked graphics driver): the plan is not to blame (GitHub issue #27)
  const webgl = /webgl/i.test(error.message)
  // A plan shared by an administrator is not this user's to restore or download (ha/sharedPlan.ts)
  const readOnly = useReadOnly()
  const reload = () => {
    // The shared plan may have been repaired since: read it again instead of the remembered one
    if (readOnly) remember(null)
    location.reload()
  }
  useEffect(
    () =>
      useLayout.subscribe((s, prev) => {
        if (s.layout !== prev.layout) retry()
      }),
    [retry],
  )
  const btn = 'flex min-h-10 touch-manipulation items-center gap-2 rounded-xl px-3.5 text-[13px] font-semibold'
  return (
    // grid-cols-1 keeps the track at the screen width; an auto track grows to the unwrapped error line on phones
    <div id="recovery" role="alert" className="fixed inset-0 grid grid-cols-1 place-items-center overflow-y-auto p-4">
      <div className="glass w-full max-w-[440px] rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warn-50 text-warn">
            <TriangleAlert size={18} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[16px] font-semibold text-ink">{webgl ? t('3D is not available in this browser') : t('Something went wrong')}</h1>
            <p className="mt-1 text-[13px] leading-snug text-ink-2">
              {webgl
                ? t('This browser could not start the 3D view (WebGL). Turn on hardware acceleration, update the browser or the Home Assistant app, or open Homescape in another browser.')
                : readOnly
                  ? t('Homescape could not show the homes an administrator shares with you. Reload the page; if it happens again, ask an administrator to repair the plan or to turn sharing off.')
                  : t('Homescape could not show this home. Your plan is still saved in this browser: reload the page, or restore an earlier copy from the plan history.')}
            </p>
          </div>
        </div>
        {/* For a bug report; not translated, it is the browser's own text */}
        <p className="mt-3 truncate rounded-lg bg-surface-2 px-2.5 py-1.5 font-mono text-[11px] text-ink-3" title={error.message}>
          {error.message}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" id="recovery-reload" onClick={reload} className={`${btn} bg-brand text-white hover:bg-brand-600`}>
            <RotateCw size={15} />
            {t('Reload')}
          </button>
          {!readOnly && <>
          <button type="button" id="recovery-history" onClick={() => usePlanHistory.setState({ open: true })} className={`${btn} text-brand hover:bg-brand-50`}>
            <History size={15} />
            {t('Plan history')}
          </button>
          <button type="button" id="recovery-export" onClick={exportHomes} className={`${btn} text-ink-2 hover:bg-surface-2 hover:text-ink`}>
            <Download size={15} />
            {t('Download all homes')}
          </button>
          </>}
        </div>
      </div>
      {/* A damaged copy must not take the recovery screen down with it */}
      <Boundary fallback={() => null}>
        <PlanHistory />
      </Boundary>
    </div>
  )
}

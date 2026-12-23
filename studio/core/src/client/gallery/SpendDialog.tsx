// The Spend dialog behind the ⋯ menu.
import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { Modal, SegmentedControl } from '../../kit/index.ts'
import { api } from '../workbench/api.ts'
import { usd } from '../workbench/format.ts'
import type { SpendRow } from '../workbench/types.ts'
import { gt } from './i18n.ts'

export const errorText = (error: unknown): string => (error instanceof Error ? error.message : gt('unknownError'))

/* ---------------------------------- spend ---------------------------------- */

type Range = '7' | '30' | 'all'
export function SpendDialog({ open, onClose }: { open: boolean; onClose: () => void }): ReactElement | null {
  const [range, setRange] = useState<Range>('30')
  const [rows, setRows] = useState<SpendRow[] | undefined>()
  const [error, setError] = useState<string | undefined>()
  useEffect(() => {
    if (!open) return
    setRows(undefined)
    const since = range === 'all' ? 0 : Date.now() - Number(range) * 86_400_000
    api.spend(since).then((r) => { setRows(r.spend); setError(undefined) }, (e: unknown) => { setError(errorText(e)) })
  }, [open, range])
  const total = rows?.reduce((n, r) => n + r.usd, 0) ?? 0
  const count = rows?.reduce((n, r) => n + r.count, 0) ?? 0
  const perDay = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of rows ?? []) map.set(r.day, (map.get(r.day) ?? 0) + r.usd)
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [rows])
  const perProvider = useMemo(() => {
    const map = new Map<string, { usd: number; count: number }>()
    for (const r of rows ?? []) { const cur = map.get(r.provider) ?? { usd: 0, count: 0 }; map.set(r.provider, { usd: cur.usd + r.usd, count: cur.count + r.count }) }
    return [...map.entries()].sort((a, b) => b[1].usd - a[1].usd)
  }, [rows])
  const max = Math.max(0.0001, ...perDay.map((d) => d[1]))
  return (
    <Modal open={open} onClose={onClose} title={gt('spendTitle')} closeLabel={gt('close')} description={gt('spendHint')} className="svgal-dialog svgal-dialog--wide">
      <div className="svgal-col">
        <SegmentedControl<Range> id="svgal-spend-range" label={gt('range')} value={range} onChange={setRange} options={[{ value: '7', label: gt('last7') }, { value: '30', label: gt('last30') }, { value: 'all', label: gt('allTime') }]} />
        {error !== undefined && <p className="svgal-error" role="alert">{error}</p>}
        {rows === undefined && error === undefined && <div className="svgal-skel-block" />}
        {rows !== undefined && rows.length === 0 && <p className="svgal-muted">{gt('noSpend')}</p>}
        {rows !== undefined && rows.length > 0 && (<>
          <div className="svgal-stats"><div><span className="svgal-muted">{gt('total')}</span><b>{usd(total)}</b></div><div><span className="svgal-muted">{gt('assetsN', { n: count })}</span><b>{count}</b></div></div>
          <div>
            <h3 className="svgal-h">{gt('perDay')}</h3>
            <div className="svgal-bars" role="img" aria-label={gt('perDay')}>{perDay.map(([day, value]) => <div key={day} title={`${day}: ${usd(value)}`} style={{ height: `${String(Math.max(4, (value / max) * 100))}%` }} />)}</div>
            <div className="svgal-bars-ends svgal-muted"><span>{perDay[0]?.[0]}</span><span>{perDay[perDay.length - 1]?.[0]}</span></div>
          </div>
          <div>
            <h3 className="svgal-h">{gt('perProvider')}</h3>
            {perProvider.map(([provider, v]) => <div key={provider} className="svgal-kvrow"><span>{provider}</span><span className="svgal-muted">{gt('assetsN', { n: v.count })} · <b>{usd(v.usd)}</b></span></div>)}
          </div>
        </>)}
      </div>
    </Modal>
  )
}

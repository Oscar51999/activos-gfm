/** Gráficas sencillas (sin librerías) para reportes: barras horizontales y columnas por mes. */
export type Dato = { etiqueta: string; valor: number; nota?: string }

const fmtNum = (v: number) => v.toLocaleString('es-MX', { maximumFractionDigits: 0 })
export const fmtPesos = (v: number) => v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 })

/** Barras horizontales: una fila por concepto, de mayor a menor. */
export function BarrasH({ titulo, datos, formato = fmtNum, max = 10, vacio = 'Sin datos.', onClick }: { titulo: string; datos: Dato[]; formato?: (v: number) => string; max?: number; vacio?: string; onClick?: (d: Dato) => void }) {
  const l = [...datos].filter(d => d.valor > 0).sort((a, b) => b.valor - a.valor)
  const vis = l.slice(0, max), resto = l.slice(max).reduce((t, d) => t + d.valor, 0)
  const tope = Math.max(1, ...vis.map(d => d.valor))
  const total = l.reduce((t, d) => t + d.valor, 0)
  return (
    <div className="tarjeta min-w-0 p-4">
      <p className="mb-3 text-sm font-semibold">{titulo}</p>
      {vis.length === 0 ? <p className="text-sm text-stone-500">{vacio}</p> : (
        <ul className="space-y-2">
          {vis.map(d => (
            <li key={d.etiqueta} className={onClick ? 'cursor-pointer' : ''} onClick={() => onClick?.(d)} title={d.nota}>
              <div className="mb-0.5 flex justify-between gap-2 text-xs"><span className="min-w-0 truncate">{d.etiqueta}</span><span className="cifra shrink-0 text-stone-500">{formato(d.valor)} · {Math.round((d.valor / total) * 100)}%</span></div>
              <div className="h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-marca" style={{ width: `${(d.valor / tope) * 100}%` }} /></div>
            </li>
          ))}
          {resto > 0 && <li className="text-xs text-stone-500">Otros: {formato(resto)}</li>}
        </ul>
      )}
    </div>
  )
}

/** Columnas verticales (ej. por mes), en el orden recibido. */
export function Columnas({ titulo, datos, formato = fmtNum, nota }: { titulo: string; datos: Dato[]; formato?: (v: number) => string; nota?: string }) {
  const tope = Math.max(1, ...datos.map(d => d.valor))
  return (
    <div className="tarjeta min-w-0 p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><p className="text-sm font-semibold">{titulo}</p>{nota && <p className="text-xs text-stone-500">{nota}</p>}</div>
      {datos.every(d => !d.valor) ? <p className="text-sm text-stone-500">Sin datos en el periodo.</p> : (
        <div className="flex h-40 items-end gap-1">
          {datos.map(d => (
            <div key={d.etiqueta} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.etiqueta}: ${formato(d.valor)}`}>
              <span className="cifra hidden text-[10px] text-stone-500 sm:block">{d.valor ? formato(d.valor) : ''}</span>
              <div className="w-full max-w-8 rounded-t bg-marca/70" style={{ height: `${Math.max(d.valor ? 3 : 0, (d.valor / tope) * 100)}%` }} />
              <span className="truncate text-[10px] text-stone-500">{d.etiqueta}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Tarjeta con una cifra grande. */
export function Cifra({ titulo, valor, nota, tono }: { titulo: string; valor: string; nota?: string; tono?: 'rojo' | 'ambar' | 'verde' }) {
  const c = tono === 'rojo' ? 'text-red-700' : tono === 'ambar' ? 'text-amber-600' : tono === 'verde' ? 'text-emerald-600' : ''
  return <div className="tarjeta p-4"><p className="text-xs uppercase tracking-wider text-stone-500">{titulo}</p><p className={`cifra mt-1 text-2xl font-semibold ${c}`}>{valor}</p>{nota && <p className="text-xs text-stone-500">{nota}</p>}</div>
}

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
/** Suma por mes de los últimos `n` meses (hasta el actual). */
export function porMes<T>(filas: T[], fecha: (f: T) => string | null | undefined, valor: (f: T) => number = () => 1, n = 12): Dato[] {
  const hoy = new Date(), out: Dato[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() - i, 1)
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    out.push({ etiqueta: `${MESES[d.getMonth()]}${d.getMonth() === 0 || i === n - 1 ? ` ${String(d.getFullYear()).slice(2)}` : ''}`, valor: filas.filter(f => (fecha(f) ?? '').startsWith(k)).reduce((t, f) => t + valor(f), 0), nota: k })
  }
  return out
}
/** Agrupa y suma. */
export function agrupar<T>(filas: T[], clave: (f: T) => string, valor: (f: T) => number = () => 1): Dato[] {
  const m = new Map<string, number>()
  for (const f of filas) m.set(clave(f), (m.get(clave(f)) ?? 0) + valor(f))
  return [...m].map(([etiqueta, v]) => ({ etiqueta, valor: v }))
}

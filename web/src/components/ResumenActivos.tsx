import { useEffect, useState } from 'react'
import { ESTATUS, type Estatus } from '../lib/supabase'
import { BarrasH, Columnas, Cifra, porMes, agrupar, fmtPesos } from './Graficas'
import { Cargando } from './ui'

type R = { id: string; categoria: string; estatus: Estatus; empresa: string; fecha_alta: string | null; ultimo_uso: string | null; valor_referencia: number | null; numero_economico: string | null }

/** Gráficas de los activos que cumplen los filtros de la lista. */
export function ResumenActivos({ cargar, filtros }: { cargar: () => PromiseLike<{ data: unknown; error: unknown }>; filtros: string }) {
  const [l, setL] = useState<R[] | null>(null)
  useEffect(() => { setL(null); cargar().then(({ data }) => setL((data as R[]) ?? [])) }, [cargar])
  if (!l) return <div className="border-b border-stone-200 p-4"><Cargando /></div>
  const dias = (v: string | null) => v ? (Date.now() - new Date(v).getTime()) / 864e5 : Infinity
  const uso = [
    { etiqueta: 'Últimos 30 días', valor: l.filter(r => dias(r.ultimo_uso) <= 30).length },
    { etiqueta: '1 a 3 meses', valor: l.filter(r => dias(r.ultimo_uso) > 30 && dias(r.ultimo_uso) <= 90).length },
    { etiqueta: '3 a 6 meses', valor: l.filter(r => dias(r.ultimo_uso) > 90 && dias(r.ultimo_uso) <= 180).length },
    { etiqueta: '6 meses a 1 año', valor: l.filter(r => dias(r.ultimo_uso) > 180 && dias(r.ultimo_uso) <= 365).length },
    { etiqueta: 'Más de 1 año', valor: l.filter(r => r.ultimo_uso && dias(r.ultimo_uso) > 365).length },
    { etiqueta: 'Sin uso registrado', valor: l.filter(r => !r.ultimo_uso).length },
  ]
  const valor = l.reduce((t, r) => t + Number(r.valor_referencia ?? 0), 0)
  return (
    <div className="space-y-3 border-b border-stone-200 bg-stone-50/50 p-3">
      <p className="text-xs text-stone-500">Gráficas de {l.length.toLocaleString('es-MX')} activo(s){filtros ? ` · ${filtros}` : ''}.</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Cifra titulo="Activos" valor={l.length.toLocaleString('es-MX')} />
        <Cifra titulo="Valor de referencia" valor={fmtPesos(valor)} nota={`${l.filter(r => r.valor_referencia).length} con valor`} />
        <Cifra titulo="Sin usar en 90 días" valor={String(l.filter(r => dias(r.ultimo_uso) > 90).length)} tono="ambar" />
        <Cifra titulo="Sin No. económico" valor={String(l.filter(r => !r.numero_economico).length)} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Columnas titulo="Altas por mes" nota="últimos 12 meses" datos={porMes(l, r => r.fecha_alta)} />
        <BarrasH titulo="Último uso" datos={uso} max={6} />
        <BarrasH titulo="Por tipo" datos={agrupar(l, r => r.categoria)} />
        <BarrasH titulo="Por estatus" datos={agrupar(l, r => ESTATUS[r.estatus]?.texto ?? r.estatus)} />
        <BarrasH titulo="Por empresa" datos={agrupar(l, r => r.empresa)} />
        <BarrasH titulo="Valor por tipo" datos={agrupar(l, r => r.categoria, r => Number(r.valor_referencia ?? 0))} formato={fmtPesos} />
      </div>
    </div>
  )
}

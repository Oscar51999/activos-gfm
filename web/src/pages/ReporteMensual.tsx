import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Printer, Mail, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Cargando, Aviso } from '../components/ui'

type R = {
  desde: string; hasta: string; generado: string
  empresas: { empresa: string; total: number; asignados: number; disponibles: number; mantenimiento: number; valor: number | null }[]
  altas: number; altas_lista: { codigo: string; descripcion: string }[]; bajas: number; bajas_lista: { codigo: string; descripcion: string; motivo: string }[]
  resguardos: { asignaciones: number; devoluciones: number; traspasos: number; sin_firma: number }
  vehiculos: { total: number; costo: number; combustible: number; servicios: number; multas: number; km: number; litros: number
    top: { codigo: string; vehiculo: string; placa: string | null; costo: number; costo_km: number | null }[]; servicio_vencido: number; servicio_proximo: number; sin_documentos: number }
  documentos: { vencidos: number; por_vencer: number }; multas: { n: number; monto: number; pendientes: number }; reportes_abiertos: number
}
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const pesos = (n: number | null | undefined) => '$' + Number(n ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 0 })
const num = (n: number | null | undefined) => Number(n ?? 0).toLocaleString('es-MX', { maximumFractionDigits: 0 })
const mesAnterior = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

/** Reporte mensual para Dirección: se manda solo por correo el día 1 y aquí se puede imprimir o guardar en PDF. */
export default function ReporteMensual() {
  const { esAdmin } = useAuth()
  const [sp, setSp] = useSearchParams()
  const mes = /^\d{4}-\d{2}$/.test(sp.get('mes') ?? '') ? sp.get('mes')! : mesAnterior()
  const [y, m] = mes.split('-').map(Number)
  const desde = `${mes}-01`, hasta = new Date(y, m, 0).toISOString().slice(0, 10)
  const [r, setR] = useState<R | null>(null)
  const [error, setError] = useState(''); const [aviso, setAviso] = useState('')
  useEffect(() => {
    setR(null); setError('')
    supabase.rpc('reporte_mensual', { p_desde: desde, p_hasta: hasta }).then(({ data, error }) => { if (error) setError(mensajeError(error)); else setR(data as R) })
  }, [desde, hasta])
  const mover = (k: number) => { const d = new Date(y, m - 1 + k, 1); setSp({ mes: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }, { replace: true }) }
  const tot = useMemo(() => r ? r.empresas.reduce((s, e) => ({ total: s.total + e.total, asig: s.asig + e.asignados, disp: s.disp + e.disponibles, mant: s.mant + e.mantenimiento, valor: s.valor + (e.valor ?? 0) }), { total: 0, asig: 0, disp: 0, mant: 0, valor: 0 }) : null, [r])
  async function enviar() {
    setAviso('')
    const { data, error } = await supabase.rpc('enviar_reporte_mensual_ahora')
    setAviso(error ? mensajeError(error) : `Enviado a ${data} administrador(es) (reporte del mes pasado).`)
  }

  const K = ({ t, v, s, alerta }: { t: string; v: string; s?: string; alerta?: boolean }) => (
    <div className="rounded-lg border border-stone-300 p-3"><p className="text-[10px] uppercase tracking-wider text-stone-500">{t}</p><p className={`text-xl font-semibold tabular-nums ${alerta ? 'text-red-700' : ''}`}>{v}</p>{s && <p className="text-[11px] text-stone-500">{s}</p>}</div>
  )
  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button className="btn-sec !px-2" onClick={() => mover(-1)} aria-label="Mes anterior"><ChevronLeft size={16} /></button>
          <input type="month" className="campo w-auto" value={mes} onChange={e => e.target.value && setSp({ mes: e.target.value }, { replace: true })} />
          <button className="btn-sec !px-2" onClick={() => mover(1)} aria-label="Mes siguiente"><ChevronRight size={16} /></button>
        </div>
        <div className="flex flex-wrap gap-2">
          {esAdmin && <button className="btn-sec" onClick={enviar}><Mail size={16} />Enviar el del mes pasado por correo</button>}
          <button className="btn-primario" onClick={() => window.print()}><Printer size={16} />Imprimir / PDF</button>
        </div>
      </div>
      {aviso && <div className="no-print mb-4"><Aviso tipo="info">{aviso}</Aviso></div>}
      {error && <Aviso>{error}</Aviso>}
      {!r && !error ? <Cargando /> : r && tot && (
        <article className="papel tarjeta mx-auto max-w-4xl bg-white p-8 text-[13px] leading-relaxed print:border-0 print:p-0">
          <header className="mb-6 flex items-end justify-between border-b-2 border-tinta pb-3">
            <div><p className="text-xs uppercase tracking-[.2em] text-stone-500">Departamento de TICS · Grupo Firme</p><h1 className="text-2xl font-semibold">Reporte mensual de activos</h1></div>
            <p className="text-right text-sm font-medium capitalize">{MESES[m - 1]} {y}<span className="block text-[11px] font-normal normal-case text-stone-500">Generado {new Date(r.generado).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</span></p>
          </header>

          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider">Activos</h2>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <K t="Total" v={num(tot.total)} /><K t="Asignados" v={num(tot.asig)} /><K t="En almacén" v={num(tot.disp)} /><K t="Altas del mes" v={num(r.altas)} /><K t="Bajas del mes" v={num(r.bajas)} />
          </div>
          <table className="mb-6 w-full text-xs"><thead><tr className="border-b border-stone-300 text-left text-[10px] uppercase tracking-wider text-stone-500"><th className="py-1">Empresa</th><th className="text-right">Activos</th><th className="text-right">Asignados</th><th className="text-right">Almacén</th><th className="text-right">Mantenimiento</th><th className="text-right">Valor de referencia</th></tr></thead>
            <tbody>{r.empresas.map(e => <tr key={e.empresa} className="border-b border-stone-200"><td className="py-1">{e.empresa}</td><td className="text-right tabular-nums">{num(e.total)}</td><td className="text-right tabular-nums">{num(e.asignados)}</td><td className="text-right tabular-nums">{num(e.disponibles)}</td><td className="text-right tabular-nums">{num(e.mantenimiento)}</td><td className="text-right tabular-nums">{e.valor ? pesos(e.valor) : '—'}</td></tr>)}</tbody></table>

          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider">Vehículos ({num(r.vehiculos.total)})</h2>
          <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <K t="Costo del mes" v={pesos(r.vehiculos.costo)} s={`Combustible ${pesos(r.vehiculos.combustible)} · Servicios ${pesos(r.vehiculos.servicios)}`} />
            <K t="Multas y siniestros" v={pesos(r.vehiculos.multas)} s={`${r.multas.n} en el mes · ${r.multas.pendientes} sin cerrar`} alerta={r.multas.pendientes > 0} />
            <K t="Km recorridos" v={num(r.vehiculos.km)} s={`${num(r.vehiculos.litros)} litros`} />
            <K t="Servicio vencido" v={num(r.vehiculos.servicio_vencido)} s={`${r.vehiculos.servicio_proximo} próximos · ${r.vehiculos.sin_documentos} sin documentos completos`} alerta={r.vehiculos.servicio_vencido > 0} />
          </div>
          {r.vehiculos.top.length > 0 && <table className="mb-6 w-full text-xs"><thead><tr className="border-b border-stone-300 text-left text-[10px] uppercase tracking-wider text-stone-500"><th className="py-1">Más caros del mes</th><th>Placa</th><th className="text-right">Costo</th><th className="text-right">$/km</th></tr></thead>
            <tbody>{r.vehiculos.top.map(t => <tr key={t.codigo} className="border-b border-stone-200"><td className="py-1"><span className="font-mono">{t.codigo}</span> {t.vehiculo}</td><td>{t.placa ?? '—'}</td><td className="text-right tabular-nums">{pesos(t.costo)}</td><td className="text-right tabular-nums">{t.costo_km != null ? '$' + t.costo_km.toFixed(2) : '—'}</td></tr>)}</tbody></table>}

          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider">Control</h2>
          <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <K t="Documentos vencidos" v={num(r.documentos.vencidos)} s={`${r.documentos.por_vencer} vencen en 30 días`} alerta={r.documentos.vencidos > 0} />
            <K t="Resguardos del mes" v={num(r.resguardos.asignaciones + r.resguardos.devoluciones + r.resguardos.traspasos)} s={`${r.resguardos.asignaciones} entregas · ${r.resguardos.devoluciones} devoluciones · ${r.resguardos.traspasos} traspasos`} />
            <K t="Firmas pendientes" v={num(r.resguardos.sin_firma)} s="resguardos sin las dos firmas" alerta={r.resguardos.sin_firma > 0} />
            <K t="Reportes de falla abiertos" v={num(r.reportes_abiertos)} />
          </div>

          {(r.altas_lista.length > 0 || r.bajas_lista.length > 0) && (
            <div className="grid gap-6 sm:grid-cols-2">
              <div><h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-stone-500">Altas del mes{r.altas > r.altas_lista.length ? ` (primeras ${r.altas_lista.length} de ${r.altas})` : ''}</h3>
                <ul className="space-y-0.5 text-xs">{r.altas_lista.map(a => <li key={a.codigo}><span className="font-mono">{a.codigo}</span> · {a.descripcion}</li>)}{!r.altas_lista.length && <li className="text-stone-400">Ninguna</li>}</ul></div>
              <div><h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-stone-500">Bajas del mes</h3>
                <ul className="space-y-0.5 text-xs">{r.bajas_lista.map(a => <li key={a.codigo}><span className="font-mono">{a.codigo}</span> · {a.descripcion} <span className="text-stone-500">({a.motivo.replace('_', ' ')})</span></li>)}{!r.bajas_lista.length && <li className="text-stone-400">Ninguna</li>}</ul></div>
            </div>
          )}
          <p className="mt-8 border-t border-stone-300 pt-2 text-[10px] text-stone-500">Se envía por correo a los administradores el día 1 de cada mes. Detalle en el ERP: <Link to="/costo-vehiculos" className="underline">costo por vehículo</Link>, <Link to="/vigencias" className="underline">vigencias</Link>, <Link to="/multas" className="underline">multas</Link>.</p>
        </article>
      )}
    </div>
  )
}

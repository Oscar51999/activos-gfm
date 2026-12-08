import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search, Check, X, AlertTriangle, FileSignature, UploadCloud } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { Encabezado, Cargando, Vacio, Aviso } from '../components/ui'
import { TIPOS_DOC, BASICOS_VEHICULO } from '../components/Documentos'

type F = { activo_id: string; codigo: string; numero_economico: string | null; descripcion: string; placa: string | null; empresa: string; responsable: string | null; faltan: string[]; vencidos: string[] }

/** Documentos de vehículos: qué le falta a cada unidad (factura, póliza, tarjeta de circulación, revista vehicular, tenencia). */
export default function DocumentosVehiculos() {
  const nav = useNavigate()
  const [l, setL] = useState<F[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [solo, setSolo] = useState(true)
  const [tipo, setTipo] = useState('')

  useEffect(() => {
    supabase.rpc('vehiculos_documentos_faltantes').then(({ data, error }) => { if (error) setError(mensajeError(error)); setL((data as F[]) ?? []) })
  }, [])

  const tipos = useMemo(() => {
    const s = new Set(BASICOS_VEHICULO); (l ?? []).forEach(f => f.faltan.forEach(t => s.add(t))); return [...s]
  }, [l])
  const vis = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (l ?? []).filter(f => (!solo || f.faltan.length > 0) && (!tipo || f.faltan.includes(tipo))
      && (!t || [f.codigo, f.numero_economico, f.descripcion, f.placa, f.responsable, f.empresa].some(x => x?.toLowerCase().includes(t))))
  }, [l, q, solo, tipo])
  const conFaltantes = (l ?? []).filter(f => f.faltan.length > 0).length

  return (
    <div>
      <Encabezado titulo="Documentos de vehículos" sub="Lo que le falta registrar a cada unidad. Un documento vencido también cuenta como faltante."
        acciones={<Link to="/carga-documentos" className="btn-primario"><UploadCloud size={16} />Carga masiva</Link>} />
      {error && <div className="mb-4"><Aviso>{error}</Aviso></div>}
      {!l ? <Cargando /> : l.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin vehículos" texto="No hay vehículos activos en tus empresas." /></div> : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <div className="tarjeta p-4"><p className="text-xs uppercase tracking-wider text-stone-500">Vehículos</p><p className="cifra text-3xl font-semibold">{l.length}</p></div>
            <div className="tarjeta p-4"><p className="text-xs uppercase tracking-wider text-stone-500">Con documentos pendientes</p><p className="cifra text-3xl font-semibold text-amber-600">{conFaltantes}</p></div>
            <div className="tarjeta p-4"><p className="text-xs uppercase tracking-wider text-stone-500">Expediente completo</p><p className="cifra text-3xl font-semibold text-emerald-600">{l.length - conFaltantes}</p></div>
          </div>
          <div className="tarjeta overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 p-3">
              <label className="relative min-w-0 flex-1 basis-60"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
                <input className="campo !pl-9" placeholder="Código, No. económico, placa, responsable…" value={q} onChange={e => setQ(e.target.value)} /></label>
              <select className="campo w-auto" value={tipo} onChange={e => setTipo(e.target.value)}>
                <option value="">Cualquier documento</option>{tipos.map(t => <option key={t} value={t}>Le falta: {TIPOS_DOC[t]?.texto ?? t}</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm text-stone-600"><input type="checkbox" checked={solo} onChange={e => setSolo(e.target.checked)} />Solo con pendientes</label>
            </div>
            {vis.length === 0 ? <Vacio titulo="Nada pendiente" texto="Con estos filtros todos los vehículos tienen su expediente completo." /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
                    <tr><th className="px-4 py-2.5 font-medium">Vehículo</th><th className="px-4 py-2.5 font-medium">Responsable</th>
                      {tipos.map(t => <th key={t} className="px-2 py-2.5 text-center font-medium">{TIPOS_DOC[t]?.texto.replace(' (comprobante)', '') ?? t}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {vis.map(f => (
                      <tr key={f.activo_id} className="cursor-pointer hover:bg-stone-50" onClick={() => nav(`/activos/${f.activo_id}?docs=1`)}>
                        <td className="px-4 py-2.5"><p className="font-medium">{f.descripcion}</p>
                          <p className="font-mono text-xs text-stone-500">{[f.codigo, f.numero_economico && `No. ${f.numero_economico}`, f.placa].filter(Boolean).join(' · ')} · {f.empresa}</p></td>
                        <td className="px-4 py-2.5 text-xs">{f.responsable ?? '—'}</td>
                        {tipos.map(t => {
                          const venc = f.vencidos.includes(t), falta = f.faltan.includes(t)
                          return <td key={t} className="px-2 py-2.5 text-center">{venc ? <span title="Vencido" className="inline-flex text-red-600"><AlertTriangle size={16} /></span>
                            : falta ? <span title="Falta" className="inline-flex text-amber-600"><X size={16} /></span> : <span title="Registrado" className="inline-flex text-emerald-600"><Check size={16} /></span>}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="flex items-center gap-4 border-t border-stone-200 px-4 py-2 text-[11px] text-stone-500">
              <span className="inline-flex items-center gap-1"><Check size={12} className="text-emerald-600" />Registrado</span>
              <span className="inline-flex items-center gap-1"><X size={12} className="text-amber-600" />Falta</span>
              <span className="inline-flex items-center gap-1"><AlertTriangle size={12} className="text-red-600" />Vencido</span>
              <span className="ml-auto inline-flex items-center gap-1"><FileSignature size={12} />Toca un vehículo para subir sus documentos · <Link to="/vigencias" className="text-marca hover:underline">Ver vigencias</Link></span>
            </p>
          </div>
        </>
      )}
    </div>
  )
}

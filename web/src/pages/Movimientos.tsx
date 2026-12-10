import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Plus, Search, PenLine } from 'lucide-react'
import { Firmas } from '../components/Firmas'
import { supabase, mensajeError, TIPOS_MOV, type TipoMov } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLista, useRecordado } from '../lib/hooks'
import { Encabezado, Cargando, Vacio, Aviso } from '../components/ui'

type Mov = { id: string; folio: string; tipo: TipoMov; fecha: string; empresa: string; a_empleado: string | null; a_ubicacion: string | null
  recibe_nombre: string | null; entrega_nombre: string | null; firmado: boolean; num_activos: number; firma_recibe_ok?: boolean; firma_entrega_ok?: boolean; firmado_ambas?: boolean; cancelado?: boolean }


export function TipoBadge({ tipo }: { tipo: TipoMov }) {
  const t = TIPOS_MOV[tipo]
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${t.clase}`}>{t.texto}</span>
}

export default function Movimientos() {
  const { puedeResguardar } = useAuth()
  const nav = useNavigate()
  const empresas = useLista('empresas')
  const [filas, setFilas] = useState<Mov[] | null>(null)
  const [q, setQ] = useRecordado('resguardos-q', '')
  const [tipo, setTipo] = useRecordado('resguardos-tipo', '')
  const [empresa, setEmpresa] = useRecordado('resguardos-empresa', '')
  const [firma, setFirma] = useRecordado('resguardos-firma', '')
  const [error, setError] = useState('')

  useEffect(() => {
    const h = setTimeout(async () => {
      let qy = supabase.from('v_movimientos').select('*').order('fecha', { ascending: false }).limit(200)
      if (tipo) qy = qy.eq('tipo', tipo)
      if (empresa) qy = qy.eq('empresa_id', empresa)
      if (firma === 'ambas') qy = qy.eq('firmado_ambas', true)
      if (firma === 'falta') qy = qy.eq('firmado_ambas', false).eq('cancelado', false)
      if (firma === 'recibe') qy = qy.eq('firma_recibe_ok', false).eq('cancelado', false)
      if (firma === 'entrega') qy = qy.eq('firma_entrega_ok', false).eq('cancelado', false)
      const t = q.replace(/[%,()"]/g, ' ').trim()
      if (t) {
        // también por el activo: No. económico, código, serie o placa
        const { data: ac } = await supabase.from('v_activos').select('id').or(`numero_economico.ilike.%${t}%,codigo.ilike.%${t}%,serie.ilike.%${t}%,placa.ilike.%${t}%`).limit(200)
        const ids = ((ac as { id: string }[]) ?? []).map(x => x.id)
        const { data: mv } = ids.length ? await supabase.from('movimiento_activos').select('movimiento_id').in('activo_id', ids).limit(500) : { data: [] }
        const movs = [...new Set(((mv as { movimiento_id: string }[]) ?? []).map(x => x.movimiento_id))]
        qy = qy.or(`folio.ilike.%${t}%,a_empleado.ilike.%${t}%,recibe_nombre.ilike.%${t}%,entrega_nombre.ilike.%${t}%,a_ubicacion.ilike.%${t}%${movs.length ? `,id.in.(${movs.join(',')})` : ''}`)
      }
      const { data, error } = await qy
      if (error) setError(mensajeError(error))
      setFilas((data as Mov[]) ?? [])
    }, 250)
    return () => clearTimeout(h)
  }, [q, tipo, empresa, firma])

  return (
    <div>
      <Encabezado titulo="Resguardos" sub="Asignaciones, devoluciones y traspasos con su carta responsiva."
        acciones={puedeResguardar && <Link className="btn-primario" to="/resguardos/nuevo"><Plus size={16} />Nuevo movimiento</Link>} />
      <div className="tarjeta">
        <div className="grid gap-3 border-b border-stone-200 p-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input className="campo pl-9" placeholder="Folio, empleado, ubicación, No. económico…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <select className="campo" value={tipo} onChange={e => setTipo(e.target.value)}>
            <option value="">Todos los tipos</option>{Object.entries(TIPOS_MOV).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
          </select>
          <select className="campo" value={empresa} onChange={e => setEmpresa(e.target.value)}>
            <option value="">Todas las empresas</option>{empresas.items.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}
          </select>
          <select className="campo" value={firma} onChange={e => setFirma(e.target.value)}>
            <option value="">Todas las firmas</option><option value="ambas">Firmados por ambas partes</option><option value="falta">Falta alguna firma</option>
            <option value="recibe">Falta firma de quien recibe</option><option value="entrega">Falta firma de quien entrega</option>
          </select>
        </div>
        {error && <div className="p-3"><Aviso>{error}</Aviso></div>}
        {!filas ? <div className="px-4"><Cargando /></div> : filas.length === 0 ? (
          <Vacio titulo="Sin movimientos" texto="Aquí aparecerá cada entrega, devolución o traspaso de activos."
            accion={puedeResguardar && <Link className="btn-sec" to="/resguardos/nuevo"><Plus size={16} />Registrar el primero</Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
                <tr><th className="px-4 py-2.5 font-medium">Folio</th><th className="px-4 py-2.5 font-medium">Fecha</th><th className="px-4 py-2.5 font-medium">Tipo</th>
                  <th className="px-4 py-2.5 font-medium">Entrega → Recibe</th><th className="px-4 py-2.5 font-medium">Destino</th><th className="px-4 py-2.5 text-right font-medium">Activos</th><th className="px-4 py-2.5 font-medium">Firmas</th></tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filas.map(m => (
                  <tr key={m.id} className="cursor-pointer hover:bg-stone-50" onClick={() => nav(`/resguardos/${m.id}`)}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">{m.folio}</td>
                    <td className="whitespace-nowrap px-4 py-2.5">{new Date(m.fecha).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                    <td className="px-4 py-2.5"><TipoBadge tipo={m.tipo} /></td>
                    <td className="px-4 py-2.5">{m.entrega_nombre ?? '—'} <span className="text-stone-400">→</span> {m.recibe_nombre ?? m.a_empleado ?? '—'}</td>
                    <td className="px-4 py-2.5"><p>{m.a_ubicacion ?? '—'}</p><p className="text-xs text-stone-500">{m.empresa}</p></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{m.num_activos}</td>
                    <td className="px-4 py-2.5">{m.firma_recibe_ok === undefined ? (m.firmado ? <span className="text-emerald-700">Firmado</span> : <span className="inline-flex items-center gap-1 text-amber-700"><PenLine size={13} />Pendiente</span>) : <Firmas m={m} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

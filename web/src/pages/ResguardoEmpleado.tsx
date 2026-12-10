import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Printer, Undo2, PenLine, Upload, FileText, CheckCircle2, History, AlertTriangle } from 'lucide-react'
import { supabase, mensajeError, BUCKET } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { nombreEmpleado, moneda } from '../lib/hooks'
import { urlFirmada } from '../lib/fotos'
import { Cargando, Aviso, Vacio, Modal, Campo, Regreso } from '../components/ui'
import FirmaPad, { type FirmaPadRef } from '../components/FirmaPad'
import type { ActivoFila } from './Activos'
import { LogoFirme } from '../components/Logo'

type Emp = { id: string; nombres: string; apellidos: string | null; puesto: string | null; codigo: string | null; empresa_id: string; empresas: { nombre: string; razon_social: string | null } | null }
type Linea = { id: string; codigo: string; descripcion: string; marca: string | null; modelo: string | null; serie: string | null; numero_economico: string | null; ubicacion: string | null; empresa: string | null; valor: number | null; moneda?: string }
type Kit = { id: string; folio: string; created_at: string; activos: Linea[]; firma_recibe: string | null; firma_entrega: string | null; entrega_nombre: string | null; documento: string | null }

const aLinea = (a: ActivoFila & { valor_referencia?: number | null }): Linea => ({
  id: a.id, codigo: a.codigo, descripcion: a.descripcion, marca: a.marca ?? null, modelo: a.modelo ?? null, serie: a.serie ?? null,
  numero_economico: a.numero_economico ?? null, ubicacion: a.ubicacion ?? null, empresa: a.empresa ?? null, valor: a.valor_referencia ?? null,
})
const fechaLarga = (d: string | Date) => new Date(d).toLocaleDateString('es-MX', { dateStyle: 'long' })

/**
 * Resguardo general del empleado: TODOS los activos que tiene hoy, en una sola carta para firmar junta.
 * Se firma en pantalla (ambas partes) o se imprime/guarda en PDF; cada firma queda guardada con folio RG-.
 */
export default function ResguardoEmpleado() {
  const { id } = useParams()
  const [sp, setSp] = useSearchParams()
  const { puedeResguardar, perfil } = useAuth()
  const [emp, setEmp] = useState<Emp | null>(null)
  const [activos, setActivos] = useState<Linea[] | null>(null)
  const [kits, setKits] = useState<Kit[]>([])
  const [firmas, setFirmas] = useState<{ recibe?: string; entrega?: string }>({})
  const [firmando, setFirmando] = useState(false)
  const [entregaNombre, setEntregaNombre] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const padRecibe = useRef<FirmaPadRef>(null)
  const padEntrega = useRef<FirmaPadRef>(null)

  async function cargar() {
    const [re, ra, rk] = await Promise.all([
      supabase.from('empleados').select('id,nombres,apellidos,puesto,codigo,empresa_id,empresas(nombre,razon_social)').eq('id', id!).single(),
      supabase.from('v_activos').select('*').eq('responsable_id', id!).neq('estatus', 'baja').order('codigo'),
      supabase.from('resguardos_generales').select('id,folio,created_at,activos,firma_recibe,firma_entrega,entrega_nombre,documento').eq('empleado_id', id!).order('created_at', { ascending: false }),
    ])
    if (re.error) setError(mensajeError(re.error))
    setEmp(re.data as unknown as Emp)
    const ls = ((ra.data as never[]) ?? []).map(aLinea)
    if (ls.length) {
      const { data: md } = await supabase.from('activos').select('id,moneda').in('id', ls.map(l => l.id))
      const m = new Map(((md as { id: string; moneda: string }[]) ?? []).map(x => [x.id, x.moneda]))
      ls.forEach(l => { l.moneda = m.get(l.id) ?? 'MXN' })
    }
    setActivos(ls)
    setKits((rk.data as unknown as Kit[]) ?? [])
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar() }, [id])

  const kitId = sp.get('rg')
  const kit = kitId ? kits.find(k => k.id === kitId) ?? null : null
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const f: { recibe?: string; entrega?: string } = {}
      if (kit?.firma_recibe) f.recibe = await urlFirmada(kit.firma_recibe)
      if (kit?.firma_entrega) f.entrega = await urlFirmada(kit.firma_entrega)
      if (vivo) setFirmas(f)
    })()
    return () => { vivo = false }
  }, [kit?.id, kit?.firma_recibe, kit?.firma_entrega])

  async function firmar() {
    if (!emp || !activos?.length) return
    setError('')
    if (padRecibe.current?.vacio()) { setError(`Falta la firma de ${nombreEmpleado(emp)}.`); return }
    setGuardando(true)
    const nuevo = crypto.randomUUID()
    const datos: Record<string, unknown> = { id: nuevo, empresa_id: emp.empresa_id, empleado_id: emp.id, activos, entrega_nombre: entregaNombre.trim() || perfil?.nombre || null }
    for (const [k, pad] of [['firma_recibe', padRecibe], ['firma_entrega', padEntrega]] as const) {
      const b = await pad.current?.blob()
      if (!b) continue
      const path = `${emp.empresa_id}/movimientos/generales/${nuevo}/${k}.png`
      const up = await supabase.storage.from(BUCKET).upload(path, b, { contentType: 'image/png' })
      if (up.error) { setError(mensajeError(up.error)); setGuardando(false); return }
      datos[k] = path
    }
    const r = await supabase.from('resguardos_generales').insert(datos)
    setGuardando(false)
    if (r.error) { setError(mensajeError(r.error)); return }
    setFirmando(false)
    await cargar()
    setSp({ rg: nuevo })
  }

  async function subirCarta(f: File | undefined) {
    if (!f || !kit || !emp) return
    const ext = f.name.split('.').pop()?.toLowerCase() ?? 'pdf'
    const path = `${emp.empresa_id}/movimientos/generales/${kit.id}/carta-firmada-${Date.now()}.${ext}`
    const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type })
    if (up.error) { setError(mensajeError(up.error)); return }
    const r = await supabase.from('resguardos_generales').update({ documento: path }).eq('id', kit.id)
    if (r.error) { setError(mensajeError(r.error)); return }
    cargar()
  }

  if (error && !emp) return <Aviso>{error}</Aviso>
  if (!emp || !activos) return <Cargando />
  const nombre = nombreEmpleado(emp)
  const lineas = kit ? kit.activos : activos
  const empresas = [...new Set(lineas.map(a => a.empresa).filter(Boolean))] as string[]
  const empresaEmp = emp.empresas?.razon_social || emp.empresas?.nombre || ''
  const varias = empresas.length > 1
  const totalMx = lineas.filter(a => (a.moneda ?? 'MXN') !== 'USD').reduce((s, a) => s + (a.valor ?? 0), 0)
  const totalUs = lineas.filter(a => a.moneda === 'USD').reduce((s, a) => s + (a.valor ?? 0), 0)
  const total = [totalMx ? moneda(totalMx) : '', totalUs ? moneda(totalUs, 'USD') : ''].filter(Boolean).join(' + ')
  const fecha = kit ? kit.created_at : new Date()
  const ultimo = kits[0]
  const cambio = ultimo && (ultimo.activos.length !== activos.length || ultimo.activos.some(a => !activos.find(x => x.id === a.id)))

  return (
    <div>
      <div className="no-print mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Regreso to={`/empleados/${emp.id}`} className="mb-2 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-tinta">{nombre}</Regreso>
          <h1 className="text-2xl font-semibold">Resguardo general · {nombre}</h1>
          <p className="text-sm text-stone-500">{kit ? `${kit.folio} · firmado el ${fechaLarga(kit.created_at)} · ${kit.activos.length} activo(s)` : `Todos los activos a su cargo hoy (${activos.length}) en una sola carta para firmar.`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {kit && <button className="btn-sec" onClick={() => setSp({})}>Ver lista de hoy</button>}
          {!kit && puedeResguardar && activos.length > 0 && <Link className="btn-sec" to={`/resguardos/nuevo?tipo=devolucion&activos=${activos.map(a => a.id).join(',')}`}><Undo2 size={16} />Devolver todo</Link>}
          {kit && puedeResguardar && <label className="btn-sec cursor-pointer"><Upload size={16} />{kit.documento ? 'Cambiar carta escaneada' : 'Subir carta firmada'}<input type="file" accept="application/pdf,image/*" className="hidden" onChange={e => subirCarta(e.target.files?.[0])} /></label>}
          {kit?.documento && <button className="btn-sec" onClick={async () => window.open(await urlFirmada(kit.documento!), '_blank')}><FileText size={16} />Carta escaneada</button>}
          {!kit && puedeResguardar && activos.length > 0 && <button className="btn-sec" onClick={() => { setError(''); setEntregaNombre(perfil?.nombre ?? ''); setFirmando(true) }}><PenLine size={16} />Firmar en pantalla</button>}
          <button className="btn-primario" onClick={() => window.print()} disabled={!lineas.length}><Printer size={16} />Imprimir o guardar PDF</button>
        </div>
      </div>

      {!kit && cambio && <p className="no-print mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800"><AlertTriangle size={16} />Sus activos cambiaron desde el último resguardo general firmado ({ultimo.folio}). Conviene firmar uno nuevo.</p>}
      {!kit && ultimo && !cambio && <p className="no-print mb-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700"><CheckCircle2 size={16} />Al día: la lista coincide con el resguardo general {ultimo.folio} firmado el {fechaLarga(ultimo.created_at)}.</p>}
      {error && <div className="no-print mb-4"><Aviso>{error}</Aviso></div>}

      {lineas.length === 0 ? <div className="tarjeta"><Vacio titulo="Sin activos a su cargo" texto="Este empleado no tiene activos asignados en este momento." /></div> : (
        <article className="papel tarjeta mx-auto max-w-4xl bg-white p-8 text-[13px] leading-relaxed print:max-w-none print:border-0 print:p-0">
          <header className="mb-6 flex items-start justify-between border-b-2 border-tinta pb-4">
            <div className="flex items-center gap-3">
              <LogoFirme className="h-9 w-auto text-black" />
              <div><p className="font-semibold">{varias ? 'Grupo Empresarial Firme' : empresas[0] || empresaEmp}</p><p className="text-xs text-stone-500">Departamento de TICS · Control de activos</p></div>
            </div>
            <div className="text-right text-xs"><p className="font-mono font-semibold">{kit?.folio ?? 'Resguardo general'}</p><p>{fechaLarga(fecha)}</p></div>
          </header>
          <h2 className="mb-4 text-center text-base font-semibold uppercase tracking-wide">Carta de resguardo general de activos</h2>
          <p className="mb-4">
            <b>{nombre}</b>{emp.puesto ? `, ${emp.puesto}` : ''}{emp.codigo ? ` (No. ${emp.codigo})` : ''}{empresaEmp ? `, colaborador(a) de ${empresaEmp},` : ''} reconoce tener bajo su resguardo
            los <b>{lineas.length} activos</b> {varias ? 'de las empresas del Grupo Empresarial Firme' : `de ${empresas[0] || empresaEmp}`} que se listan a continuación, y se compromete a cuidarlos,
            usarlos únicamente para sus funciones, reportar de inmediato cualquier daño, pérdida o robo, y devolverlos en buen estado cuando se le soliciten o al terminar su relación laboral.
            Esta carta reúne en un solo documento todos los activos a su cargo a la fecha.
          </p>
          <div className="mb-4 overflow-x-auto print:overflow-visible"><table className="w-full min-w-[620px] border-collapse text-xs print:min-w-0">
            <thead><tr className="border-y border-stone-400 bg-stone-50 text-left">
              <th className="px-2 py-1.5">#</th><th className="px-2 py-1.5">Código</th><th className="px-2 py-1.5">Descripción</th><th className="px-2 py-1.5">Serie / No. econ.</th>
              {varias && <th className="px-2 py-1.5">Empresa</th>}<th className="px-2 py-1.5">Ubicación</th>
            </tr></thead>
            <tbody>
              {lineas.map((a, i) => (
                <tr key={a.id} className="break-inside-avoid border-b border-stone-200">
                  <td className="px-2 py-1.5">{i + 1}</td><td className="whitespace-nowrap px-2 py-1.5 font-mono">{a.codigo}</td>
                  <td className="px-2 py-1.5">{a.descripcion}{a.marca ? <span className="text-stone-500"> · {[a.marca, a.modelo].filter(Boolean).join(' ')}</span> : null}</td>
                  <td className="px-2 py-1.5">{[a.serie, a.numero_economico].filter(Boolean).join(' / ') || '—'}</td>
                  {varias && <td className="px-2 py-1.5">{a.empresa ?? '—'}</td>}
                  <td className="px-2 py-1.5">{a.ubicacion ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="mb-10 text-xs text-stone-500">Total: {lineas.length} activo(s){total ? ` · valor de referencia ${total}` : ''}.</p>
          <div className="mt-10 grid grid-cols-2 gap-10 text-center break-inside-avoid">
            {[{ t: 'Entrega · Departamento de TICS', n: kit?.entrega_nombre ?? '', f: firmas.entrega }, { t: 'Recibe y se hace responsable', n: nombre, f: firmas.recibe }].map(x => (
              <div key={x.t}>
                <div className="flex h-20 items-end justify-center">{x.f ? <img src={x.f} alt={`Firma ${x.t}`} className="max-h-20" /> : null}</div>
                <div className="border-t border-tinta pt-1"><p className="font-medium">{x.n || ' '}</p><p className="text-xs text-stone-500">{x.t}</p></div>
              </div>
            ))}
          </div>
        </article>
      )}

      {kits.length > 0 && (
        <section className="no-print tarjeta mx-auto mt-6 max-w-4xl p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><History size={16} className="text-marca" />Resguardos generales firmados</h2>
          <ul className="divide-y divide-stone-100">
            {kits.map(k => (
              <li key={k.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="font-mono text-xs text-marca">{k.folio}</span>
                <span className="flex-1">{fechaLarga(k.created_at)} · {k.activos.length} activo(s){k.entrega_nombre ? ` · entregó ${k.entrega_nombre}` : ''}</span>
                <span className="text-xs text-stone-500">{k.firma_recibe ? 'Firmado en pantalla' : ''}{k.documento ? `${k.firma_recibe ? ' · ' : ''}Carta escaneada` : ''}</span>
                <button className="btn-sec !px-3 !py-1.5 text-xs" onClick={() => setSp({ rg: k.id })}>Ver</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {firmando && <Modal abierto titulo={`Firmar resguardo general · ${nombre}`} onCerrar={() => setFirmando(false)} ancho="max-w-2xl">
        <div className="space-y-4">
          <p className="text-sm text-stone-500">Se guarda la lista de los <b>{activos.length} activos</b> de hoy con las firmas, con un folio RG. Después puedes imprimirla o guardarla en PDF.</p>
          <FirmaPad ref={padRecibe} titulo="Firma de quien recibe" nombre={nombre} />
          <Campo label="Nombre de quien entrega"><input className="campo" value={entregaNombre} onChange={e => setEntregaNombre(e.target.value)} /></Campo>
          <FirmaPad ref={padEntrega} titulo="Firma de quien entrega (opcional)" nombre={entregaNombre} />
          {error && <Aviso>{error}</Aviso>}
          <div className="flex justify-end gap-2">
            <button className="btn-sec" onClick={() => setFirmando(false)}>Cancelar</button>
            <button className="btn-primario" disabled={guardando} onClick={firmar}><PenLine size={16} />{guardando ? 'Guardando…' : 'Guardar firmas'}</button>
          </div>
        </div>
      </Modal>}
    </div>
  )
}

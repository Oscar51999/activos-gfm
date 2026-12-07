import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, Nfc, UserRound, MapPin, Building2, ClipboardSignature, ShieldCheck, Car } from 'lucide-react'
import { supabase, type Estatus } from '../lib/supabase'
import { EstatusBadge, Cargando } from './ui'
import FotoActivo from './FotoActivo'

type V = { id: string; codigo: string; descripcion: string; serie: string | null; numero_economico: string | null; estatus: Estatus; empresa: string; categoria: string; categoria_id: string
  marca: string | null; modelo: string | null; ubicacion: string | null; responsable: string | null; responsable_puesto: string | null; placa: string | null
  foto_principal: string | null; modelo_foto: string | null; nfc_uid: string | null; rfid_epc: string | null; garantia_hasta: string | null; fecha_alta: string | null }
type Mov = { movimientos: { folio: string; tipo: string; fecha: string; recibe_nombre: string | null; cancelado: boolean } | null }
const fecha = (d?: string | null) => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : null

/** Todos los datos del activo al escanearlo (siempre al día: se leen del ERP en el momento). */
export default function FichaRapida({ id, onCerrar }: { id: string; onCerrar?: () => void }) {
  const [a, setA] = useState<V | null>(null)
  const [padre, setPadre] = useState<string | null>(null)
  const [mov, setMov] = useState<Mov['movimientos']>(null)
  const [extra, setExtra] = useState<{ nfc_grabado_at: string | null; notas: string | null } | null>(null)
  const [km, setKm] = useState<number | null>(null)

  useEffect(() => {
    setA(null); setMov(null); setPadre(null); setKm(null)
    supabase.from('v_activos').select('id,codigo,descripcion,serie,numero_economico,estatus,empresa,categoria,categoria_id,marca,modelo,ubicacion,responsable,responsable_puesto,placa,foto_principal,modelo_foto,nfc_uid,rfid_epc,garantia_hasta,fecha_alta')
      .eq('id', id).single().then(async ({ data }) => {
        const v = data as V | null; setA(v)
        if (v) {
          const { data: c } = await supabase.from('categorias').select('padre:padre_id(nombre)').eq('id', v.categoria_id).maybeSingle()
          setPadre((c as unknown as { padre: { nombre: string } | null } | null)?.padre?.nombre ?? null)
        }
      })
    supabase.from('activos').select('nfc_grabado_at,notas').eq('id', id).maybeSingle().then(({ data }) => setExtra(data as typeof extra))
    supabase.from('movimiento_activos').select('movimientos(folio,tipo,fecha,recibe_nombre,cancelado)').eq('activo_id', id).then(({ data }) => {
      const l = ((data as unknown as Mov[]) ?? []).map(x => x.movimientos).filter(m => m && !m.cancelado) as NonNullable<Mov['movimientos']>[]
      l.sort((x, y) => y.fecha.localeCompare(x.fecha)); setMov(l[0] ?? null)
    })
    supabase.from('activo_vehiculo').select('kilometraje').eq('activo_id', id).maybeSingle().then(({ data }) => setKm((data as { kilometraje: number | null } | null)?.kilometraje ?? null))
  }, [id])

  if (!a) return <div className="tarjeta p-5"><Cargando /></div>
  const Fila = ({ i: I, k, v }: { i: typeof UserRound; k: string; v: React.ReactNode }) => (
    <div className="flex items-start gap-3 py-2"><I size={16} className="mt-0.5 shrink-0 text-marca" /><div className="min-w-0"><p className="text-[11px] uppercase tracking-wider text-stone-500">{k}</p><div className="text-sm">{v || <span className="text-stone-400">—</span>}</div></div></div>
  )
  const garantia = a.garantia_hasta ? (new Date(a.garantia_hasta) >= new Date() ? `Vigente hasta ${fecha(a.garantia_hasta)}` : `Vencida (${fecha(a.garantia_hasta)})`) : null

  return (
    <div className="tarjeta animate-entrar overflow-hidden">
      <div className="flex gap-4 p-4">
        <FotoActivo foto={a.foto_principal} fotoModelo={a.modelo_foto} categoria={a.categoria} className="size-24 shrink-0 rounded-xl" icono={30} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-marca">{a.codigo}</span><EstatusBadge estatus={a.estatus} /></div>
          <h2 className="mt-1 text-lg font-semibold leading-snug">{a.descripcion}</h2>
          <p className="text-sm text-stone-500">{[a.marca, a.modelo].filter(Boolean).join(' · ')}</p>
          <p className="text-xs text-stone-500">{[padre, a.categoria].filter(Boolean).join(' › ')}</p>
        </div>
      </div>
      <div className="grid gap-x-6 border-t border-stone-200 px-4 py-2 sm:grid-cols-2">
        <Fila i={UserRound} k="Responsable" v={a.responsable && <>{a.responsable}{a.responsable_puesto && <span className="block text-xs text-stone-500">{a.responsable_puesto}</span>}</>} />
        <Fila i={MapPin} k="Ubicación" v={a.ubicacion} />
        <Fila i={Building2} k="Empresa" v={a.empresa} />
        <Fila i={ClipboardSignature} k="Último resguardo" v={mov && <><span className="font-mono">{mov.folio}</span> · {fecha(mov.fecha)}{mov.recibe_nombre && <span className="block text-xs text-stone-500">Recibió: {mov.recibe_nombre}</span>}</>} />
        <Fila i={Nfc} k="Identificación" v={<span className="font-mono text-xs">{[a.serie && `Serie ${a.serie}`, a.numero_economico && `No. eco ${a.numero_economico}`, a.placa && `Placa ${a.placa}`].filter(Boolean).join(' · ') || '—'}
          {a.nfc_uid && <span className="block text-stone-500">NFC {a.nfc_uid}{extra && (extra.nfc_grabado_at ? ' · grabado' : ' · sin grabar')}</span>}</span>} />
        {(km != null || garantia) ? <Fila i={km != null ? Car : ShieldCheck} k={km != null ? 'Kilometraje' : 'Garantía'} v={km != null ? `${Math.round(km).toLocaleString('es-MX')} km${garantia ? ` · Garantía: ${garantia}` : ''}` : garantia} />
          : <Fila i={ShieldCheck} k="Alta" v={fecha(a.fecha_alta)} />}
      </div>
      {extra?.notas && <p className="border-t border-stone-200 px-4 py-3 text-xs text-stone-500">{extra.notas}</p>}
      <div className="flex flex-wrap justify-end gap-2 border-t border-stone-200 p-3">
        {onCerrar && <button type="button" className="btn-sec" onClick={onCerrar}>Escanear otro</button>}
        <Link to={`/activos/${a.id}`} className="btn-primario"><ExternalLink size={16} />Ficha completa</Link>
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { UploadCloud, Loader2, Check, AlertTriangle, Trash2, ChevronLeft, Sparkles } from 'lucide-react'
import { supabase, mensajeError, BUCKET } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { Encabezado, Aviso, Vacio } from '../components/ui'
import { TIPOS_DOC } from '../components/Documentos'
import { textoDeArchivo } from '../lib/lector'
import { documentoVehicularDeTexto, vehiculoDe, type DocVehLeido } from '../lib/docsVehiculo'
import { leerDocumentoVehicular } from '../lib/ia'

type Veh = { id: string; codigo: string; descripcion: string; serie: string | null; placa: string | null; numero_economico: string | null; empresa_id: string; marca: string | null; modelo: string | null }
type Fila = { k: number; archivo: File; estado: 'leyendo' | 'listo' | 'revisar' | 'error' | 'guardado'; avance: string; incluir: boolean; leido?: DocVehLeido
  tipo: string; activo_id: string; numero: string; emisor: string; fecha_emision: string; fecha_vencimiento: string; error?: string }
const TIPOS = ['poliza_seguro', 'tarjeta_circulacion', 'revista_vehicular', 'tenencia', 'verificacion', 'factura', 'alta_placas', 'permiso', 'otro']

/** Carga masiva: sueltas todas las pólizas, revistas y tarjetas; se leen solas y se asignan a cada vehículo por NIV, placa o No. económico. */
export default function CargaDocumentos() {
  const { puedeEditar } = useAuth()
  const [veh, setVeh] = useState<Veh[]>([])
  const [filas, setFilas] = useState<Fila[]>([])
  const [guardando, setGuardando] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const cola = useRef<Promise<void>>(Promise.resolve())
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    supabase.from('v_activos').select('id,codigo,descripcion,serie,placa,numero_economico,empresa_id,marca,modelo,es_vehiculo').eq('es_vehiculo', true).neq('estatus', 'baja').order('codigo').limit(3000)
      .then(({ data }) => setVeh((data as Veh[]) ?? []))
  }, [])

  const upd = (k: number, p: Partial<Fila>) => setFilas(fs => fs.map(f => f.k === k ? { ...f, ...p } : f))
  function aplicar(k: number, d: DocVehLeido, archivo: File, vehs: Veh[]) {
    const v = vehiculoDe(d, archivo.name, vehs)
    const completo = !!(d.tipo && v && (d.fecha_vencimiento || !TIPOS_DOC[d.tipo]?.vence))
    upd(k, { leido: d, estado: completo ? 'listo' : 'revisar', avance: '', incluir: !!v, tipo: d.tipo ?? 'otro', activo_id: v?.id ?? '', numero: d.numero ?? '', emisor: d.emisor ?? '',
      fecha_emision: d.fecha_emision ?? '', fecha_vencimiento: d.fecha_vencimiento ?? '' })
  }

  function agregar(lista: FileList | File[] | null) {
    const fs = Array.from(lista ?? []).filter(f => /pdf|image/.test(f.type) || /\.(pdf|jpe?g|png|webp)$/i.test(f.name))
    if (!fs.length) return
    const nuevas: Fila[] = fs.map((archivo, i) => ({ k: Date.now() + i, archivo, estado: 'leyendo', avance: 'En espera…', incluir: false, tipo: 'otro', activo_id: '', numero: '', emisor: '', fecha_emision: '', fecha_vencimiento: '' }))
    setFilas(x => [...x, ...nuevas]); setMsg(null)
    for (const f of nuevas) {
      cola.current = cola.current.then(async () => {
        try {
          const { texto } = await textoDeArchivo(f.archivo, a => upd(f.k, { avance: a }))
          aplicar(f.k, documentoVehicularDeTexto(texto, f.archivo.name), f.archivo, veh)
        } catch (e) { upd(f.k, { estado: 'error', avance: '', error: (e as Error).message }) }
      })
    }
  }

  async function conIA(f: Fila) {
    upd(f.k, { estado: 'leyendo', avance: 'Leyendo con IA…' })
    try { aplicar(f.k, await leerDocumentoVehicular(f.archivo), f.archivo, veh) }
    catch (e) { upd(f.k, { estado: f.leido ? 'revisar' : 'error', avance: '', error: (e as Error).message }) }
  }

  async function guardar() {
    const listas = filas.filter(f => f.incluir && f.activo_id && f.estado !== 'guardado' && f.estado !== 'leyendo')
    const faltaVenc = listas.filter(f => TIPOS_DOC[f.tipo]?.vence && !f.fecha_vencimiento)
    if (faltaVenc.length && !confirm(`${faltaVenc.length} documento(s) no tienen fecha de vencimiento; no aparecerán en Vigencias. ¿Guardar así?`)) return
    setGuardando(true); setMsg(null)
    let ok = 0, mal = 0
    for (const f of listas) {
      try {
        const v = veh.find(x => x.id === f.activo_id)!
        const ext = f.archivo.name.split('.').pop()?.toLowerCase() || 'pdf'
        const path = `${v.empresa_id}/documentos/${crypto.randomUUID()}.${ext}`
        const up = await supabase.storage.from(BUCKET).upload(path, f.archivo, { contentType: f.archivo.type || 'application/pdf' })
        if (up.error) throw up.error
        // si ya había uno vigente del mismo tipo, este lo renueva
        const { data: prev } = await supabase.from('documentos').select('id').eq('activo_id', v.id).eq('tipo', f.tipo).eq('vigente', true).order('created_at', { ascending: false }).limit(1).maybeSingle()
        const { error } = await supabase.from('documentos').insert({ empresa_id: v.empresa_id, activo_id: v.id, tipo: f.tipo, numero: f.numero.trim() || null, emisor: f.emisor.trim() || null,
          fecha_emision: f.fecha_emision || null, fecha_vencimiento: TIPOS_DOC[f.tipo]?.vence ? f.fecha_vencimiento || null : null, avisar_dias: 30,
          archivo_path: path, archivo_nombre: f.archivo.name, notas: 'Carga masiva', renovado_de: prev?.id ?? null })
        if (error) throw error
        if (prev) await supabase.from('documentos').update({ vigente: false }).eq('id', prev.id)
        upd(f.k, { estado: 'guardado', incluir: false }); ok++
      } catch (e) { upd(f.k, { error: mensajeError(e) }); mal++ }
    }
    setGuardando(false)
    setMsg({ ok: mal === 0, t: `${ok} documento(s) guardado(s)${mal ? `, ${mal} con error (revisa el renglón)` : ''}.` })
  }

  if (!puedeEditar) return <div className="tarjeta"><Vacio titulo="Sin permiso" texto="Solo quien edita activos puede cargar documentos." /></div>
  const pendientes = filas.filter(f => f.incluir && f.activo_id && f.estado !== 'guardado' && f.estado !== 'leyendo').length
  const leyendo = filas.some(f => f.estado === 'leyendo')
  return (
    <div>
      <Link to="/documentos-vehiculos" className="mb-2 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-tinta"><ChevronLeft size={15} />Documentos de vehículos</Link>
      <Encabezado titulo="Carga masiva de documentos" sub="Suelta todas las pólizas, revistas, tarjetas de circulación y tenencias (PDF o foto). Se leen solas, se asignan al vehículo por NIV, placa o No. económico y tú solo confirmas." />

      <div className={`tarjeta mb-5 grid cursor-pointer place-items-center border-2 border-dashed p-8 text-center transition hover:border-marca`}
        onClick={() => input.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); agregar(e.dataTransfer.files) }}>
        <UploadCloud size={34} className="mb-2 text-marca" />
        <p className="font-medium">Arrastra aquí los archivos o toca para elegirlos</p>
        <p className="text-xs text-stone-500">PDF o fotos · puedes subir muchos a la vez · tip: si el nombre del archivo trae la placa o el código (ACT-000123) se asigna aunque el documento no lo diga</p>
        <input ref={input} type="file" multiple accept="application/pdf,image/*" className="hidden" onChange={e => { agregar(e.target.files); e.target.value = '' }} />
      </div>

      {msg && <div className="mb-4"><Aviso tipo={msg.ok ? 'ok' : 'error'}>{msg.t} {msg.ok && <Link to="/vigencias" className="underline">Ver vigencias</Link>}</Aviso></div>}

      {filas.length > 0 && (
        <div className="tarjeta overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 p-3">
            <p className="text-sm">{filas.length} archivo(s) · <span className="text-emerald-700">{filas.filter(f => f.estado === 'listo').length} listos</span> · <span className="text-amber-700">{filas.filter(f => f.estado === 'revisar').length} por revisar</span> · {filas.filter(f => f.estado === 'guardado').length} guardados</p>
            <button className="btn-primario" disabled={!pendientes || guardando || leyendo} onClick={guardar}>{guardando ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}Guardar {pendientes} documento(s)</button>
          </div>
          <div className="divide-y divide-stone-100">
            {filas.map(f => {
              const v = veh.find(x => x.id === f.activo_id)
              return (
                <div key={f.k} className={`grid gap-2 p-3 lg:grid-cols-[1.4fr_1fr_1.4fr_1fr_1fr_auto] lg:items-end ${f.estado === 'guardado' ? 'opacity-60' : ''}`}>
                  <div className="min-w-0">
                    <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" disabled={f.estado === 'guardado' || f.estado === 'leyendo'} checked={f.incluir} onChange={e => upd(f.k, { incluir: e.target.checked })} /><span className="truncate" title={f.archivo.name}>{f.archivo.name}</span></label>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px]">
                      {f.estado === 'leyendo' ? <><Loader2 size={11} className="animate-spin" />{f.avance}</>
                        : f.estado === 'guardado' ? <span className="text-emerald-700"><Check size={11} className="inline" /> Guardado</span>
                        : f.estado === 'error' ? <span className="text-red-600"><AlertTriangle size={11} className="inline" /> {f.error}</span>
                        : f.estado === 'listo' ? <span className="text-emerald-700">Listo{f.leido?.vin ? ` · NIV ${f.leido.vin}` : f.leido?.placa ? ` · placa ${f.leido.placa}` : ''}</span>
                        : <span className="text-amber-700">Revisa: {[...(f.leido?.avisos ?? []), !f.activo_id && 'elige el vehículo'].filter(Boolean).join(' ')}</span>}
                    </p>
                    {f.error && f.estado !== 'error' && <p className="text-[11px] text-red-600">{f.error}</p>}
                  </div>
                  <select className="campo !py-1.5 text-xs" value={f.tipo} disabled={f.estado === 'guardado'} onChange={e => upd(f.k, { tipo: e.target.value })}>{TIPOS.map(t => <option key={t} value={t}>{TIPOS_DOC[t]?.texto ?? t}</option>)}</select>
                  <select className="campo !py-1.5 text-xs" value={f.activo_id} disabled={f.estado === 'guardado'} onChange={e => upd(f.k, { activo_id: e.target.value, incluir: !!e.target.value })}>
                    <option value="">— Elige el vehículo —</option>{veh.map(x => <option key={x.id} value={x.id}>{x.codigo}{x.numero_economico ? ` · ${x.numero_economico}` : ''} · {[x.marca, x.modelo].filter(Boolean).join(' ') || x.descripcion}{x.placa ? ` · ${x.placa}` : ''}</option>)}
                  </select>
                  <label className="block"><span className="text-[10px] uppercase tracking-wider text-stone-500">Emisión</span><input type="date" className="campo !py-1.5 text-xs" value={f.fecha_emision} disabled={f.estado === 'guardado'} onChange={e => upd(f.k, { fecha_emision: e.target.value })} /></label>
                  <label className="block"><span className="text-[10px] uppercase tracking-wider text-stone-500">Vence</span><input type="date" className="campo !py-1.5 text-xs" value={f.fecha_vencimiento} disabled={f.estado === 'guardado' || !TIPOS_DOC[f.tipo]?.vence} onChange={e => upd(f.k, { fecha_vencimiento: e.target.value })} /></label>
                  <div className="flex gap-1">
                    {f.estado !== 'guardado' && f.estado !== 'leyendo' && <button className="grid h-8 w-8 place-items-center rounded-lg border border-stone-300 text-stone-500 hover:border-marca hover:text-marca" title="Volver a leer con IA" onClick={() => conIA(f)}><Sparkles size={14} /></button>}
                    {f.estado !== 'guardado' && <button className="grid h-8 w-8 place-items-center rounded-lg border border-stone-300 text-stone-500 hover:border-red-400 hover:text-red-600" title="Quitar" onClick={() => setFilas(x => x.filter(y => y.k !== f.k))}><Trash2 size={14} /></button>}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:col-span-6">
                    <input className="campo !py-1.5 text-xs" placeholder="Número / folio" value={f.numero} disabled={f.estado === 'guardado'} onChange={e => upd(f.k, { numero: e.target.value })} />
                    <input className="campo !py-1.5 text-xs" placeholder="Aseguradora / dependencia" value={f.emisor} disabled={f.estado === 'guardado'} onChange={e => upd(f.k, { emisor: e.target.value })} />
                    {v && <p className="text-[11px] text-stone-500 sm:col-span-2">→ {v.codigo} · {[v.marca, v.modelo].filter(Boolean).join(' ') || v.descripcion}{v.serie ? ` · NIV ${v.serie}` : ''}</p>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Nfc, Smartphone, Trash2, Link2, CheckCircle2, Copy } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { formasNfc, normalNfc, hayNfcCelular, leerConCelular, grabarEnlace, grabarDatos, vieneGrabado } from '../lib/nfc'
import { urlQR } from '../lib/qr'
import { Aviso } from './ui'

/** Botón "Leer con el celular" (solo aparece en Chrome de Android con NFC). Mientras está activo, cada sticker que toques se lee. */
export function BotonNfcCelular({ onLeer, texto = 'Leer NFC con el celular', className = 'btn-sec' }: { onLeer: (uid: string, contenido: string | null) => void; texto?: string; className?: string }) {
  const [activo, setActivo] = useState(false)
  const [error, setError] = useState('')
  const cancelar = useRef<(() => void) | null>(null)
  const cb = useRef(onLeer); cb.current = onLeer
  useEffect(() => () => cancelar.current?.(), [])
  if (!hayNfcCelular()) return null
  function alternar() {
    if (activo) { cancelar.current?.(); cancelar.current = null; setActivo(false); return }
    setError(''); setActivo(true)
    cancelar.current = leerConCelular((uid, c) => { try { navigator.vibrate?.(40) } catch { /* */ } cb.current(uid, c) }, m => { setError(m); setActivo(false) })
  }
  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" className={`${className} ${activo ? '!border-marca !text-marca animate-pulse' : ''}`} onClick={alternar}><Smartphone size={16} />{activo ? 'Acerca el sticker al celular… (toca para parar)' : texto}</button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  )
}

const esCelular = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

/**
 * Estación NFC de la PC: al copiar el enlace del activo, el siguiente sticker que se acerque al lector USB
 * se graba con ese enlace y se liga solo (la Estación manda "número#G"). Hay que llamarlo dentro del clic.
 * Regresa true si quedó listo para grabar.
 */
export function prepararEstacion(url: string): boolean {
  if (esCelular()) return false
  try { void navigator.clipboard.writeText(url).catch(() => copiarConTextarea(url)); return true }
  catch { return copiarConTextarea(url) }
}
function copiarConTextarea(t: string) {
  const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'
  document.body.appendChild(ta); ta.select()
  let ok = false; try { ok = document.execCommand('copy') } catch { /* */ }
  ta.remove(); return ok
}
/** Al cerrar sin grabar: suelta el enlace para que no se grabe en otro sticker por error. */
export function soltarEstacion() { if (!esCelular()) { try { void navigator.clipboard.writeText(' ').catch(() => copiarConTextarea(' ')) } catch { /* */ } } }

export const esIphone = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent)

/** Enlace del activo para grabarlo en el sticker con una app (p. ej. NFC Tools en iPhone). */
export function EnlaceParaSticker({ qr }: { qr: string }) {
  const [copiado, setCopiado] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const url = urlQR(qr)
  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true) }
    catch { ref.current?.select(); try { document.execCommand('copy'); setCopiado(true) } catch { /* el usuario lo copia a mano */ } }
    setTimeout(() => setCopiado(false), 2500)
  }
  return (
    <div className="rounded-xl border border-stone-200 p-3">
      <p className="mb-1 text-sm font-medium">Para que el iPhone lo lea</p>
      <p className="mb-2 text-xs text-stone-500">El iPhone no lee stickers desde la página: lee el <b>enlace grabado</b> en el sticker. Grábalo una sola vez con la app gratuita <b>NFC Tools</b>: Escribir → Añadir un registro → URL → pega este enlace → Escribir → acerca el sticker.</p>
      <div className="flex gap-2">
        <input ref={ref} readOnly className="campo font-mono text-xs" value={url} onFocus={e => e.currentTarget.select()} />
        <button type="button" className="btn-sec shrink-0" onClick={copiar}>{copiado ? <CheckCircle2 size={16} /> : <Copy size={16} />}{copiado ? 'Copiado' : 'Copiar'}</button>
      </div>
      <p className="mt-2 text-[11px] text-stone-400">Después, cualquier iPhone o Android abre esta ficha con solo acercar la parte de arriba del teléfono al sticker.</p>
    </div>
  )
}

/** Busca qué activo tiene ligado este sticker (prueba todas las formas en que puede llegar el número). */
export async function activoPorNfc(t: string) {
  const formas = formasNfc(t)
  if (!formas.length) return null
  const { data } = await supabase.from('activos').select('id,codigo,descripcion,nfc_uid').in('nfc_uid', formas).limit(1).maybeSingle()
  return data as { id: string; codigo: string; descripcion: string; nfc_uid: string } | null
}

/** Asigna un sticker a un activo. Regresa un mensaje de error o null si quedó. */
export async function ligarNfc(activoId: string, lectura: string): Promise<{ error: string | null; uid?: string; otro?: { id: string; codigo: string }; grabado?: boolean }> {
  const uid = normalNfc(lectura)
  if (uid.length < 6) return { error: 'Eso no parece el número de un sticker NFC. Acerca el sticker al lector otra vez.' }
  const ya = await activoPorNfc(uid)
  if (ya && ya.id !== activoId) return { error: `Ese sticker ya está ligado a ${ya.codigo} · ${ya.descripcion}.`, otro: ya }
  const grabado = vieneGrabado(lectura)
  const { error } = await supabase.from('activos').update(grabado ? { nfc_uid: uid, nfc_grabado_at: new Date().toISOString() } : { nfc_uid: uid }).eq('id', activoId)
  return error ? { error: mensajeError(error) } : { error: null, uid, grabado }
}

/** Panel para ligar / cambiar / quitar el sticker NFC de un activo. */
export function LigarNfc({ activo, onCambio, estacion = false }: { activo: { id: string; codigo: string; qr?: string | null; nfc_uid?: string | null }; onCambio: (uid: string | null, grabado?: boolean) => void; estacion?: boolean }) {
  const [texto, setTexto] = useState('')
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'error' | 'info'; t: string; otro?: { id: string; codigo: string } } | null>(null)
  const [grabando, setGrabando] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { setTimeout(() => input.current?.focus(), 80) }, [])

  async function ligar(valor: string) {
    if (!valor.trim()) return
    const r = await ligarNfc(activo.id, valor)
    setTexto('')
    if (r.error) { setMsg({ tipo: 'error', t: r.error, otro: r.otro }); return }
    setMsg({ tipo: 'ok', t: r.grabado ? `Listo: el sticker ${r.uid} quedó grabado con la ficha de ${activo.codigo} y ligado. Cualquier celular que lo toque abre este activo.` : `Sticker ${r.uid} ligado a ${activo.codigo}.` }); onCambio(r.uid!, r.grabado)
  }
  async function quitar() {
    const { error } = await supabase.from('activos').update({ nfc_uid: null }).eq('id', activo.id)
    if (error) { setMsg({ tipo: 'error', t: mensajeError(error) }); return }
    setMsg({ tipo: 'info', t: 'Se quitó el sticker de este activo.' }); onCambio(null)
  }
  async function grabar() {
    if (!activo.qr) return
    setGrabando(true); setMsg({ tipo: 'info', t: 'Acerca el sticker al celular para grabarle el enlace…' })
    try { await grabarEnlace(urlQR(activo.qr)); setMsg({ tipo: 'ok', t: 'Listo: cualquier celular que toque el sticker abrirá la ficha de este activo.' }) }
    catch (e) { setMsg({ tipo: 'error', t: (e as Error).name === 'NotAllowedError' ? 'Da permiso de NFC al navegador.' : 'No se pudo grabar. Algunos stickers vienen bloqueados contra escritura; aun así sirven para leerlos.' }) }
    setGrabando(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
        <Nfc size={22} className="text-marca" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-stone-500">Sticker ligado</p>
          <p className="break-all font-mono text-sm">{activo.nfc_uid ?? 'Ninguno todavía'}</p>
        </div>
        {activo.nfc_uid && <button type="button" className="btn-sec !px-3 !py-1.5 text-xs hover:!text-red-700" onClick={quitar}><Trash2 size={14} />Quitar</button>}
      </div>
      {estacion && !msg && <div className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800">
        <Nfc size={20} className="mt-0.5 shrink-0 animate-pulse" />
        <p><b>Pon el sticker en el lector USB.</b> Se le graba la información de {activo.codigo} y queda ligado. (Necesitas la Estación NFC abierta en esta PC.)</p>
      </div>}
      <form onSubmit={e => { e.preventDefault(); ligar(texto) }} className="space-y-2">
        <label className="block text-sm font-medium">Con el lector USB: deja el cursor aquí y acerca el sticker</label>
        <div className="flex gap-2">
          <input ref={input} className="campo font-mono" placeholder="El número del sticker aparece solo…" value={texto} onChange={e => setTexto(e.target.value)} autoComplete="off" />
          <button className="btn-primario">{activo.nfc_uid ? 'Cambiar' : 'Ligar'}</button>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        <BotonNfcCelular onLeer={uid => ligar(uid)} texto="Ligar con el celular" />
        {hayNfcCelular() && activo.qr && <button type="button" className="btn-sec" disabled={grabando} onClick={grabar}><Link2 size={16} />Grabar enlace en el sticker</button>}
      </div>
      {activo.qr && !hayNfcCelular() && <EnlaceParaSticker qr={activo.qr} />}
      {msg && (msg.tipo === 'ok'
        ? <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700"><CheckCircle2 size={16} />{msg.t}</p>
        : <Aviso tipo={msg.tipo === 'error' ? 'error' : 'info'}>{msg.t}{msg.otro && <> <Link className="underline" to={`/activos/${msg.otro.id}`}>Ver {msg.otro.codigo}</Link></>}</Aviso>)}
      <p className="text-[11px] text-stone-400">El lector NFC funciona como teclado: escribe el número del chip y da Enter. Si tu lector no da Enter, presiona “Ligar”. En Android también puedes usar el NFC del propio celular (Chrome).</p>
    </div>
  )
}

type ParaGrabar = { id: string; codigo: string; qr: string | null; descripcion: string; marca?: string | null; modelo?: string | null; serie?: string | null; empresa?: string | null; responsable?: string | null; nfc_uid?: string | null; nfc_grabado_at?: string | null }

/** Texto corto que va en el sticker junto al enlace (cabe en un NTAG213). */
export function textoSticker(a: ParaGrabar) {
  const t = [a.codigo, [a.marca, a.modelo].filter(Boolean).join(' ') || a.descripcion, a.serie && `S/N ${a.serie}`, `Resp: ${a.responsable || 'Almacén'}`, a.empresa].filter(Boolean).join(' | ')
  return t.length > 90 ? t.slice(0, 89) + '…' : t
}

function CampoCopiar({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  const [ok, setOk] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  async function copiar() {
    try { await navigator.clipboard.writeText(valor); setOk(true) }
    catch { ref.current?.select(); try { document.execCommand('copy'); setOk(true) } catch { /* lo copia a mano */ } }
    setTimeout(() => setOk(false), 2000)
  }
  return (
    <div>
      <p className="mb-1 text-[11px] uppercase tracking-wider text-stone-500">{etiqueta}</p>
      <div className="flex gap-2">
        <input ref={ref} readOnly className="campo font-mono text-xs" value={valor} onFocus={e => e.currentTarget.select()} />
        <button type="button" className="btn-sec shrink-0 !px-3" onClick={copiar}>{ok ? <CheckCircle2 size={15} /> : <Copy size={15} />}{ok ? 'Copiado' : 'Copiar'}</button>
      </div>
    </div>
  )
}

/** Qué grabar en el sticker: con el NFC del celular (Chrome Android) o copiándolo a NFC Tools; y marcarlo como grabado. */
export function GrabarDatosNfc({ activo, onGrabado }: { activo: ParaGrabar; onGrabado: (cuando: string | null) => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [grabando, setGrabando] = useState(false)
  useEffect(() => setMsg(null), [activo.id])
  if (!activo.qr) return null
  const url = urlQR(activo.qr), texto = textoSticker(activo)

  async function marcar(si: boolean) {
    const cuando = si ? new Date().toISOString() : null
    const { error } = await supabase.from('activos').update({ nfc_grabado_at: cuando }).eq('id', activo.id)
    if (error) { setMsg({ ok: false, t: mensajeError(error) }); return false }
    onGrabado(cuando); return true
  }
  async function grabar() {
    setGrabando(true); setMsg({ ok: true, t: 'Acerca el sticker a la parte de atrás del celular…' })
    try {
      const r = await grabarDatos(url, texto)
      if (await marcar(true)) setMsg({ ok: true, t: r === 'todo' ? 'Grabado: enlace y datos del activo.' : 'El sticker es chico: se grabó solo el enlace (suficiente para abrir la ficha).' })
    } catch (e) { setMsg({ ok: false, t: (e as Error).name === 'NotAllowedError' ? 'Da permiso de NFC al navegador.' : 'No se pudo grabar. Revisa que el sticker no esté bloqueado y acércalo otra vez.' }) }
    setGrabando(false)
  }

  return (
    <div className="space-y-3 rounded-xl border border-stone-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Datos para grabar en el sticker</p>
        {activo.nfc_grabado_at
          ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200"><CheckCircle2 size={12} />Grabado {new Date(activo.nfc_grabado_at).toLocaleDateString('es-MX')}</span>
          : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200">Por grabar o actualizar</span>}
      </div>
      <CampoCopiar etiqueta="1 · Enlace (registro URL)" valor={url} />
      <CampoCopiar etiqueta="2 · Texto (registro de texto, opcional)" valor={texto} />
      <div className="flex flex-wrap gap-2">
        {hayNfcCelular() && <button type="button" className="btn-primario" disabled={grabando} onClick={grabar}><Link2 size={16} />Grabar con este celular</button>}
        {activo.nfc_grabado_at
          ? <button type="button" className="btn-sec" onClick={() => marcar(false).then(ok => ok && setMsg(null))}>Marcar como no grabado</button>
          : <button type="button" className="btn-sec" onClick={() => marcar(true).then(ok => ok && setMsg({ ok: true, t: 'Marcado como grabado.' }))}><CheckCircle2 size={16} />Ya lo grabé con NFC Tools</button>}
      </div>
      {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.t}</p>}
      <p className="text-[11px] leading-relaxed text-stone-400">
        Con <b>NFC Tools</b>: Escribir → Agregar un registro → <b>URL/URI</b> → pega el enlace → (opcional) Agregar un registro → <b>Texto</b> → pega el texto → Escribir → acerca el sticker.
        Para ligarlo: en NFC Tools toca Leer, copia el <b>Número de serie</b> y pégalo en el campo de arriba.<br />
        Con el <b>lector USB de la PC</b> y la <b>Estación NFC</b> abierta: toca <b>Copiar</b> en el enlace y acerca el sticker; se graba, se liga y pasa al siguiente.
      </p>
    </div>
  )
}

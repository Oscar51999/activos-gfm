import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Printer, Radio, Send, Download, FileText, Ticket, Info } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { urlQR, epcDeCodigo } from '../lib/qr'
import { FORMATOS, zplEtiqueta, enviarABrowserPrint, descargarTexto, type DatosEtiqueta } from '../lib/zpl'
import { Cargando, Aviso, Regreso } from '../components/ui'
import type { ActivoFila } from './Activos'
import { MonogramaFirme } from '../components/Logo'
import { urlLogo, type EmpresaLogo } from '../lib/logos'

type Modo = 'hoja' | 'termica' | 'rfid'
type Item = DatosEtiqueta & { id: string; empresa: string; empresa_id?: string }
const leer = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* sin almacenamiento */ } }

/** Caja del logo en la etiqueta térmica (mm) y puntos por mm de la impresora (203 dpi). */
const LOGO_MM = { ancho: 6, alto: 4.5 }
const DPMM = 8
/** Busca el símbolo del logo: lo que está antes del primer hueco (a la izquierda en logos horizontales, arriba en los verticales). */
function recorteSimbolo(img: HTMLImageElement) {
  const W = img.width, H = img.height
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const x = c.getContext('2d')!; x.drawImage(img, 0, 0)
  const d = x.getImageData(0, 0, W, H).data
  const tinta = (i: number) => d[i * 4 + 3] > 90 && (0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]) < 245
  const cols = Array.from({ length: W }, (_, cx) => { let n = 0; for (let y = 0; y < H; y++) if (tinta(y * W + cx)) n++; return n })
  const filas = Array.from({ length: H }, (_, cy) => { let n = 0; for (let xx = 0; xx < W; xx++) if (tinta(cy * W + xx)) n++; return n })
  const bordes = (v: number[]) => { const a = v.findIndex(n => n > 0); let b = v.length - 1; while (b > 0 && v[b] === 0) b--; return [Math.max(0, a), b] as const }
  const [x0, x1] = bordes(cols), [y0, y1] = bordes(filas)
  /** Primer hueco de al menos `min` pixeles vacíos después de empezar la tinta. */
  const hueco = (v: number[], a: number, b: number, min: number) => { let run = 0; for (let i = a; i <= b; i++) { if (v[i] === 0) { if (++run >= min) return i - run + 1 } else run = 0 } return -1 }
  const gx = hueco(cols, x0, x1, Math.max(3, Math.round(W * 0.012)))
  if (gx > 0 && gx - x0 < (x1 - x0) * 0.7) { // logo horizontal: el símbolo es lo de la izquierda y ocupa casi todo el alto
    let a = H, b = 0; for (let y = 0; y < H; y++) for (let xx = x0; xx < gx; xx++) if (tinta(y * W + xx)) { a = Math.min(a, y); b = Math.max(b, y) }
    if (b - a + 1 >= (y1 - y0 + 1) * 0.6) return { x: x0, y: a, w: gx - x0, h: Math.max(1, b - a + 1) }
  }
  const gy = hueco(filas, y0, y1, Math.max(3, Math.round(H * 0.03)))
  if (gy > 0 && gy - y0 < (y1 - y0) * 0.8) { // logo vertical: el símbolo es lo de arriba
    let a = W, b = 0; for (let y = y0; y < gy; y++) for (let xx = 0; xx < W; xx++) if (tinta(y * W + xx)) { a = Math.min(a, xx); b = Math.max(b, xx) }
    return { x: a, y: y0, w: Math.max(1, b - a + 1), h: gy - y0 }
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Logo en blanco y negro puro para impresora térmica: silueta negra del tamaño exacto en puntos de impresora. */
function logoBN(url: string): Promise<{ src: string; anchoMm: number; altoMm: number } | null> {
  return new Promise(res => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        // Solo el símbolo: el nombre ya va escrito junto al logo y las letras del logo no se leen a este tamaño
        const r = recorteSimbolo(img)
        const esc = Math.min((LOGO_MM.ancho * DPMM) / r.w, (LOGO_MM.alto * DPMM) / r.h)
        const w = Math.max(1, Math.round(r.w * esc)), h = Math.max(1, Math.round(r.h * esc))
        // Se dibuja a 4× y se reduce contando cuánto de cada punto tiene tinta, para no perder trazos finos
        const big = document.createElement('canvas'); big.width = w * 4; big.height = h * 4
        const bx = big.getContext('2d')!; bx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, big.width, big.height)
        const d = bx.getImageData(0, 0, big.width, big.height).data
        const c = document.createElement('canvas'); c.width = w; c.height = h
        const cx = c.getContext('2d')!, out = cx.createImageData(w, h)
        // Tono de cada punto (transparente = blanco) y trama ordenada: los colores oscuros salen negros y los claros
        // en puntitos, así se distinguen las partes del logo aunque la impresora solo tenga negro.
        const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          let suma = 0
          for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
            const i = ((y * 4 + yy) * big.width + (x * 4 + xx)) * 4
            const al = d[i + 3] / 255, lum = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]
            suma += al * lum + (1 - al) * 255
          }
          const tono = Math.max(0, 255 - (255 - suma / 16) * 2.4) // más contraste: el blanco sigue blanco y los colores claros no se pierden
          const umbral = ((BAYER[(y % 4) * 4 + (x % 4)] + 0.5) / 16) * 255
          const o = (y * w + x) * 4
          out.data[o + 3] = tono < umbral && tono < 240 ? 255 : 0 // negro donde hay tinta, transparente donde no
        }
        cx.putImageData(out, 0, 0)
        res({ src: c.toDataURL('image/png'), anchoMm: w / DPMM, altoMm: h / DPMM })
      } catch { res(null) }
    }
    img.onerror = () => res(null)
    img.src = url
  })
}

/** Etiquetas de activos (o de posiciones de almacén): hoja carta, impresora de tickets térmica o impresora RFID (ZPL). */
export default function Etiquetas() {
  const [sp] = useSearchParams()
  const esPos = sp.get('tipo') === 'posiciones'
  const [items, setItems] = useState<Item[] | null>(null)
  const [error, setError] = useState('')
  const [modo, setModo] = useState<Modo>(() => (leer('gfm.etq.modo') as Modo) || 'hoja')
  const [tam, setTam] = useState<'chica' | 'grande'>('chica')
  const [fmt, setFmt] = useState(() => leer('gfm.etq.fmt') || '50x25')
  const [dpi, setDpi] = useState<203 | 300>(() => (Number(leer('gfm.etq.dpi')) === 300 ? 300 : 203))
  const [rfid, setRfid] = useState(true)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  const [logos, setLogos] = useState<Record<string, { src: string; anchoMm: number; altoMm: number } | 'firme'>>({})
  // Logos de las empresas en blanco y negro (una vez por empresa)
  useEffect(() => {
    supabase.from('empresas').select('id,nombre,nombre_corto,logo_path,logo_oscuro').then(async ({ data }) => {
      const r: Record<string, { src: string; anchoMm: number; altoMm: number } | 'firme'> = {}
      for (const e of ((data ?? []) as (EmpresaLogo & { id: string })[])) {
        const u = urlLogo(e, 'claro')
        if (!u) continue
        if (u === 'svg:grupo-firme') { r[e.id] = 'firme'; continue }
        const bn = await logoBN(u)
        if (bn) r[e.id] = bn
      }
      setLogos(r)
    })
  }, [])
  const [enviando, setEnviando] = useState(false)
  useEffect(() => { guardar('gfm.etq.modo', modo); guardar('gfm.etq.fmt', fmt); guardar('gfm.etq.dpi', String(dpi)) }, [modo, fmt, dpi])

  useEffect(() => {
    if (esPos) {
      let q = supabase.from('posiciones').select('id,codigo,descripcion,ubicaciones(nombre),empresas(nombre_corto,nombre)').eq('activo', true).order('codigo')
      if (sp.get('ubicacion')) q = q.eq('ubicacion_id', sp.get('ubicacion')!)
      if (sp.get('ids')) q = q.in('id', sp.get('ids')!.split(','))
      q.limit(1000).then(({ data, error }) => {
        if (error) setError(mensajeError(error))
        setItems(((data ?? []) as unknown as { id: string; codigo: string; descripcion: string | null; ubicaciones: { nombre: string } | null; empresas: { nombre_corto: string | null; nombre: string } | null }[])
          .map(p => ({ id: p.id, url: `POS:${p.id}`, codigo: p.codigo, linea1: p.ubicaciones?.nombre ?? '', linea2: p.descripcion ?? 'Posición de almacén', empresa: p.empresas?.nombre_corto || p.empresas?.nombre || '', epc: null })))
      })
      return
    }
    let q = supabase.from('v_activos').select('*').order('codigo')
    const ids = sp.get('ids')
    if (ids) q = q.in('id', ids.split(','))
    else {
      if (sp.get('empresa')) q = q.eq('empresa_id', sp.get('empresa')!)
      if (sp.get('categoria')) q = q.eq('categoria_id', sp.get('categoria')!)
      if (sp.get('ubicacion')) q = q.eq('ubicacion_id', sp.get('ubicacion')!)
      if (sp.get('estatus')) q = q.eq('estatus', sp.get('estatus')!)
      if (sp.get('responsable')) q = q.eq('responsable_id', sp.get('responsable')!)
      const t = (sp.get('q') ?? '').trim().replace(/[,()%]/g, ' ')
      if (t) q = q.or(`codigo.ilike.%${t}%,descripcion.ilike.%${t}%,serie.ilike.%${t}%,numero_economico.ilike.%${t}%,placa.ilike.%${t}%,responsable.ilike.%${t}%`)
    }
    q.limit(500).then(({ data, error }) => {
      if (error) setError(mensajeError(error))
      setItems(((data as (ActivoFila & { rfid_epc?: string | null })[]) ?? []).map(a => ({
        id: a.id, url: urlQR(a.qr), codigo: a.codigo, linea1: [a.marca, a.modelo].filter(Boolean).join(' ') || a.descripcion,
        linea2: a.numero_economico ? `No. ${a.numero_economico}` : a.serie ? `S/N ${a.serie}` : undefined, pie: a.empresa, empresa: a.empresa, empresa_id: a.empresa_id, epc: a.rfid_epc || epcDeCodigo(a.codigo),
      })))
    })
  }, [sp, esPos])

  const formato = FORMATOS.find(f => f.id === fmt) ?? FORMATOS[0]
  const zpl = useMemo(() => (items ?? []).map(i => zplEtiqueta(i, formato, dpi, rfid && !esPos)).join('\n'), [items, formato, dpi, rfid, esPos])

  async function enviar() {
    setMsg(null); setEnviando(true)
    try { const n = await enviarABrowserPrint(zpl); setMsg({ ok: true, t: `${items!.length} etiqueta(s) enviadas a ${n}.` }) }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }) } finally { setEnviando(false) }
  }

  if (error) return <Aviso>{error}</Aviso>
  if (!items) return <Cargando />
  const g = tam === 'chica' ? { grid: 'grid-cols-3', qr: 72, caja: 'h-[1.25in] p-2', txt: 'text-[9px]' } : { grid: 'grid-cols-2', qr: 120, caja: 'h-[2in] p-3', txt: 'text-[11px]' }
  // QR para impresora térmica (203 dpi = 8 puntos por mm): cada cuadrito mide un número entero de puntos y lleva su margen blanco,
  // así la impresora no lo deforma y los celulares lo leen. Nivel L = menos cuadritos (más grandes) con la misma liga.
  const qrTermico = (texto: string) => {
    const bytes = new TextEncoder().encode(texto).length
    const version = [17, 32, 53, 78, 106, 134, 154, 192, 230, 271].findIndex(c => bytes <= c) + 1 || 10
    const modulos = 17 + 4 * version + 2 * 4 // margen blanco de 4 cuadritos por lado (lo que pide la norma del QR)
    const maxMm = Math.min(formato.altoMm - 3, formato.anchoMm * 0.45)
    const puntos = Math.max(2, Math.floor((maxMm * 8) / modulos)) // puntos de impresora por cuadrito
    return (modulos * puntos) / 8
  }

  const etiquetaTermica = (a: Item) => {
    const lg = a.empresa_id ? logos[a.empresa_id] : undefined
    const base = Math.max(1.9, formato.altoMm * 0.085) // tamaño de letra base en mm
    return (
      <div key={a.id} className="etq-term flex items-center overflow-hidden rounded border border-stone-300 bg-white text-black" style={{ width: `${formato.anchoMm}mm`, height: `${formato.altoMm}mm`, padding: '1mm 1.2mm 1mm 0', gap: '0.6mm', fontFamily: 'Arial, Helvetica, sans-serif' }}>
        <QRCodeSVG value={a.url} level="L" marginSize={4} bgColor="#ffffff" fgColor="#000000" shapeRendering="crispEdges" style={{ width: `${qrTermico(a.url)}mm`, height: `${qrTermico(a.url)}mm`, flexShrink: 0 }} />
        <div className="flex h-full min-w-0 flex-1 flex-col justify-between" style={{ fontSize: `${base}mm`, lineHeight: 1.12 }}>
          <div className="min-w-0">
            <p className="font-mono font-bold" style={{ fontSize: '1.45em', lineHeight: 1.05 }}>{a.codigo}</p>
            <p className="line-clamp-2 font-semibold" style={{ wordBreak: 'break-word' }}>{a.linea1}</p>
            {a.linea2 && <p className="truncate">{a.linea2}</p>}
          </div>
          <div className="flex min-w-0 items-center" style={{ gap: '0.8mm', borderTop: '0.25mm solid #000', paddingTop: '0.6mm' }}>
            {lg === 'firme' ? <span className="inline-flex shrink-0" style={{ height: `${LOGO_MM.alto}mm` }}><MonogramaFirme className="h-full w-auto text-black [&_path]:!fill-black" /></span>
              : lg ? <img src={lg.src} alt="" style={{ width: `${lg.anchoMm}mm`, height: `${lg.altoMm}mm`, imageRendering: 'pixelated', flexShrink: 0 }} /> : null}
            <p className="min-w-0 font-semibold uppercase" style={{ fontSize: '0.78em', lineHeight: 1.1, letterSpacing: '0.01em', wordBreak: 'break-word' }}>{a.empresa}</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      {modo === 'termica' && <style>{`#etq-impresion { display: none } @media print { @page { size: ${formato.anchoMm}mm ${formato.altoMm}mm; margin: 0 } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important } body > *:not(#etq-impresion) { display: none !important } #etq-impresion { display: block !important } #etq-impresion .etq-term { border: 0 !important; border-radius: 0 !important; break-after: page; page-break-after: always; break-inside: avoid } #etq-impresion .etq-term:last-child { break-after: auto; page-break-after: auto } }`}</style>}
      <div className="no-print mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Regreso to={esPos ? '/posiciones' : '/activos'} className="mb-2 inline-flex items-center gap-1 text-sm text-stone-500 hover:text-tinta">{esPos ? 'Posiciones' : 'Activos'}</Regreso>
          <h1 className="text-2xl font-semibold">{esPos ? 'Etiquetas de posiciones' : 'Etiquetas QR y RFID'}</h1>
          <p className="text-sm text-stone-500">{items.length} etiqueta(s){items.length === 500 ? ' (máximo 500 por impresión)' : ''}.</p>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-stone-200 bg-stone-50 p-1">
          {([['hoja', 'Hoja carta', FileText], ['termica', 'Impresora de tickets', Ticket], ['rfid', esPos ? 'ZPL (Zebra)' : 'RFID (ZPL)', Radio]] as const).map(([k, t, I]) => (
            <button key={k} onClick={() => setModo(k)} className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition sm:text-sm ${modo === k ? 'bg-marca text-[#120D04]' : 'text-stone-500 hover:text-tinta'}`}><I size={15} />{t}</button>
          ))}
        </div>
      </div>

      <div className="no-print tarjeta mb-6 flex flex-wrap items-end gap-3 p-4">
        {modo === 'hoja' ? (
          <label className="text-sm"><span className="etiqueta">Tamaño</span><select className="campo w-auto" value={tam} onChange={e => setTam(e.target.value as 'chica' | 'grande')}><option value="chica">Chica (3 por fila)</option><option value="grande">Grande (2 por fila)</option></select></label>
        ) : (
          <label className="text-sm"><span className="etiqueta">Tamaño de etiqueta</span><select className="campo w-auto" value={fmt} onChange={e => setFmt(e.target.value)}>{FORMATOS.map(f => <option key={f.id} value={f.id}>{f.nombre}</option>)}</select></label>
        )}
        {modo === 'rfid' && <>
          <label className="text-sm"><span className="etiqueta">Resolución</span><select className="campo w-auto" value={dpi} onChange={e => setDpi(Number(e.target.value) as 203 | 300)}><option value={203}>203 dpi (8 puntos/mm)</option><option value={300}>300 dpi (12 puntos/mm)</option></select></label>
          {!esPos && <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" className="accent-[#E2A64B]" checked={rfid} onChange={e => setRfid(e.target.checked)} />Grabar el chip RFID</label>}
        </>}
        <div className="ml-auto flex flex-wrap gap-2">
          {modo !== 'rfid' && <button className="btn-primario" onClick={() => window.print()}><Printer size={16} />Imprimir</button>}
          {modo === 'rfid' && <>
            <button className="btn-sec" onClick={() => descargarTexto(`etiquetas-${new Date().toISOString().slice(0, 10)}.zpl`, zpl)}><Download size={16} />Descargar .zpl</button>
            <button className="btn-primario" disabled={enviando} onClick={enviar}><Send size={16} />{enviando ? 'Enviando…' : 'Enviar a la impresora'}</button>
          </>}
        </div>
        {modo === 'termica' && <p className="flex w-full items-start gap-1.5 text-xs text-stone-500"><Info size={13} className="mt-0.5 shrink-0" />En la ventana de impresión elige tu impresora de tickets, tamaño de papel {formato.nombre}, márgenes “Ninguno” y escala 100% (nunca “Ajustar”). Sale una etiqueta por cada activo. Si el QR sale tenue, sube la oscuridad y baja la velocidad en las preferencias de la impresora.</p>}
        {modo === 'rfid' && <p className="flex w-full items-start gap-1.5 text-xs text-stone-500"><Info size={13} className="mt-0.5 shrink-0" />“Enviar a la impresora” usa Zebra Browser Print (gratis, se instala una vez en la PC de la impresora). Si tu impresora es de otra marca, descarga el .zpl y mándalo con su utilidad en modo de emulación ZPL. {rfid && !esPos && 'Cada etiqueta graba en el chip el EPC del activo; los lectores RFID lo reconocen en escaneo e inventario.'}</p>}
        {msg && <div className="w-full"><Aviso tipo={msg.ok ? 'ok' : 'error'}>{msg.t}</Aviso></div>}
      </div>

      {modo === 'hoja' && (
        <div className={`papel grid ${g.grid} gap-2 rounded-xl bg-white p-2 print:p-0`}>
          {items.map(a => (
            <div key={a.id} className={`flex items-center gap-2 rounded border border-stone-300 ${g.caja} break-inside-avoid`}>
              <QRCodeSVG value={a.url} size={g.qr} level="M" marginSize={0} className="shrink-0" />
              <div className={`min-w-0 leading-tight ${g.txt}`}>
                <div className="mb-1 flex items-center gap-1"><MonogramaFirme className="h-[1.3em] w-auto shrink-0 text-black" /><span className="truncate text-stone-500">{a.empresa}</span></div>
                <p className="font-mono text-[1.25em] font-bold">{a.codigo}</p>
                <p className="line-clamp-2">{a.linea1}</p>
                {a.linea2 && <p className="truncate text-stone-500">{a.linea2}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {modo === 'termica' && (
        <div className="papel flex flex-wrap gap-3 rounded-xl bg-white p-3">
          {items.map(etiquetaTermica)}
        </div>
      )}

      {modo === 'termica' && createPortal(<div id="etq-impresion">{items.map(etiquetaTermica)}</div>, document.body)}

      {modo === 'rfid' && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="tarjeta min-w-0 p-4">
            <h2 className="mb-3 text-sm font-semibold">{esPos ? 'Etiquetas' : 'Lo que se graba en cada chip'}</h2>
            <ul className="max-h-[480px] space-y-1 overflow-y-auto text-sm">
              {items.map(a => <li key={a.id} className="flex items-center gap-3 rounded-lg px-2 py-1 hover:bg-stone-50"><span className="w-28 shrink-0 font-mono text-xs text-marca">{a.codigo}</span><span className="min-w-0 flex-1 truncate">{a.linea1}</span>{!esPos && rfid && <span className="hidden font-mono text-[11px] text-stone-500 sm:inline">{a.epc}</span>}</li>)}
            </ul>
          </section>
          <section className="tarjeta min-w-0 p-4">
            <h2 className="mb-3 text-sm font-semibold">ZPL generado</h2>
            <pre className="max-h-[480px] overflow-auto rounded-lg bg-stone-50 p-3 font-mono text-[11px] leading-snug text-stone-600">{zpl.split('^XZ')[0] + '^XZ'}{items.length > 1 ? `\n… y ${items.length - 1} etiqueta(s) más` : ''}</pre>
          </section>
        </div>
      )}
    </div>
  )
}

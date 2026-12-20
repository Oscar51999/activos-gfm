import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Sparkles, SendHorizontal, Mic, MicOff, Bot, Zap, Copy, Check, Volume2, VolumeX, ArrowRight, RotateCcw, ThumbsUp, ThumbsDown, GraduationCap, Boxes, Users, ClipboardSignature, FileClock, Landmark, Wrench, Lightbulb } from 'lucide-react'
import { preguntar, sugerenciasDe, CAPACIDADES, type Respuesta } from '../lib/preguntas'
import { useAuth } from '../lib/auth'
import { registrarPregunta, calificar } from '../lib/conocimiento'
import { EnsenarModal } from './Ensenar'

export type Msg = { id: number; rol: 'usuario' | 'asistente'; texto: string; r?: Omit<Respuesta, 'texto'>; registro?: number | null; util?: boolean | null; pregunta?: string }

// ── Conversación compartida entre la pantalla completa y el botón flotante (se conserva al navegar) ──
const CLAVE = 'gfm.chat'
let msgs: Msg[] = (() => { try { return JSON.parse(sessionStorage.getItem(CLAVE) ?? '[]') as Msg[] } catch { return [] } })()
let pensando = false
const oyentes = new Set<() => void>()
const avisar = () => { try { sessionStorage.setItem(CLAVE, JSON.stringify(msgs.slice(-40))) } catch { /* sin almacenamiento */ } oyentes.forEach(f => f()) }
const suscribir = (f: () => void) => { oyentes.add(f); return () => { oyentes.delete(f) } }
let instantanea = { msgs, pensando }
const leer = () => instantanea
const poner = (m: Msg[], p: boolean) => { msgs = m; pensando = p; instantanea = { msgs, pensando }; avisar() }
export const limpiarChat = () => poner([], false)
let ultimoNuevo = 0   // el mensaje que se "escribe" en pantalla

export async function enviarPregunta(q: string, ctx: Parameters<typeof preguntar>[2] & { perfilId?: string }) {
  const t = q.trim(); if (!t || pensando) return
  const historial = msgs.map(m => ({ rol: m.rol, texto: m.texto }))
  poner([...msgs, { id: Date.now(), rol: 'usuario', texto: t }], true)
  let nuevo: Msg
  try { const { texto, ...r } = await preguntar(t, historial, ctx); nuevo = { id: Date.now() + 1, rol: 'asistente', texto, r, pregunta: t } }
  catch (e) { nuevo = { id: Date.now() + 1, rol: 'asistente', texto: 'No pude contestar: ' + (e as Error).message, r: { fuente: 'local', tema: 'sin_respuesta' }, pregunta: t } }
  ultimoNuevo = nuevo.id
  poner([...msgs, nuevo], false)
  // se guarda la pregunta (para aprender de lo que no supo) y se liga para poder calificarla
  const id = await registrarPregunta(t, nuevo.r?.tema ?? 'datos', ctx?.perfilId).catch(() => null)
  if (id) poner(msgs.map(m => m.id === nuevo.id ? { ...m, registro: id } : m), pensando)
}
function calificarMsg(m: Msg, util: boolean) {
  if (!m.registro) return
  void calificar(m.registro, util)
  poner(msgs.map(x => x.id === m.id ? { ...x, util } : x), pensando)
}

/** Texto con [enlace](#/ruta), **negritas**, ### títulos, listas "- " / "1." y tablas | a | b |. */
export function Formato({ texto }: { texto: string }) {
  const enLinea = (s: string, k: number | string): ReactNode[] => s.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g).filter(Boolean).map((t, i) => {
    const l = t.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
    if (l) return l[2].startsWith('#/') ? <Link key={`${k}-${i}`} to={l[2].slice(1)} className="font-medium text-marca underline-offset-2 hover:underline">{l[1]}</Link> : <a key={`${k}-${i}`} href={l[2]} target="_blank" rel="noreferrer" className="text-marca underline">{l[1]}</a>
    const b = t.match(/^\*\*([^*]+)\*\*$/)
    if (b) return <b key={`${k}-${i}`} className="font-semibold text-tinta">{b[1]}</b>
    return <span key={`${k}-${i}`}>{t}</span>
  })
  const bloques: ReactNode[] = []
  let items: { n: boolean; t: string }[] = [], tabla: string[][] = []
  const cerrar = (k: number) => {
    if (items.length) {
      const num = items[0].n
      bloques.push(<ul key={'u' + k} className="my-1.5 space-y-1">{items.map((x, i) => <li key={i} className="flex gap-2">{num ? <span className="cifra mt-px w-4 shrink-0 text-right text-xs font-semibold text-marca">{i + 1}.</span> : <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-marca" />}<span className="min-w-0">{enLinea(x.t, `${k}-${i}`)}</span></li>)}</ul>); items = []
    }
    if (tabla.length) {
      const [cab, ...filas] = tabla.filter(f => !f.every(c => /^:?-{2,}:?$/.test(c.trim())))
      bloques.push(<div key={'t' + k} className="my-2 overflow-x-auto rounded-xl ring-1 ring-stone-200"><table className="w-full text-xs"><thead className="bg-stone-50 text-left text-stone-500"><tr>{cab.map((c, i) => <th key={i} className="px-2.5 py-1.5 font-medium">{enLinea(c.trim(), `h${i}`)}</th>)}</tr></thead>
        <tbody>{filas.map((f, i) => <tr key={i} className="border-t border-stone-100">{f.map((c, j) => <td key={j} className="px-2.5 py-1.5">{enLinea(c.trim(), `c${i}-${j}`)}</td>)}</tr>)}</tbody></table></div>); tabla = []
    }
  }
  texto.split('\n').forEach((linea, k) => {
    if (/^\s*\|.*\|\s*$/.test(linea)) { if (items.length) cerrar(k); tabla.push(linea.trim().slice(1, -1).split('|')); return }
    if (tabla.length) cerrar(k)
    const li = linea.match(/^\s*(?:[-•]|(\d+)[.)])\s+(.*)$/)
    if (li) { items.push({ n: !!li[1], t: li[2] }); return }
    cerrar(k)
    const h = linea.match(/^\s*#{1,4}\s+(.*)$/)
    if (h) bloques.push(<p key={k} className="mb-1 mt-2 font-semibold text-tinta">{enLinea(h[1], k)}</p>)
    else if (linea.trim()) bloques.push(<p key={k} className="my-1">{enLinea(linea, k)}</p>)
  })
  cerrar(99999)
  return <>{bloques}</>
}

const TONO = { ok: 'text-emerald-700 bg-emerald-50 ring-emerald-200', alerta: 'text-amber-800 bg-amber-50 ring-amber-200', peligro: 'text-red-700 bg-red-50 ring-red-200', neutro: 'text-tinta bg-stone-50 ring-stone-200' }

function Extras({ r, compacto, onPregunta, ultimo }: { r: NonNullable<Msg['r']>; compacto: boolean; onPregunta: (q: string) => void; ultimo: boolean }) {
  const nav = useNavigate()
  const max = r.grafica ? Math.max(1, ...r.grafica.datos.map(d => d.valor)) : 1
  return (
    <div className="mt-2 space-y-2.5">
      {r.kpis?.length ? <div className={`grid gap-1.5 ${compacto ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'}`}>
        {r.kpis.map(k => { const cuerpo = <><span className="cifra block text-lg font-semibold leading-tight">{k.valor}</span><span className="block text-[11px] opacity-80">{k.etiqueta}</span></>
          const cls = `rounded-xl px-3 py-2 text-left ring-1 ring-inset transition ${TONO[k.tono ?? 'neutro']}`
          return k.ruta ? <Link key={k.etiqueta} to={k.ruta} className={`${cls} hover:brightness-95`}>{cuerpo}</Link> : <div key={k.etiqueta} className={cls}>{cuerpo}</div> })}
      </div> : null}
      {r.grafica && r.grafica.datos.length > 0 && <div className="rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200">
        <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-stone-500">{r.grafica.titulo}</p>
        <div className="space-y-1.5">{r.grafica.datos.slice(0, 12).map((d, i) => {
          const fila = <><span className="w-28 shrink-0 truncate text-xs text-stone-600 sm:w-36" title={d.etiqueta}>{d.etiqueta}</span>
            <span className="relative h-5 min-w-0 flex-1 overflow-hidden rounded-md bg-stone-200/60"><span className="absolute inset-y-0 left-0 rounded-md bg-gradient-to-r from-marca/70 to-marca transition-[width] duration-700" style={{ width: `${Math.max(3, d.valor / max * 100)}%`, transitionDelay: `${i * 40}ms` }} /></span>
            <span className="cifra w-16 shrink-0 text-right text-xs font-semibold">{r.grafica!.unidad === 'MXN' ? d.valor.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }) : d.valor.toLocaleString('es-MX')}</span></>
          return d.ruta ? <button key={d.etiqueta} onClick={() => nav(d.ruta!)} className="flex w-full items-center gap-2 rounded-md hover:bg-white">{fila}</button> : <div key={d.etiqueta} className="flex items-center gap-2">{fila}</div> })}</div>
      </div>}
      {r.acciones?.length ? <div className="flex flex-wrap gap-1.5">{r.acciones.map(a => <Link key={a.ruta + a.texto} to={a.ruta} className="inline-flex items-center gap-1 rounded-lg bg-marca px-3 py-1.5 text-xs font-semibold text-[#120D04] hover:brightness-110">{a.texto}<ArrowRight size={13} /></Link>)}</div> : null}
      {ultimo && r.sugerencias?.length ? <div className="flex flex-wrap gap-1.5 pt-0.5">{r.sugerencias.map(s => <button key={s} onClick={() => onPregunta(s)} className="rounded-full border border-marca/40 bg-marca/5 px-3 py-1 text-xs text-stone-700 transition hover:border-marca hover:bg-marca/15 hover:text-tinta">{s}</button>)}</div> : null}
    </div>
  )
}

/** Escribe el texto poco a poco (solo la respuesta recién llegada). */
function useEscribir(texto: string, activo: boolean) {
  const [n, setN] = useState(activo ? 0 : texto.length)
  useEffect(() => {
    if (!activo) { setN(texto.length); return }
    let i = 0; const paso = Math.max(2, Math.ceil(texto.length / 90))
    const t = setInterval(() => { i += paso; setN(Math.min(texto.length, i)); if (i >= texto.length) clearInterval(t) }, 16)
    return () => clearInterval(t)
  }, [texto, activo])
  return { visible: texto.slice(0, n), listo: n >= texto.length, saltar: () => setN(texto.length) }
}

function Burbuja({ m, compacto, ultimo, onPregunta, onEnsenar }: { m: Msg; compacto: boolean; ultimo: boolean; onPregunta: (q: string) => void; onEnsenar?: (q: string) => void }) {
  const { visible, listo, saltar } = useEscribir(m.texto, m.rol === 'asistente' && m.id === ultimoNuevo)
  const [copiado, setCopiado] = useState(false)
  const [hablando, setHablando] = useState(false)
  if (m.rol === 'usuario') return <div className="flex animate-entrar justify-end"><div className={`max-w-[85%] rounded-2xl rounded-br-md bg-marca/15 px-3.5 py-2 text-sm text-tinta ${compacto ? '' : 'sm:px-4 sm:py-2.5'}`}>{m.texto}</div></div>
  const plano = m.texto.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*/g, '')
  function copiar() { navigator.clipboard?.writeText(plano).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500) }).catch(() => {}) }
  function hablar() {
    const s = window.speechSynthesis; if (!s) return
    if (hablando) { s.cancel(); setHablando(false); return }
    const u = new SpeechSynthesisUtterance(plano.replace(/^- /gm, '')); u.lang = 'es-MX'; u.rate = 1.05; u.onend = () => setHablando(false)
    s.cancel(); s.speak(u); setHablando(true)
  }
  return (
    <div className="flex animate-entrar gap-2.5" onClick={listo ? undefined : saltar}>
      {!compacto && <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#EBB866] to-[#CF9336] text-[#120D04]"><Bot size={16} /></span>}
      <div className="group min-w-0 max-w-[92%] flex-1">
        <div className={`rounded-2xl rounded-tl-md px-3.5 py-2.5 text-sm leading-relaxed text-stone-600 ring-1 ring-stone-200 ${compacto ? 'bg-stone-50' : 'tarjeta !rounded-2xl !rounded-tl-md sm:px-4'}`}>
          <Formato texto={visible} />{!listo && <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-marca align-middle" />}
          {listo && m.r && <Extras r={m.r} compacto={compacto} onPregunta={onPregunta} ultimo={ultimo} />}
          {listo && onEnsenar && m.pregunta && (m.r?.tema === 'sin_respuesta' || m.util === false) && (
            <button onClick={() => onEnsenar(m.pregunta!)} className="mt-2.5 flex w-full items-center gap-2 rounded-xl border border-dashed border-marca/60 bg-marca/5 px-3 py-2 text-left text-xs text-stone-700 transition hover:bg-marca/15">
              <GraduationCap size={16} className="shrink-0 text-marca" /><span><b>Enséñale la respuesta</b><span className="block text-stone-500">La próxima vez que alguien pregunte esto, la sabrá.</span></span></button>)}
        </div>
        {listo && <div className="mt-1 flex items-center gap-1 pl-1 text-[10px] uppercase tracking-wider text-stone-400">
          {m.r?.fuente === 'local' ? <span className="inline-flex items-center gap-1" title="Contestó el intérprete del sistema, sin IA y sin costo"><Zap size={10} />Respuesta al instante</span> : <span className="inline-flex items-center gap-1"><Sparkles size={10} />IA</span>}
          <span className="flex-1" />
          {m.registro && (m.util == null
            ? <><button onClick={() => calificarMsg(m, true)} className="rounded p-1 hover:bg-stone-100 hover:text-emerald-700" aria-label="Me sirvió" title="Me sirvió"><ThumbsUp size={12} /></button>
                <button onClick={() => calificarMsg(m, false)} className="rounded p-1 hover:bg-stone-100 hover:text-red-700" aria-label="No me sirvió" title="No me sirvió (el administrador se lo enseña)"><ThumbsDown size={12} /></button></>
            : <span className={`normal-case tracking-normal ${m.util ? 'text-emerald-700' : 'text-stone-500'}`}>{m.util ? '¡Gracias!' : 'Gracias, lo aprenderá'}</span>)}
          <button onClick={copiar} className="rounded p-1 hover:bg-stone-100 hover:text-tinta" aria-label="Copiar respuesta" title="Copiar">{copiado ? <Check size={12} /> : <Copy size={12} />}</button>
          {'speechSynthesis' in window && <button onClick={hablar} className="rounded p-1 hover:bg-stone-100 hover:text-tinta" aria-label="Leer en voz alta" title="Leer en voz alta">{hablando ? <VolumeX size={12} /> : <Volume2 size={12} />}</button>}
        </div>}
      </div>
    </div>
  )
}

const FRASES = ['Buscando en la base…', 'Revisando permisos…', 'Juntando los datos…', 'Casi listo…']
function Pensando({ compacto }: { compacto: boolean }) {
  const [i, setI] = useState(0)
  useEffect(() => { const t = setInterval(() => setI(x => (x + 1) % FRASES.length), 900); return () => clearInterval(t) }, [])
  return <div className="flex items-center gap-2.5 text-sm text-stone-500">
    {!compacto && <span className="grid h-8 w-8 place-items-center rounded-full bg-marca/15"><Sparkles size={15} className="animate-pulse text-marca" /></span>}
    <span className="flex items-center gap-1">{[0, 1, 2].map(k => <span key={k} className="h-1.5 w-1.5 animate-bounce rounded-full bg-marca" style={{ animationDelay: `${k * 120}ms` }} />)}</span>
    <span className="text-xs">{FRASES[i]}</span>
  </div>
}

const ICONOS: Record<string, typeof Boxes> = { Activos: Boxes, Personas: Users, Resguardos: ClipboardSignature, Vencimientos: FileClock, Inmuebles: Landmark, Operación: Wrench, '¿Cómo se hace?': Lightbulb }

type Reconocimiento = { lang: string; interimResults: boolean; start: () => void; stop: () => void; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void }

/** El chat del asistente. `compacto` = ventana flotante. */
export default function Chat({ compacto = false, enfocar = false }: { compacto?: boolean; enfocar?: boolean }) {
  const { msgs: lista, pensando: ocupado } = useSyncExternalStore(suscribir, leer)
  const { perfil, puedeVer, esAdmin } = useAuth()
  const loc = useLocation()
  const [texto, setTexto] = useState('')
  const [ensenar, setEnsenar] = useState<string | null>(null)
  const [oyendo, setOyendo] = useState(false)
  const fin = useRef<HTMLDivElement>(null)
  const entrada = useRef<HTMLInputElement>(null)
  const rec = useRef<Reconocimiento | null>(null)
  const W = window as unknown as { SpeechRecognition?: new () => Reconocimiento; webkitSpeechRecognition?: new () => Reconocimiento }
  const Voz = W.SpeechRecognition ?? W.webkitSpeechRecognition
  const pagina = compacto ? loc.pathname : '/'
  const ctx = { puede: puedeVer, nombre: perfil?.nombre, pagina: loc.pathname, perfilId: perfil?.id }
  useEffect(() => { fin.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [lista.length, ocupado])
  // mientras la respuesta se "escribe" y aparecen sus gráficas, la vista la sigue
  const zona = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const z = zona.current; if (!z) return
    let pend = 0
    const o = new MutationObserver(() => { if (Date.now() - ultimoNuevo > 6000 || pend) return; pend = requestAnimationFrame(() => { pend = 0; fin.current?.scrollIntoView({ block: 'end' }) }) })
    o.observe(z, { childList: true, subtree: true, characterData: true })
    return () => { o.disconnect(); if (pend) cancelAnimationFrame(pend) }
  }, [])
  useEffect(() => { if (enfocar) setTimeout(() => entrada.current?.focus(), 60) }, [enfocar])

  const enviar = (q = texto) => { if (!q.trim()) return; setTexto(''); void enviarPregunta(q, ctx) }
  function dictar() {
    if (!Voz) return
    if (oyendo) { rec.current?.stop(); return }
    const r = new Voz(); r.lang = 'es-MX'; r.interimResults = false
    r.onresult = e => { const t = e.results[0][0].transcript; enviar(t) }
    r.onend = () => setOyendo(false)
    rec.current = r; setOyendo(true)
    try { r.start() } catch { setOyendo(false) }
  }
  const ultimaPregunta = [...lista].reverse().find(m => m.rol === 'usuario')?.texto
  const nombre = perfil?.nombre?.split(' ')[0]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={zona} className={`min-h-0 flex-1 space-y-4 ${compacto ? 'overflow-y-auto px-3 py-3' : ''}`}>
        {lista.length === 0 && (compacto ? (
          <div className="space-y-2">
            <p className="text-sm"><b>¡Hola{nombre ? `, ${nombre}` : ''}!</b> <span className="text-stone-500">Pregúntame de activos, personas, vencimientos o cómo se hace algo.</span></p>
            {sugerenciasDe(pagina).map(s => <button key={s} onClick={() => enviar(s)} className="block w-full rounded-xl border border-stone-200 px-3 py-2 text-left text-sm text-stone-600 transition hover:border-marca/50 hover:bg-marca/5 hover:text-tinta">{s}</button>)}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-lg">¡Hola{nombre ? `, ${nombre}` : ''}! <span className="text-stone-500">¿En qué te ayudo hoy?</span></p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {CAPACIDADES.filter(c => puedeVer(c.ruta)).map((c, i) => { const I = ICONOS[c.titulo] ?? Sparkles
                return <div key={c.titulo} className="tarjeta animate-entrar p-3" style={{ animationDelay: `${i * 50}ms` }}>
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><span className="grid h-7 w-7 place-items-center rounded-lg bg-marca/10 text-marca"><I size={15} /></span>{c.titulo}</p>
                  <div className="space-y-1">{c.ejemplos.map(e => <button key={e} onClick={() => enviar(e)} className="block w-full rounded-lg px-2 py-1.5 text-left text-[13px] text-stone-600 transition hover:bg-marca/10 hover:text-tinta">{e}</button>)}</div>
                </div> })}
            </div>
          </div>
        ))}
        {lista.map((m, i) => <Burbuja key={m.id} m={m} compacto={compacto} ultimo={i === lista.length - 1} onPregunta={q => enviar(q)} onEnsenar={esAdmin ? setEnsenar : undefined} />)}
        {ocupado && <Pensando compacto={compacto} />}
        <div ref={fin} />
      </div>

      <form onSubmit={e => { e.preventDefault(); enviar() }}
        className={compacto ? 'flex items-center gap-1.5 border-t border-stone-200 p-2' : 'sticky bottom-24 mt-6 flex items-center gap-2 rounded-2xl border border-stone-300 bg-panel/95 p-2 shadow-[0_0_40px_-16px_rgb(226_166_75/.5)] backdrop-blur lg:bottom-4'}>
        <input ref={entrada} className="min-w-0 flex-1 bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-stone-400" value={texto}
          onChange={e => setTexto(e.target.value)} onKeyDown={e => { if (e.key === 'ArrowUp' && !texto && ultimaPregunta) { e.preventDefault(); setTexto(ultimaPregunta) } }}
          placeholder={oyendo ? 'Te escucho…' : compacto ? 'Pregunta lo que sea…' : '¿Qué tiene asignado Luis Adrián? · ¿Cómo grabo un NFC?'} autoFocus={!compacto} />
        {ultimaPregunta && !texto && !ocupado && <button type="button" onClick={() => enviar(ultimaPregunta)} className="grid h-9 w-9 place-items-center rounded-xl text-stone-400 hover:text-marca" title="Preguntar de nuevo" aria-label="Preguntar de nuevo"><RotateCcw size={15} /></button>}
        {Voz && <button type="button" onClick={dictar} className={`grid h-9 w-9 place-items-center rounded-xl border transition ${oyendo ? 'animate-pulso border-red-400 text-red-500' : 'border-stone-300 text-stone-500 hover:text-marca'}`} aria-label="Dictar" title="Dictar con la voz">{oyendo ? <MicOff size={16} /> : <Mic size={16} />}</button>}
        <button className="btn-primario !h-9 !px-3 !shadow-none" disabled={!texto.trim() || ocupado} aria-label="Preguntar"><SendHorizontal size={16} /></button>
      </form>
      {ensenar != null && <EnsenarModal pregunta={ensenar} onCerrar={() => setEnsenar(null)} onListo={() => setEnsenar(null)} />}
    </div>
  )
}

/** ¿Hay conversación? (para mostrar el botón de limpiar) */
export function useHayChat() { return useSyncExternalStore(suscribir, leer).msgs.length > 0 }

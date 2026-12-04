import { useEffect, useState } from 'react'
import { Share, PlusSquare, X, Smartphone, CheckCircle2, Download, ExternalLink } from 'lucide-react'

export const esAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
/** Navegador dentro de otra app (WhatsApp, Facebook, Instagram…): ahí Android no deja instalar. */
const enOtraApp = () => /; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\/|Telegram|LinkedInApp|Snapchat|MicroMessenger/i.test(navigator.userAgent)
const esSamsung = () => /SamsungBrowser/i.test(navigator.userAgent)
const esChrome = () => /Chrome\/\d/i.test(navigator.userAgent) && !/EdgA|OPR|SamsungBrowser|MiuiBrowser|HuaweiBrowser|YaBrowser|Firefox/i.test(navigator.userAgent)
/** Abre esta misma página en Chrome (Android). */
const ligaChrome = () => `intent://${location.host}${location.pathname}${location.hash}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(location.href)};end`
export const esIOS = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent)
export const instalada = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true)
const leer = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* sin almacenamiento */ } }

/** Cómo instalar el ERP como app en el celular (iPhone y Android). */
export function InstruccionesInstalar() {
  if (instalada()) return <p className="mt-2 flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 size={16} />Ya la estás usando como app.</p>
  return (
    <div className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
      <div className="rounded-xl border border-stone-200 p-3">
        <p className="mb-1 font-medium">iPhone (Safari)</p>
        <ol className="list-decimal space-y-1 pl-5 text-stone-600">
          <li>Toca <Share size={13} className="inline -mt-0.5" /> <b>Compartir</b> abajo en Safari.</li>
          <li>Elige <PlusSquare size={13} className="inline -mt-0.5" /> <b>Agregar a inicio</b> y luego <b>Agregar</b>.</li>
          <li>Abre la app desde el ícono e inicia sesión.</li>
        </ol>
        <p className="mt-2 text-xs text-stone-500">Ojo: al acercar un sticker NFC el iPhone abre <b>Safari</b>, no la app. Inicia sesión también una vez en Safari para ver la ficha completa al escanear.</p>
      </div>
      <div className="rounded-xl border border-stone-200 p-3">
        <p className="mb-1 font-medium">Android (Chrome)</p>
        <ol className="list-decimal space-y-1 pl-5 text-stone-600">
          <li>Toca el menú <b>⋮</b> de Chrome.</li>
          <li>Elige <b>Instalar app</b> (o “Agregar a pantalla principal”).</li>
          <li>Ábrela desde el ícono. Los stickers NFC abren directo la app.</li>
        </ol>
      </div>
    </div>
  )
}

/** Aviso para instalar la app: en Android con botón nativo; en iPhone con instrucciones. */
export function SugerenciaInstalar() {
  const [ver, setVer] = useState(() => (esIOS() || esAndroid()) && !instalada() && leer('gfm.instalar.oculto') !== '1')
  if (!ver) return null
  if (esAndroid()) return <InstalarAndroid onCerrar={() => { guardar('gfm.instalar.oculto', '1'); setVer(false) }} />
  return (
    <div className="no-print mb-4 flex items-start gap-3 rounded-2xl border border-marca/30 bg-marca/10 p-3 text-sm">
      <Smartphone size={18} className="mt-0.5 shrink-0 text-marca" />
      <p className="min-w-0 flex-1">Instala el ERP en tu iPhone: toca <Share size={13} className="inline -mt-0.5" /> <b>Compartir</b> → <b>Agregar a inicio</b>. Tendrás su ícono y la sesión siempre abierta.</p>
      <button aria-label="Cerrar" className="text-stone-400 hover:text-tinta" onClick={() => { guardar('gfm.instalar.oculto', '1'); setVer(false) }}><X size={16} /></button>
    </div>
  )
}

type Aviso = { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> }
/** Android: si Chrome lo permite, botón "Instalar app" (ventana nativa). Si no, indica cómo hacerlo según el navegador. */
function InstalarAndroid({ onCerrar }: { onCerrar: () => void }) {
  const [aviso, setAviso] = useState<Aviso | null>(() => (window as unknown as { __instalar?: Aviso }).__instalar ?? null)
  const [hecho, setHecho] = useState(false)
  const [ayuda, setAyuda] = useState(false)
  useEffect(() => {
    const f = () => setAviso((window as unknown as { __instalar?: Aviso }).__instalar ?? null)
    const ok = () => setHecho(true)
    window.addEventListener('gfm-instalable', f); window.addEventListener('appinstalled', ok)
    return () => { window.removeEventListener('gfm-instalable', f); window.removeEventListener('appinstalled', ok) }
  }, [])
  async function instalar() {
    if (!aviso) return
    await aviso.prompt()
    const r = await aviso.userChoice?.catch(() => null)
    ;(window as unknown as { __instalar?: Aviso }).__instalar = undefined; setAviso(null)
    if (r?.outcome === 'accepted') setHecho(true)
  }
  if (hecho) return <div className="no-print mb-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"><CheckCircle2 size={18} />¡Listo! Busca el ícono de Grupo Firme en tu pantalla de inicio.</div>
  const otraApp = enOtraApp()
  return (
    <div className="no-print mb-4 rounded-2xl border border-marca/40 bg-marca/10 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Smartphone size={20} className="shrink-0 text-marca" />
        <p className="min-w-0 flex-1"><b>Instala la app en tu celular</b><span className="block text-xs text-stone-600">Tendrás el ícono en tu pantalla, la sesión abierta y los avisos de solicitudes.</span></p>
        {otraApp
          ? <a href={ligaChrome()} className="btn-primario !py-2 text-sm"><ExternalLink size={16} />Abrir en Chrome</a>
          : aviso
            ? <button className="btn-primario !py-2 text-sm" onClick={instalar}><Download size={16} />Instalar app</button>
            : <button className="btn-primario !py-2 text-sm" onClick={() => setAyuda(a => !a)}><Download size={16} />Cómo instalar</button>}
        <button aria-label="Cerrar" className="text-stone-400 hover:text-tinta" onClick={onCerrar}><X size={16} /></button>
      </div>
      {otraApp && <p className="mt-2 text-xs text-stone-600">Abriste la liga desde otra app (WhatsApp, Facebook…). Ahí no se puede instalar: ábrela en Chrome. Si no abre, toca <b>⋮</b> → <b>Abrir en el navegador</b>.</p>}
      {!otraApp && !aviso && ayuda && (
        <div className="mt-3 space-y-2 text-xs text-stone-700">
          {esSamsung()
            ? <p><b>Samsung Internet:</b> toca el menú <b>≡</b> (abajo) → <b>Agregar página a</b> → <b>Pantalla de inicio</b>.</p>
            : <p><b>Chrome:</b> toca <b>⋮</b> (arriba a la derecha) → <b>Instalar app</b> o <b>Agregar a pantalla principal</b> → <b>Instalar</b>.</p>}
          {!esChrome() && <p>Si tu navegador no lo permite, ábrela en Chrome: <a href={ligaChrome()} className="font-semibold text-marca underline">Abrir en Chrome</a>.</p>}
          <p className="text-stone-500">En celulares Huawei sin Google, usa “Agregar a pantalla principal” del menú del navegador; funciona igual.</p>
        </div>
      )}
    </div>
  )
}

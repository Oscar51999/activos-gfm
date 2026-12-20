import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Sparkles, X, Maximize2, Trash2 } from 'lucide-react'
import Chat, { limpiarChat, useHayChat } from './Chat'

/** “Pregúntale” siempre a la mano: botón flotante abajo a la derecha. Comparte la conversación con la pantalla completa. */
export default function AsistenteFlotante() {
  const [abierto, setAbierto] = useState(false)
  const hay = useHayChat()
  const loc = useLocation()
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setAbierto(a => !a) }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  if (loc.pathname === '/preguntar') return null
  return (
    <div className="no-print fixed bottom-24 right-4 z-40 flex flex-col items-end gap-3 lg:bottom-6 lg:right-6">
      {abierto && (
        <section role="dialog" aria-label="Pregúntale al sistema"
          className="flex h-[min(620px,calc(100dvh-11rem))] w-[min(420px,calc(100vw-2rem))] animate-entrar flex-col overflow-hidden rounded-2xl border border-stone-300 bg-panel shadow-2xl">
          <header className="flex items-center gap-2 border-b border-stone-200 px-4 py-3">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-marca/15 text-marca"><Sparkles size={15} /></span>
            <div className="min-w-0 flex-1 leading-tight"><p className="text-sm font-semibold">Pregúntale</p><p className="text-[11px] text-stone-500">Datos en vivo y cómo se hace cada cosa · Ctrl+J</p></div>
            {hay && <button onClick={limpiarChat} className="grid h-8 w-8 place-items-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-tinta" aria-label="Nueva conversación" title="Nueva conversación"><Trash2 size={15} /></button>}
            <Link to="/preguntar" onClick={() => setAbierto(false)} className="grid h-8 w-8 place-items-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-tinta" aria-label="Abrir en pantalla completa" title="Pantalla completa"><Maximize2 size={15} /></Link>
            <button onClick={() => setAbierto(false)} className="grid h-8 w-8 place-items-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-tinta" aria-label="Cerrar"><X size={16} /></button>
          </header>
          <Chat compacto enfocar={abierto} />
        </section>
      )}
      <button onClick={() => setAbierto(a => !a)} aria-label={abierto ? 'Cerrar asistente' : 'Pregúntale al sistema'} title="Pregúntale (Ctrl+J)"
        className="group relative grid h-14 w-14 place-items-center rounded-full bg-gradient-to-b from-[#EBB866] to-[#CF9336] text-[#120D04] shadow-[0_10px_30px_-8px_rgb(0_0_0/.5)] ring-4 ring-fondo transition hover:scale-105">
        {!abierto && !hay && <span className="absolute inset-0 animate-ping rounded-full bg-marca/30 [animation-duration:3s]" />}
        {abierto ? <X size={22} /> : <Sparkles size={22} className="relative" />}
      </button>
    </div>
  )
}

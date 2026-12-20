import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Sparkles, Trash2 } from 'lucide-react'
import Chat, { enviarPregunta, limpiarChat, useHayChat } from '../components/Chat'
import { useAuth } from '../lib/auth'

export { Formato } from '../components/Chat'

/** Pregúntale al sistema en español: datos en vivo (según tus permisos) y cómo se hace cada cosa. */
export default function Preguntar() {
  const hay = useHayChat()
  const { perfil, puedeVer } = useAuth()
  const [sp, setSp] = useSearchParams()
  useEffect(() => { const q = sp.get('q'); if (q) { setSp({}, { replace: true }); void enviarPregunta(q, { puede: puedeVer, nombre: perfil?.nombre, pagina: '/preguntar' }) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mx-auto flex max-w-4xl flex-col" style={{ minHeight: 'calc(100dvh - 12rem)' }}>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-marca/30 bg-marca/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[.16em] text-marca"><Sparkles size={12} />Asistente</p>
          <h1 className="text-2xl font-semibold sm:text-3xl">Pregúntale al sistema</h1>
          <p className="mt-1 text-sm text-stone-500">Escribe o dicta. Consulta en vivo lo que tus permisos te dejan ver, te arma gráficas y te explica cómo se hace cada cosa.</p>
        </div>
        {hay && <button className="btn-sec !px-3 text-xs" onClick={limpiarChat}><Trash2 size={14} />Nueva conversación</button>}
      </div>
      <Chat />
    </div>
  )
}

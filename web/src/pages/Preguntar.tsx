import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Sparkles, Trash2, MessagesSquare, GraduationCap } from 'lucide-react'
import { PanelEnsenar } from '../components/Ensenar'
import Chat, { enviarPregunta, limpiarChat, useHayChat } from '../components/Chat'
import { useAuth } from '../lib/auth'

export { Formato } from '../components/Chat'

/** Pregúntale al sistema en español: datos en vivo (según tus permisos) y cómo se hace cada cosa. */
export default function Preguntar() {
  const hay = useHayChat()
  const { perfil, puedeVer, esAdmin } = useAuth()
  const [vista, setVista] = useState<'chat' | 'ensenar'>(() => { try { return sessionStorage.getItem('gfm.chat.vista') === 'ensenar' ? 'ensenar' : 'chat' } catch { return 'chat' } })
  const cambiar = (v: 'chat' | 'ensenar') => { setVista(v); try { sessionStorage.setItem('gfm.chat.vista', v) } catch { /* nada */ } }
  const [sp, setSp] = useSearchParams()
  useEffect(() => { const q = sp.get('q'); if (q) { setSp({}, { replace: true }); void enviarPregunta(q, { puede: puedeVer, nombre: perfil?.nombre, pagina: '/preguntar', perfilId: perfil?.id }) } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mx-auto flex max-w-4xl flex-col" style={{ minHeight: 'calc(100dvh - 12rem)' }}>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-marca/30 bg-marca/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[.16em] text-marca"><Sparkles size={12} />Asistente</p>
          <h1 className="text-2xl font-semibold sm:text-3xl">Pregúntale al sistema</h1>
          <p className="mt-1 text-sm text-stone-500">Escribe o dicta. Consulta en vivo lo que tus permisos te dejan ver, te arma gráficas y te explica cómo se hace cada cosa.</p>
        </div>
        {hay && vista === 'chat' && <button className="btn-sec !px-3 text-xs" onClick={limpiarChat}><Trash2 size={14} />Nueva conversación</button>}
      </div>
      {esAdmin && <div className="mb-5 flex gap-1.5">
        {([['chat', 'Conversación', MessagesSquare], ['ensenar', 'Enséñale', GraduationCap]] as const).map(([k, t, I]) => (
          <button key={k} onClick={() => cambiar(k)} className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm ring-1 ring-inset transition ${vista === k ? 'bg-marca/15 text-marca ring-marca/40' : 'text-stone-600 ring-stone-200 hover:text-tinta'}`}><I size={15} />{t}</button>))}
      </div>}
      {vista === 'ensenar' && esAdmin ? <PanelEnsenar /> : <Chat />}
    </div>
  )
}

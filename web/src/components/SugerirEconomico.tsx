import { useEffect, useState } from 'react'
import { Hash, Sparkles } from 'lucide-react'
import { supabase } from '../lib/supabase'

/** Prefijos de número económico por tipo de bien (los que ya se usaban: V, MP, IT; el resto, propuesta del Departamento de TICS). */
export const PREFIJOS: { p: string; t: string; raiz: RegExp }[] = [
  { p: 'V', t: 'Vehículos', raiz: /veh[ií]culo/i },
  { p: 'MP', t: 'Maquinaria pesada', raiz: /maquinaria pesada/i },
  { p: 'ML', t: 'Maquinaria ligera y equipo menor', raiz: /maquinaria ligera/i },
  { p: 'HE', t: 'Otras herramientas', raiz: /herramienta/i },
  { p: 'EC', t: 'Equipo de cómputo', raiz: /inform[aá]tic|c[oó]mputo/i },
  { p: 'ET', t: 'Equipo topográfico', raiz: /topogr/i },
  { p: 'MB', t: 'Mobiliario', raiz: /mobiliario/i },
  { p: 'IT', t: 'Infraestructura temporal', raiz: /infraestructura/i },
  { p: 'RM', t: 'Remolques', raiz: /remolque/i },
  { p: 'CA', t: 'Equipo de carreras', raiz: /carreras/i },
  { p: 'BC', t: 'Bienes en custodia', raiz: /custodia/i },
  { p: 'AI', t: 'Activos intangibles', raiz: /intangible/i },
]

type Cat = { id: string; nombre: string; padre_id: string | null }
let cacheCats: Promise<Cat[]> | null = null
const categorias = () => (cacheCats ??= Promise.resolve(supabase.from('categorias').select('id,nombre,padre_id').then(({ data }) => (data as Cat[]) ?? [])))

/** Prefijo sugerido según la categoría (busca su tipo raíz). */
export async function prefijoDeCategoria(categoriaId: string | null | undefined) {
  if (!categoriaId) return null
  const cs = await categorias()
  let c = cs.find(x => x.id === categoriaId)
  while (c?.padre_id) c = cs.find(x => x.id === c!.padre_id) ?? c
  if (!c) return null
  return PREFIJOS.find(x => x.raiz.test(c!.nombre))?.p ?? null
}

/** Siguiente número libre de un prefijo en todo el grupo (V-076…). */
export async function siguienteEconomico(prefijo: string) {
  const { data } = await supabase.rpc('siguiente_economico', { p_prefijo: prefijo })
  return (data as string | null) ?? null
}
/** Suma n al número: V-076 + 2 → V-078 (mismo ancho). */
export function masEconomico(base: string, n: number) {
  const m = base.match(/^([A-Z]+-)(\d+)$/)
  return m ? m[1] + String(Number(m[2]) + n).padStart(m[2].length, '0') : base
}

/** Botones debajo del campo: el número sugerido para su categoría y otros prefijos. */
export function SugerirEconomico({ categoriaId, onElegir, texto = 'Usar' }: { categoriaId: string | null | undefined; onElegir: (numero: string) => void; texto?: string }) {
  const [pref, setPref] = useState<string | null>(null)
  const [sig, setSig] = useState<string | null>(null)
  const [otro, setOtro] = useState('')
  useEffect(() => { let vivo = true; prefijoDeCategoria(categoriaId).then(p => { if (vivo) setPref(p) }); return () => { vivo = false } }, [categoriaId])
  useEffect(() => { let vivo = true; setSig(null); if (pref) siguienteEconomico(pref).then(s => { if (vivo) setSig(s) }); return () => { vivo = false } }, [pref])
  async function elegirOtro(p: string) { setOtro(''); if (!p) return; const s = await siguienteEconomico(p); if (s) onElegir(s) }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
      {sig && <button type="button" onClick={() => onElegir(sig)} className="inline-flex items-center gap-1 rounded-full border border-marca/50 bg-marca/10 px-2.5 py-1 font-mono text-marca hover:bg-marca/20" title={`Siguiente libre para ${PREFIJOS.find(x => x.p === pref)?.t ?? pref}`}><Sparkles size={12} />{texto} {sig}</button>}
      <label className="inline-flex items-center gap-1 text-stone-500"><Hash size={12} />
        <select className="rounded-md border border-stone-300 bg-transparent px-1.5 py-0.5 text-xs" value={otro} onChange={e => elegirOtro(e.target.value)} aria-label="Otro prefijo">
          <option value="">{sig ? 'Otro prefijo…' : 'Sugerir número…'}</option>
          {PREFIJOS.map(x => <option key={x.p} value={x.p}>{x.p} · {x.t}</option>)}
        </select>
      </label>
    </div>
  )
}

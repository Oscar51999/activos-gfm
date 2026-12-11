import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Building2, KeyRound } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Encabezado, Cargando } from '../components/ui'
import { iconoCategoria } from '../components/FotoActivo'

type Cat = { id: string; nombre: string; padre_id: string | null }
type Tarjeta = { clave: string; titulo: string; sub: string; to: string; total: number | null; color: [string, string]; icono: ReturnType<typeof iconoCategoria>; hijos: { id: string; nombre: string; n: number; to: string }[] }

// Orden y colores de las tarjetas (como el catálogo de Bienes Patrimoniales).
const ORDEN: [string, string, [string, string]][] = [
  ['Inmuebles', 'Catálogo de inmuebles', ['#44403c', '#78716c']],
  ['Remolques', 'Catálogo de remolques', ['#92400e', '#d97706']],
  ['Vehículos', 'Catálogo de vehículos', ['#075985', '#0284c7']],
  ['Maquinaria Pesada', 'Catálogo de maquinaria pesada', ['#a16207', '#eab308']],
  ['Maquinaria Ligera y Equipo Menor', 'Catálogo de maquinaria ligera y equipo menor', ['#c2410c', '#f97316']],
  ['Otras Herramientas', 'Catálogo de otras herramientas', ['#854d0e', '#ca8a04']],
  ['Equipo Topográfico', 'Catálogo de equipo topográfico', ['#0f766e', '#14b8a6']],
  ['Equipo Informático', 'Catálogo de equipo informático', ['#4338ca', '#6366f1']],
  ['Mobiliario', 'Catálogo de mobiliario', ['#9f1239', '#e11d48']],
  ['Infraestructura Temporal', 'Catálogo de infraestructura temporal', ['#3f6212', '#65a30d']],
  ['Activos Intangibles', 'Catálogo de activos intangibles', ['#5b21b6', '#7c3aed']],
  ['Bienes en Custodia', 'Catálogo de bienes en custodia', ['#334155', '#64748b']],
  ['Equipo de carreras', 'Catálogo de equipo de carreras', ['#b91c1c', '#ef4444']],
]

/** Bienes Patrimoniales: una tarjeta por tipo de bien; cada una abre su catálogo (Inmuebles y Licencias abren su módulo). */
export default function BienesPatrimoniales() {
  const [cats, setCats] = useState<Cat[] | null>(null)
  const [conteo, setConteo] = useState<Map<string, number>>(new Map())
  const [inmuebles, setInmuebles] = useState<number | null>(null)
  const [licencias, setLicencias] = useState<number | null>(null)

  useEffect(() => {
    supabase.from('categorias').select('id,nombre,padre_id').eq('activo', true).order('nombre').then(({ data }) => setCats((data as Cat[]) ?? []))
    supabase.from('activos').select('categoria_id').neq('estatus', 'baja').limit(20000).then(({ data }) => {
      const m = new Map<string, number>(); (data as { categoria_id: string }[] ?? []).forEach(a => m.set(a.categoria_id, (m.get(a.categoria_id) ?? 0) + 1)); setConteo(m)
    })
    supabase.from('inmuebles').select('id', { count: 'exact', head: true }).eq('activo', true).then(({ count }) => setInmuebles(count ?? 0))
    supabase.from('licencias_software').select('id', { count: 'exact', head: true }).eq('activo', true).then(({ count }) => setLicencias(count ?? 0))
  }, [])

  const tarjetas = useMemo<Tarjeta[]>(() => {
    if (!cats) return []
    const raices = cats.filter(c => !c.padre_id)
    const deRaiz = (r: Cat, sub: string, color: [string, string]): Tarjeta => {
      const hijos = cats.filter(c => c.padre_id === r.id).map(h => ({ id: h.id, nombre: h.nombre, n: conteo.get(h.id) ?? 0, to: `/activos?tipo=${r.id}&categoria=${h.id}` }))
      if (r.nombre === 'Activos Intangibles') hijos.push({ id: 'licencias', nombre: 'Licencias', n: licencias ?? 0, to: '/licencias' })
      const total = (conteo.get(r.id) ?? 0) + hijos.reduce((s, h) => s + h.n, 0)
      return { clave: r.id, titulo: r.nombre, sub, to: `/activos?tipo=${r.id}`, total, color, icono: iconoCategoria(r.nombre), hijos }
    }
    const lista: Tarjeta[] = []
    for (const [nombre, sub, color] of ORDEN) {
      if (nombre === 'Inmuebles') { lista.push({ clave: 'inm', titulo: 'Inmuebles', sub, to: '/inmuebles', total: inmuebles, color, icono: Building2, hijos: [] }); continue }
      const r = raices.find(c => c.nombre.toLowerCase() === nombre.toLowerCase())
      if (r) lista.push(deRaiz(r, sub, color))
    }
    for (const r of raices) if (!lista.some(t => t.clave === r.id)) lista.push(deRaiz(r, `Catálogo de ${r.nombre.toLowerCase()}`, ['#57534e', '#a8a29e']))
    return lista
  }, [cats, conteo, inmuebles, licencias])

  if (!cats) return <Cargando />
  return (
    <div>
      <Encabezado titulo="Bienes Patrimoniales" sub="Todo lo que posee el grupo, por tipo de bien. Toca una tarjeta para abrir su catálogo." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {tarjetas.map(t => {
          const I = t.icono
          return (
            <div key={t.clave} className="tarjeta flex flex-col overflow-hidden !p-0">
              <Link to={t.to} className="group relative flex h-28 items-end p-4" style={{ background: `linear-gradient(135deg, ${t.color[0]}, ${t.color[1]})`, color: '#fff' }}>
                <I size={76} strokeWidth={1.2} color="#fff" className="absolute right-3 top-3 opacity-25 transition group-hover:scale-105 group-hover:opacity-35" />
                <div className="relative pr-14">
                  <p className="text-lg font-semibold leading-tight" style={{ color: '#fff' }}>{t.titulo}</p>
                  <p className="text-xs" style={{ color: 'rgb(255 255 255 / .82)' }}>{t.sub}</p>
                </div>
                <span className="absolute right-4 bottom-4 rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums" style={{ background: 'rgb(0 0 0 / .22)', color: '#fff' }}>{t.total == null ? '…' : t.total.toLocaleString('es-MX')}</span>
              </Link>
              <div className="flex flex-1 flex-col gap-3 p-4">
                {t.clave === 'inm'
                  ? <p className="text-xs text-stone-500">Terrenos, oficinas corporativas, bodegas, talleres, campamentos, patios de maquinaria, casas para personal y edificaciones en proceso.</p>
                  : <div className="flex flex-wrap gap-1.5">
                    {t.hijos.map(h => (
                      <Link key={h.id} to={h.to} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs ring-1 ring-inset ${h.n ? 'text-tinta ring-stone-300 hover:text-marca hover:ring-marca/40' : 'text-stone-400 ring-stone-200 hover:text-tinta'}`}>
                        {h.id === 'licencias' && <KeyRound size={11} />}{h.nombre}{h.n > 0 && <span className="tabular-nums text-stone-500">· {h.n}</span>}
                      </Link>
                    ))}
                    {!t.hijos.length && <span className="text-xs text-stone-400">Sin subcategorías</span>}
                  </div>}
                <Link to={t.to} className="mt-auto inline-flex items-center gap-1 self-start text-xs font-medium text-marca hover:underline">Abrir catálogo<ArrowRight size={13} /></Link>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

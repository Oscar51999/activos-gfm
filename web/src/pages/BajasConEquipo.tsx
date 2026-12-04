import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { UserMinus, ArrowRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fecha } from '../lib/hooks'
import { Encabezado, Cargando, Vacio } from '../components/ui'

type B = { empleado_id: string; nombre: string; empresa: string; fecha_baja: string | null; motivo: string | null; activos: number; detalle: string }

/** Ex-empleados que se dieron de baja y todavía tienen equipo a su nombre. */
export default function BajasConEquipo() {
  const [l, setL] = useState<B[] | null>(null)
  useEffect(() => { supabase.rpc('bajas_con_equipo').then(({ data }) => setL((data as B[]) ?? [])) }, [])
  if (!l) return <Cargando />
  return (
    <div className="mx-auto max-w-4xl">
      <Encabezado titulo="Bajas con equipo pendiente" sub="Personas dadas de baja que todavía tienen activos a su nombre. Recibe el equipo y emite la carta de no adeudo." />
      {l.length === 0 ? <div className="tarjeta"><Vacio titulo="Todo en orden" texto="Ninguna persona dada de baja tiene equipo pendiente." /></div> : (
        <div className="space-y-3">{l.map(b => (
          <Link key={b.empleado_id} to={`/empleados/${b.empleado_id}/salida`} className="tarjeta viva flex flex-wrap items-center gap-4 p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-50 text-red-600"><UserMinus size={18} /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{b.nombre}</span>
              <span className="block text-xs text-stone-500">{b.empresa} · baja {b.fecha_baja ? fecha(b.fecha_baja) : 'sin fecha'}{b.motivo ? ` · ${b.motivo}` : ''}</span>
              <span className="mt-1 block truncate text-xs text-stone-600">{b.detalle}</span>
            </span>
            <span className="cifra rounded-full bg-amber-50 px-2.5 py-0.5 text-sm font-semibold text-amber-800 ring-1 ring-amber-200">{b.activos} activo{b.activos === 1 ? '' : 's'}</span>
            <span className="inline-flex items-center gap-1 text-sm font-medium text-marca">Recibir equipo<ArrowRight size={15} /></span>
          </Link>))}</div>
      )}
    </div>
  )
}

import type { Opcion } from '../lib/hooks'

type Ubi = Opcion & { empresa_id?: unknown; general?: unknown; tipo?: unknown }

/** Oficinas generales (sirven para activos de cualquier empresa) + ubicaciones propias de la empresa. */
export function ubicacionesDe<T extends Ubi>(items: T[], empresa?: string | null) {
  const generales = items.filter(u => u.general === true)
  const propias = items.filter(u => u.general !== true && (!empresa || u.empresa_id === empresa))
  return { generales, propias, todas: [...generales, ...propias] }
}

/** <option>s agrupadas: primero las oficinas generales, luego las de la empresa (por tipo si se da `tipos`). */
export function OpcionesUbicacion({ items, empresa, tipos }: { items: Ubi[]; empresa?: string | null; tipos?: Record<string, string> }) {
  const { generales, propias } = ubicacionesDe(items, empresa)
  return (
    <>
      {generales.length > 0 && <optgroup label="Oficinas generales">{generales.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</optgroup>}
      {tipos
        ? Object.keys(tipos).map(t => { const l = propias.filter(o => o.tipo === t); return l.length ? <optgroup key={t} label={tipos[t]}>{l.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</optgroup> : null })
        : propias.length > 0 && <optgroup label={generales.length ? 'De la empresa' : 'Ubicaciones'}>{propias.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</optgroup>}
    </>
  )
}

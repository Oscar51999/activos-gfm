import { useEffect, useState } from 'react'
import { Truck, Laptop, Wrench, Package, Compass, Zap, Tractor, Smartphone, Container, Lightbulb, Armchair, Tent, Flag, Handshake, Caravan, Building2, type LucideIcon } from 'lucide-react'
import { urlFirmada } from '../lib/fotos'

/** Icono por categoría cuando no hay foto. */
export function iconoCategoria(cat?: string | null): LucideIcon {
  const c = (cat ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (/carrera|rzr|chase|competencia/.test(c)) return Flag
  if (/remolque/.test(c)) return Caravan
  if (/inmueble/.test(c)) return Building2
  if (/custodia|rentad|cliente|subcontrat/.test(c)) return Handshake
  if (/intangible|patente|marcas$|erp|dominio|estudio|imagen corporativa|informacion|licencia/.test(c)) return Lightbulb
  if (/vehic|camion|tracto|directivo|transporte|consignacion|terceros/.test(c)) return Truck
  if (/maquinaria pesada|excavadora|motoconf|vibrocompact/.test(c)) return Tractor
  if (/celular|radio|telef/.test(c)) return Smartphone
  if (/computo|informatic|computadora|laptop|monitor|impresora|tablet|servidor|redes|cctv|break|proyector/.test(c)) return Laptop
  if (/topograf|estacion|nivel|gps|dron|escaner|colimador|ecosonda/.test(c)) return Compass
  if (/contenedor/.test(c)) return Container
  if (/infraestructura|oficinas moviles|cercado|campamento|provisional/.test(c)) return Tent
  if (/mobiliario|escritorio|silla|archivero|juntas|aire|electrodomestico/.test(c)) return Armchair
  if (/herramienta|soldadura|cortadora|escalera|neumatico/.test(c)) return Wrench
  if (/ligera|menor|generador|compresor|bomba|bailarina|vibrador|compactadora/.test(c)) return Zap
  return Package
}

/** Foto de la unidad; si no tiene, la foto de referencia del producto; si tampoco, un icono. */
export default function FotoActivo({ foto, fotoModelo, categoria, className = '', icono = 28 }: {
  foto?: string | null; fotoModelo?: string | null; categoria?: string | null; className?: string; icono?: number
}) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let vivo = true
    const ref = foto || fotoModelo
    if (!ref) { setUrl(''); return }
    urlFirmada(ref).then(u => { if (vivo) setUrl(u) })
    return () => { vivo = false }
  }, [foto, fotoModelo])
  const I = iconoCategoria(categoria)
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br from-stone-100 to-transparent ${className}`}>
      {url
        ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
        : <div className="grid h-full w-full place-items-center text-stone-400"><I size={icono} strokeWidth={1.4} /></div>}
    </div>
  )
}

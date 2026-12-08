import { Camera, Fuel, Gauge, X } from 'lucide-react'
import { fotoADataUrl } from './Buscadores'

export type Lado = 'frente' | 'atras' | 'izquierdo' | 'derecho'
export type Entrega = { km: string; combustible: string; notas: string; fotos: Partial<Record<Lado, string>> }
export const LADOS: [Lado, string][] = [['frente', 'Frente'], ['atras', 'Atrás'], ['izquierdo', 'Lado izquierdo'], ['derecho', 'Lado derecho']]
export const NIVELES = ['Vacío', '1/4', '1/2', '3/4', 'Lleno']
export const entregaVacia = (): Entrega => ({ km: '', combustible: '', notas: '', fotos: {} })

/** Checklist rápido al entregar o recibir un vehículo: kilometraje, gasolina y foto de cada lado. */
export function EntregaVehiculoForm({ valor, onCambio, recibir }: { valor: Entrega; onCambio: (e: Entrega) => void; recibir?: boolean }) {
  const set = (p: Partial<Entrega>) => onCambio({ ...valor, ...p })
  return (
    <div className="space-y-3 rounded-xl border border-marca/30 bg-marca/5 p-3 sm:col-span-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-marca">{recibir ? 'Recepción' : 'Entrega'} del vehículo</p>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <label className="block"><span className="etiqueta flex items-center gap-1"><Gauge size={12} />Kilometraje</span>
          <input inputMode="numeric" className="campo" placeholder="Ej. 45210" value={valor.km} onChange={e => set({ km: e.target.value.replace(/[^\d.]/g, '') })} /></label>
        <div><span className="etiqueta flex items-center gap-1"><Fuel size={12} />Gasolina</span>
          <div className="flex flex-wrap gap-1.5">{NIVELES.map(n => (
            <button key={n} type="button" onClick={() => set({ combustible: n })} className={`rounded-lg px-3 py-1.5 text-xs ring-1 ring-inset ${valor.combustible === n ? 'bg-marca/20 text-marca ring-marca/50' : 'text-stone-500 ring-stone-300 hover:text-tinta'}`}>{n}</button>))}</div></div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {LADOS.map(([k, t]) => (
          <div key={k} className="relative">
            {valor.fotos[k] ? (
              <>
                <img src={valor.fotos[k]} alt={t} className="aspect-[4/3] w-full rounded-lg object-cover" />
                <button type="button" className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/70 text-white" onClick={() => { const f = { ...valor.fotos }; delete f[k]; set({ fotos: f }) }} aria-label={`Quitar ${t}`}><X size={11} /></button>
                <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px] text-white">{t}</span>
              </>
            ) : (
              <label className="grid aspect-[4/3] w-full cursor-pointer place-items-center rounded-lg border border-dashed border-stone-300 text-center text-[11px] text-stone-500 hover:border-marca hover:text-marca">
                <span className="flex flex-col items-center gap-1"><Camera size={18} />{t}</span>
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) set({ fotos: { ...valor.fotos, [k]: await fotoADataUrl(f, 1000, 0.68) } }) }} />
              </label>
            )}
          </div>
        ))}
      </div>
      <input className="campo text-xs" placeholder="Golpes, rayones o faltantes (opcional)" value={valor.notas} onChange={e => set({ notas: e.target.value })} />
    </div>
  )
}

/** Lo que se registró al entregar/recibir (en la carta del resguardo). */
export function EntregaVehiculoVista({ e }: { e: { km?: string | number | null; combustible?: string | null; notas?: string | null; fotos?: Partial<Record<Lado, string>> } }) {
  return (
    <div className="mt-1 space-y-2">
      <p className="text-xs"><b>Kilometraje:</b> {e.km ? Number(e.km).toLocaleString('es-MX') + ' km' : '—'} · <b>Gasolina:</b> {e.combustible || '—'}{e.notas ? <> · <b>Observaciones:</b> {e.notas}</> : null}</p>
      {e.fotos && Object.keys(e.fotos).length > 0 && (
        <div className="grid grid-cols-4 gap-2">{LADOS.filter(([k]) => e.fotos![k]).map(([k, t]) => (
          <figure key={k}><img src={e.fotos![k]} alt={t} className="aspect-[4/3] w-full rounded object-cover ring-1 ring-stone-300" /><figcaption className="text-center text-[10px] text-stone-500">{t}</figcaption></figure>))}</div>
      )}
    </div>
  )
}

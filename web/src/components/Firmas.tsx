import { Check, PenLine } from 'lucide-react'

/** Estado de las dos firmas del resguardo: quien entrega y quien recibe. */
export function Firmas({ m }: { m: { firma_entrega_ok?: boolean | null; firma_recibe_ok?: boolean | null } }) {
  const C = ({ ok, t }: { ok?: boolean | null; t: string }) => <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${ok ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-700 ring-amber-200'}`}>{ok ? <Check size={11} /> : <PenLine size={11} />}{t}</span>
  return <span className="inline-flex flex-wrap gap-1"><C ok={m.firma_entrega_ok} t="Entrega" /><C ok={m.firma_recibe_ok} t="Recibe" /></span>
}

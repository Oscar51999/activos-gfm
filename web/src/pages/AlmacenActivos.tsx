import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PackageOpen, Search, FileSpreadsheet, ClipboardSignature, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLista, fecha } from '../lib/hooks'
import { libroExcel, descargar } from '../lib/excel'
import { puedeExportar } from '../lib/seguridad'
import { Encabezado, Cargando, Vacio, Aviso } from '../components/ui'
import { iconoCategoria } from '../components/FotoActivo'

type Fila = {
  id: string; codigo: string; descripcion: string; serie: string | null; numero_economico: string | null; placa: string | null
  empresa: string; empresa_id: string; categoria: string; marca: string | null; modelo: string | null; ubicacion: string | null; fecha_alta: string | null
}

/** Almacén de activos: todo el equipo sin asignar (estatus "Disponible"), listo para entregarse con un resguardo. */
export default function AlmacenActivos() {
  const { puedeResguardar } = useAuth()
  const nav = useNavigate()
  const empresas = useLista('empresas')
  const [lista, setLista] = useState<Fila[] | null>(null)
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [empresa, setEmpresa] = useState('')
  const [sel, setSel] = useState<string[]>([])

  useEffect(() => {
    supabase.from('v_activos').select('id,codigo,descripcion,serie,numero_economico,placa,empresa,empresa_id,categoria,marca,modelo,ubicacion,fecha_alta')
      .eq('estatus', 'disponible').order('categoria').order('codigo').then(({ data }) => setLista((data as Fila[]) ?? []))
  }, [])

  const base = useMemo(() => (lista ?? []).filter(a => !empresa || a.empresa_id === empresa), [lista, empresa])
  const cats = useMemo(() => {
    const m = new Map<string, number>(); base.forEach(a => m.set(a.categoria, (m.get(a.categoria) ?? 0) + 1))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [base])
  const vis = useMemo(() => {
    const t = q.trim().toLowerCase()
    return base.filter(a => (!cat || a.categoria === cat)
      && (!t || `${a.codigo} ${a.descripcion} ${a.serie ?? ''} ${a.numero_economico ?? ''} ${a.placa ?? ''} ${a.marca ?? ''} ${a.modelo ?? ''} ${a.ubicacion ?? ''}`.toLowerCase().includes(t)))
  }, [base, cat, q])

  if (!lista) return <Cargando />
  const elegidos = (lista ?? []).filter(a => sel.includes(a.id))
  const empresasSel = [...new Set(elegidos.map(a => a.empresa_id))]
  const toggle = (id: string) => setSel(s => s.includes(id) ? s.filter(x => x !== id) : [...s, id])
  const todosVis = vis.length > 0 && vis.every(a => sel.includes(a.id))

  function asignar() {
    if (!elegidos.length || empresasSel.length !== 1) return
    nav(`/resguardos/nuevo?tipo=asignacion&empresa=${empresasSel[0]}&activos=${elegidos.map(a => a.id).join(',')}`)
  }
  function excel() {
    descargar(libroExcel<Fila>([{ nombre: 'Almacén de activos', columnas: [
      { titulo: 'Código', valor: a => a.codigo }, { titulo: 'Descripción', valor: a => a.descripcion, ancho: 40 }, { titulo: 'Categoría', valor: a => a.categoria, ancho: 22 },
      { titulo: 'Marca', valor: a => a.marca }, { titulo: 'Modelo', valor: a => a.modelo }, { titulo: 'Serie', valor: a => a.serie, ancho: 20 },
      { titulo: 'No. económico / placa', valor: a => [a.numero_economico, a.placa].filter(Boolean).join(' · ') }, { titulo: 'Empresa', valor: a => a.empresa, ancho: 24 },
      { titulo: 'Ubicación', valor: a => a.ubicacion, ancho: 22 }, { titulo: 'Alta', valor: a => a.fecha_alta }],
      filas: vis }]), `almacen-activos-${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  return (
    <div>
      <Encabezado titulo="Almacén de activos" sub="Equipo sin asignar a nadie (estatus Disponible). Selecciónalo y entrégalo con un resguardo."
        acciones={puedeExportar() && vis.length ? <button className="btn-sec" onClick={excel}><FileSpreadsheet size={16} />Excel</button> : undefined} />

      <div className="mb-5 flex flex-wrap gap-2">
        <button onClick={() => setCat('')} className={`tarjeta flex items-center gap-2 px-3 py-2 text-left text-sm transition hover:border-marca/50 ${!cat ? 'ring-2 ring-marca' : ''}`}>
          <PackageOpen size={16} className="text-marca" /><span className="cifra font-semibold">{base.length}</span><span className="text-stone-500">en almacén</span></button>
        {cats.map(([c, n]) => { const I = iconoCategoria(c); return (
          <button key={c} onClick={() => setCat(x => x === c ? '' : c)} className={`tarjeta flex items-center gap-2 px-3 py-2 text-left text-sm transition hover:border-marca/50 ${cat === c ? 'ring-2 ring-marca' : ''}`}>
            <I size={16} className="text-stone-400" /><span className="cifra font-semibold">{n}</span><span className="text-stone-500">{c}</span></button>) })}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input className="campo !pl-9" placeholder="Buscar código, No. económico, descripción, serie, placa…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <select className="campo !w-auto" value={empresa} onChange={e => { setEmpresa(e.target.value); setSel([]) }}>
          <option value="">Todas las empresas</option>{empresas.items.map(e => <option key={e.id} value={e.id}>{(e.nombre_corto as string) || e.nombre}</option>)}</select>
      </div>

      {puedeResguardar && sel.length > 0 && (
        <div className="sticky top-2 z-10 mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-marca/40 bg-marca/10 p-3 text-sm">
          <b>{sel.length} seleccionado{sel.length === 1 ? '' : 's'}</b>
          {empresasSel.length > 1 && <span className="text-amber-700">Son de varias empresas; un resguardo solo puede llevar equipo de una empresa.</span>}
          <span className="flex-1" />
          <button className="btn-sec" onClick={() => setSel([])}><X size={15} />Quitar selección</button>
          <button className="btn-primario" disabled={empresasSel.length !== 1} onClick={asignar}><ClipboardSignature size={16} />Asignar con resguardo</button>
        </div>
      )}

      {vis.length === 0 ? <Vacio titulo={lista.length ? 'Nada con esos filtros' : 'El almacén está vacío'} texto={lista.length ? undefined : 'Todo el equipo está asignado a alguien.'} /> : (
        <div className="tarjeta overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="border-b border-stone-200 text-left text-[11px] uppercase tracking-wide text-stone-500">
              {puedeResguardar && <th className="w-10 px-4 py-2.5"><input type="checkbox" aria-label="Seleccionar todos" checked={todosVis}
                onChange={() => setSel(s => todosVis ? s.filter(id => !vis.some(a => a.id === id)) : [...new Set([...s, ...vis.map(a => a.id)])])} /></th>}
              <th className="px-4 py-2.5">Código</th><th className="px-4 py-2.5">Descripción</th><th className="px-4 py-2.5">Categoría</th>
              <th className="px-4 py-2.5">Serie / placa</th><th className="px-4 py-2.5">Empresa</th><th className="px-4 py-2.5">Ubicación</th>
            </tr></thead>
            <tbody>{vis.map(a => (
              <tr key={a.id} className={`border-b border-stone-100 last:border-0 hover:bg-stone-50 ${sel.includes(a.id) ? 'bg-marca/5' : ''}`}>
                {puedeResguardar && <td className="px-4 py-2.5"><input type="checkbox" aria-label={`Seleccionar ${a.codigo}`} checked={sel.includes(a.id)} onChange={() => toggle(a.id)} /></td>}
                <td className="cifra whitespace-nowrap px-4 py-2.5"><Link to={`/activos/${a.id}`} className="font-medium text-marca hover:underline">{a.codigo}</Link></td>
                <td className="px-4 py-2.5">{a.descripcion}{a.fecha_alta && <span className="block text-xs text-stone-400">Alta {fecha(a.fecha_alta)}</span>}</td>
                <td className="px-4 py-2.5 text-stone-600">{a.categoria}</td>
                <td className="px-4 py-2.5 text-xs text-stone-600">{[a.serie, a.placa].filter(Boolean).join(' · ') || '—'}</td>
                <td className="px-4 py-2.5 text-stone-600">{a.empresa}</td>
                <td className="px-4 py-2.5 text-stone-600">{a.ubicacion || <span className="text-stone-400">Sin ubicación</span>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
      {!puedeResguardar && <div className="mt-4"><Aviso tipo="info">Para entregar equipo con resguardo necesitas un rol con permiso de resguardos.</Aviso></div>}
    </div>
  )
}

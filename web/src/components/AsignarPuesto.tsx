import { useEffect, useMemo, useState } from 'react'
import { Search, UserCheck } from 'lucide-react'
import { supabase, mensajeError } from '../lib/supabase'
import { useLista, nombreEmpleado } from '../lib/hooks'
import { Modal, Aviso, Cargando } from './ui'

type Persona = { key: string; tipo: 'empleado' | 'usuario'; id: string; nombre: string; puesto: string | null; empresa_id: string | null; extra: string; usuario?: boolean }

/** Pone un puesto del catálogo a varias personas de una vez (empleados y usuarios). Si el usuario está ligado a su ficha, se cambian las dos. */
export default function AsignarPuesto({ puesto, onCerrar, onListo }: { puesto: { id: string; nombre: string }; onCerrar: () => void; onListo: () => void }) {
  const empresas = useLista('empresas')
  const [gente, setGente] = useState<Persona[] | null>(null)
  const [q, setQ] = useState(''); const [empresa, setEmpresa] = useState(''); const [soloSin, setSoloSin] = useState(true)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [err, setErr] = useState(''); const [env, setEnv] = useState(false)

  useEffect(() => {
    Promise.all([
      supabase.from('empleados').select('id,nombres,apellidos,puesto,empresa_id,codigo').eq('activo', true).order('nombres').limit(5000),
      supabase.from('perfiles').select('id,nombre,puesto,empleado_id,email').eq('activo', true),
    ]).then(([e, p]) => {
      const perfiles = (p.data ?? []) as { id: string; nombre: string; puesto: string | null; empleado_id: string | null; email: string | null }[]
      const conUsuario = new Set(perfiles.filter(x => x.empleado_id).map(x => x.empleado_id))
      const emps: Persona[] = ((e.data ?? []) as { id: string; nombres: string; apellidos: string | null; puesto: string | null; empresa_id: string; codigo: string | null }[])
        .map(x => ({ key: 'e' + x.id, tipo: 'empleado', id: x.id, nombre: nombreEmpleado(x), puesto: x.puesto, empresa_id: x.empresa_id, extra: x.codigo ? `No. ${x.codigo}` : '', usuario: conUsuario.has(x.id) }))
      const usus: Persona[] = perfiles.filter(x => !x.empleado_id).map(x => ({ key: 'u' + x.id, tipo: 'usuario', id: x.id, nombre: x.nombre, puesto: x.puesto, empresa_id: null, extra: x.email ?? '' }))
      setGente([...emps, ...usus])
    })
  }, [])

  const mismo = (a: string | null) => (a ?? '').trim().toUpperCase() === puesto.nombre.trim().toUpperCase()
  const vis = useMemo(() => (gente ?? []).filter(g => !mismo(g.puesto) && (!soloSin || !g.puesto?.trim()) && (!empresa || g.empresa_id === empresa)
    && (!q || (g.nombre + ' ' + (g.puesto ?? '') + ' ' + g.extra).toLowerCase().includes(q.toLowerCase()))), [gente, q, empresa, soloSin]) // eslint-disable-line react-hooks/exhaustive-deps
  const yaTienen = (gente ?? []).filter(g => mismo(g.puesto)).length
  const todos = vis.length > 0 && vis.every(g => sel.has(g.key))

  async function aplicar() {
    setErr(''); setEnv(true)
    const elegidos = (gente ?? []).filter(g => sel.has(g.key))
    const emp = elegidos.filter(g => g.tipo === 'empleado').map(g => g.id), usu = elegidos.filter(g => g.tipo === 'usuario').map(g => g.id)
    for (let i = 0; i < emp.length; i += 200) {
      const lote = emp.slice(i, i + 200)
      const r = await supabase.from('empleados').update({ puesto: puesto.nombre }).in('id', lote)
      if (r.error) { setEnv(false); setErr(mensajeError(r.error)); return }
      await supabase.from('perfiles').update({ puesto: puesto.nombre }).in('empleado_id', lote)   // sus usuarios ligados
    }
    if (usu.length) { const r = await supabase.from('perfiles').update({ puesto: puesto.nombre }).in('id', usu); if (r.error) { setEnv(false); setErr(mensajeError(r.error)); return } }
    setEnv(false); onListo()
  }

  return (
    <Modal abierto titulo={`Asignar puesto: ${puesto.nombre}`} onCerrar={onCerrar} ancho="max-w-3xl">
      {!gente ? <Cargando /> : (
        <div className="space-y-3">
          <p className="text-sm text-stone-500">Marca a quién le corresponde este puesto. {yaTienen > 0 && `${yaTienen} persona(s) ya lo tienen.`} Si la persona tiene usuario ligado, su puesto cambia en los dos lados.</p>
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-0 flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" /><input className="campo !pl-9" placeholder="Buscar persona…" value={q} onChange={e => setQ(e.target.value)} /></label>
            <select className="campo !w-auto" value={empresa} onChange={e => setEmpresa(e.target.value)}><option value="">Todas las empresas</option>{empresas.items.map(e => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={soloSin} onChange={e => setSoloSin(e.target.checked)} />Solo sin puesto</label>
          </div>
          <div className="max-h-[50vh] overflow-y-auto rounded-xl border border-stone-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-stone-50 text-left text-[11px] uppercase tracking-wide text-stone-500"><tr>
                <th className="w-8 px-3 py-2"><input type="checkbox" aria-label="Marcar todos" checked={todos} onChange={e => setSel(s => { const n = new Set(s); vis.forEach(g => e.target.checked ? n.add(g.key) : n.delete(g.key)); return n })} /></th>
                <th className="px-2">Persona</th><th className="px-2">Puesto actual</th><th className="px-2">Empresa</th></tr></thead>
              <tbody className="divide-y divide-stone-100">{vis.slice(0, 600).map(g => (
                <tr key={g.key} className="cursor-pointer hover:bg-stone-50" onClick={() => setSel(s => { const n = new Set(s); if (n.has(g.key)) n.delete(g.key); else n.add(g.key); return n })}>
                  <td className="px-3 py-1.5"><input type="checkbox" readOnly checked={sel.has(g.key)} /></td>
                  <td className="px-2 py-1.5"><span className="block font-medium">{g.nombre}</span><span className="block text-xs text-stone-500">{g.tipo === 'usuario' ? 'Usuario sin ficha de empleado' : [g.extra, g.usuario && 'con usuario'].filter(Boolean).join(' · ')}</span></td>
                  <td className="px-2 text-stone-500">{g.puesto || '—'}</td>
                  <td className="px-2 text-xs text-stone-500">{empresas.items.find(e => e.id === g.empresa_id)?.nombre ?? '—'}</td>
                </tr>))}</tbody>
            </table>
            {vis.length === 0 && <p className="px-3 py-6 text-center text-sm text-stone-500">{soloSin ? 'Todos los de este filtro ya tienen puesto. Quita “Solo sin puesto” para cambiarlo.' : 'Nadie coincide.'}</p>}
          </div>
          {err && <Aviso>{err}</Aviso>}
          <div className="flex items-center justify-between gap-2 border-t border-stone-200 pt-3">
            <span className="text-xs text-stone-500">{vis.length} en la lista{vis.length > 600 ? ' (se muestran 600)' : ''}</span>
            <div className="flex gap-2"><button className="btn-sec" onClick={onCerrar}>Cancelar</button>
              <button className="btn-primario" disabled={env || sel.size === 0} onClick={aplicar}><UserCheck size={16} />Asignar a {sel.size}</button></div>
          </div>
        </div>
      )}
    </Modal>
  )
}

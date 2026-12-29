import { useCallback, useEffect, useState } from 'react'
import { OpcionesUbicacion } from '../components/OpcionesUbicacion'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Plus, Search, ChevronLeft, ChevronRight, Printer, FileSpreadsheet, FileText, X, SlidersHorizontal, Upload, BarChart3 } from 'lucide-react'
import { ResumenActivos } from '../components/ResumenActivos'
import { ImportarActivos } from '../components/Importadores'
import { supabase, ESTATUS, mensajeError, type Estatus } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useLista } from '../lib/hooks'
import { Encabezado, EstatusBadge, Cargando, Vacio, Aviso } from '../components/ui'
import { OpcionesCategoria } from '../components/CatalogoEnLinea'
import { libroExcel, descargar } from '../lib/excel'
import { pdfTabla } from '../lib/pdf'
import { iconoCategoria } from '../components/FotoActivo'
import { Firmas } from '../components/Firmas'

type Resg = { activo_id: string; movimiento_id: string; folio: string; tipo: string; fecha: string; firma_entrega_ok: boolean; firma_recibe_ok: boolean }

export type ActivoFila = {
  id: string; codigo: string; qr: string; descripcion: string; serie: string | null; numero_economico: string | null
  estatus: Estatus; empresa: string; categoria: string; marca: string | null; modelo: string | null
  ubicacion: string | null; responsable: string | null; placa: string | null; empresa_id: string
  fecha_alta?: string | null; ultimo_uso?: string | null; valor_referencia?: number | null
}
/** Orden de la lista de activos. */
const ORDENES: Record<string, [string, string, boolean]> = {
  '': ['Código (más nuevo primero)', 'codigo', false], codigo_asc: ['Código (más antiguo primero)', 'codigo', true],
  alta_desc: ['Fecha de alta: más reciente', 'fecha_alta', false], alta_asc: ['Fecha de alta: más antigua', 'fecha_alta', true],
  uso_desc: ['Último uso: más reciente', 'ultimo_uso', false], uso_asc: ['Último uso: más antiguo', 'ultimo_uso', true],
  eco_asc: ['No. económico (A → Z)', 'numero_economico', true], eco_desc: ['No. económico (Z → A)', 'numero_economico', false],
  valor_desc: ['Valor: mayor a menor', 'valor_referencia', false], valor_asc: ['Valor: menor a mayor', 'valor_referencia', true],
}
const fechaMx = (v?: string | null) => v ? new Date(v.length === 10 ? v + 'T12:00' : v).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' }) : ''
const hace = (v?: string | null) => { if (!v) return ''; const d = Math.floor((Date.now() - new Date(v).getTime()) / 864e5); return d <= 0 ? 'hoy' : d === 1 ? 'hace 1 día' : d < 60 ? `hace ${d} días` : d < 730 ? `hace ${Math.round(d / 30)} meses` : `hace ${Math.round(d / 365)} años` }

const POR_PAGINA = 50

export default function Activos() {
  const { puedeEditar } = useAuth()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const [resg, setResg] = useState<Map<string, Resg>>(new Map())
  const empresas = useLista('empresas')
  const categorias = useLista('categorias', 'id,nombre,padre_id')
  const marcas = useLista('marcas')
  const [masFiltros, setMasFiltros] = useState(false)
  const [graficas, setGraficas] = useState(false)
  const [importar, setImportar] = useState(false)
  const ubicaciones = useLista('ubicaciones', 'id,nombre,empresa_id,general')
  const [filas, setFilas] = useState<ActivoFila[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState('')
  const [texto, setTexto] = useState(sp.get('q') ?? '')

  const f = {
    q: sp.get('q') ?? '', empresa: sp.get('empresa') ?? '', categoria: sp.get('categoria') ?? '',
    ubicacion: sp.get('ubicacion') ?? '', estatus: sp.get('estatus') ?? '', pagina: Number(sp.get('p') ?? 1),
    tipo: sp.get('tipo') ?? '', marca: sp.get('marca') ?? '', resp: sp.get('resp') ?? '', serie: sp.get('serie') ?? '',
    desde: sp.get('desde') ?? '', hasta: sp.get('hasta') ?? '', garantia: sp.get('garantia') ?? '',
    eco: sp.get('eco') ?? '', ecop: sp.get('ecop') ?? '', udesde: sp.get('udesde') ?? '', uhasta: sp.get('uhasta') ?? '', sinuso: sp.get('sinuso') ?? '',
    vmin: sp.get('vmin') ?? '', vmax: sp.get('vmax') ?? '', orden: sp.get('orden') ?? '',
  }
  const tipos = categorias.items.filter(c => !c.padre_id).sort((a, b) => a.nombre.localeCompare(b.nombre))
  const idsTipo = f.tipo ? [f.tipo, ...categorias.items.filter(c => c.padre_id === f.tipo).map(c => c.id)] : []
  const subtipos = f.tipo ? categorias.items.filter(c => c.padre_id === f.tipo) : []
  const nFiltros = [f.empresa, f.categoria, f.ubicacion, f.estatus, f.tipo, f.marca, f.resp, f.serie, f.desde, f.hasta, f.garantia, f.eco, f.ecop, f.udesde, f.uhasta, f.sinuso, f.vmin, f.vmax, f.orden].filter(Boolean).length
  const setF = (k: string, v: string) => {
    const n = new URLSearchParams(sp)
    if (v) n.set(k, v); else n.delete(k)
    if (k !== 'p') n.delete('p')
    setSp(n, { replace: true })
  }

  const consulta = useCallback((conConteo: boolean, sel = '*') => {
    let q = supabase.from('v_activos').select(sel, conConteo ? { count: 'exact' } : undefined)
    if (f.empresa) q = q.eq('empresa_id', f.empresa)
    if (f.categoria) q = q.eq('categoria_id', f.categoria)
    else if (idsTipo.length) q = q.in('categoria_id', idsTipo)
    if (f.marca) q = q.eq('marca_id', f.marca)
    if (f.resp === 'con') q = q.not('responsable_id', 'is', null)
    if (f.resp === 'sin') q = q.is('responsable_id', null)
    if (f.serie === 'sin') q = q.is('serie', null)
    if (f.serie === 'con') q = q.not('serie', 'is', null)
    if (f.desde) q = q.gte('fecha_alta', f.desde)
    if (f.hasta) q = q.lte('fecha_alta', f.hasta)
    if (f.garantia) {
      const hoy = new Date().toISOString().slice(0, 10), en30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)
      if (f.garantia === 'sin') q = q.is('garantia_hasta', null)
      if (f.garantia === 'vigente') q = q.gte('garantia_hasta', hoy)
      if (f.garantia === 'vencer') q = q.gte('garantia_hasta', hoy).lte('garantia_hasta', en30)
      if (f.garantia === 'vencida') q = q.lt('garantia_hasta', hoy)
    }
    if (f.ubicacion) q = q.eq('ubicacion_id', f.ubicacion)
    if (f.estatus) q = q.eq('estatus', f.estatus)
    if (f.eco === 'con') q = q.not('numero_economico', 'is', null)
    if (f.eco === 'sin') q = q.is('numero_economico', null)
    if (f.ecop.trim()) q = q.ilike('numero_economico', `${f.ecop.trim().replace(/[%,()]/g, '')}%`)
    if (f.udesde) q = q.gte('ultimo_uso', f.udesde)
    if (f.uhasta) q = q.lt('ultimo_uso', new Date(new Date(f.uhasta + 'T12:00').getTime() + 864e5).toISOString().slice(0, 10))
    if (f.sinuso === 'nunca') q = q.is('ultimo_uso', null)
    else if (f.sinuso) q = q.or(`ultimo_uso.is.null,ultimo_uso.lt.${new Date(Date.now() - Number(f.sinuso) * 864e5).toISOString().slice(0, 10)}`)
    if (f.vmin) q = q.gte('valor_referencia', Number(f.vmin))
    if (f.vmax) q = q.lte('valor_referencia', Number(f.vmax))
    if (f.q) {
      const t = f.q.replace(/[%,()]/g, ' ').trim()
      q = q.or(`codigo.ilike.%${t}%,descripcion.ilike.%${t}%,serie.ilike.%${t}%,numero_economico.ilike.%${t}%,placa.ilike.%${t}%,responsable.ilike.%${t}%`)
    }
    const [, campo, asc] = ORDENES[f.orden] ?? ORDENES['']
    q = q.order(campo, { ascending: asc, nullsFirst: false })
    return campo === 'codigo' ? q : q.order('codigo', { ascending: false })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.empresa, f.categoria, f.ubicacion, f.estatus, f.q, f.marca, f.resp, f.serie, f.desde, f.hasta, f.garantia, f.eco, f.ecop, f.udesde, f.uhasta, f.sinuso, f.vmin, f.vmax, f.orden, idsTipo.join(',')])

  const cargarResumen = useCallback(() => consulta(false, 'id,categoria,estatus,empresa,fecha_alta,ultimo_uso,valor_referencia,numero_economico').limit(20000), [consulta])

  useEffect(() => {
    let vivo = true
    setFilas(null)
    const desde = (f.pagina - 1) * POR_PAGINA
    consulta(true).range(desde, desde + POR_PAGINA - 1).then(({ data, count, error }) => {
      if (!vivo) return
      if (error) setError(mensajeError(error))
      const l = (data as unknown as ActivoFila[]) ?? []
      setFilas(l); setTotal(count ?? 0)
      if (l.length) supabase.from('v_activo_resguardo').select('activo_id,movimiento_id,folio,tipo,fecha,firma_entrega_ok,firma_recibe_ok').in('activo_id', l.map(x => x.id))
        .then(({ data: rs }) => { if (vivo) setResg(new Map(((rs as Resg[]) ?? []).map(x => [x.activo_id, x]))) })
    })
    return () => { vivo = false }
  }, [consulta, f.pagina])

  // búsqueda con pausa al escribir
  useEffect(() => {
    const t = setTimeout(() => { if (texto !== f.q) setF('q', texto) }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto])

  const cols: [keyof ActivoFila, string, number?][] = [['codigo', 'Código', 12], ['descripcion', 'Descripción', 34], ['categoria', 'Tipo', 18], ['marca', 'Marca', 14], ['modelo', 'Modelo', 18],
    ['serie', 'Serie', 16], ['numero_economico', 'No. económico', 12], ['placa', 'Placa', 10], ['estatus', 'Estatus', 12], ['empresa', 'Empresa', 24], ['ubicacion', 'Ubicación', 22], ['responsable', 'Responsable', 26]]
  const valor = (r: ActivoFila, k: keyof ActivoFila) => k === 'estatus' ? ESTATUS[r.estatus].texto : (r[k] as string | null) ?? ''
  const descripcionFiltros = () => [
    f.tipo && `Tipo: ${categorias.items.find(c => c.id === f.tipo)?.nombre}`, f.categoria && `Subtipo: ${categorias.items.find(c => c.id === f.categoria)?.nombre}`,
    f.empresa && `Empresa: ${empresas.items.find(c => c.id === f.empresa)?.nombre}`, f.ubicacion && `Ubicación: ${ubicaciones.items.find(c => c.id === f.ubicacion)?.nombre}`,
    f.marca && `Marca: ${marcas.items.find(c => c.id === f.marca)?.nombre}`, f.estatus && `Estatus: ${ESTATUS[f.estatus as Estatus]?.texto}`,
    f.resp && (f.resp === 'con' ? 'Con responsable' : 'Sin responsable'), f.serie && (f.serie === 'con' ? 'Con serie' : 'Sin serie'),
    (f.desde || f.hasta) && `Alta ${f.desde || '…'} a ${f.hasta || '…'}`, (f.udesde || f.uhasta) && `Último uso ${f.udesde || '…'} a ${f.uhasta || '…'}`,
    f.sinuso && (f.sinuso === 'nunca' ? 'Sin uso registrado' : `Sin usar en ${f.sinuso} días`), f.eco && (f.eco === 'con' ? 'Con No. económico' : 'Sin No. económico'),
    f.ecop && `No. económico empieza con "${f.ecop}"`, (f.vmin || f.vmax) && `Valor ${f.vmin || '0'} a ${f.vmax || '…'}`, f.orden && `Orden: ${ORDENES[f.orden]?.[0]}`, f.q && `Búsqueda: "${f.q}"`,
  ].filter(Boolean).join(' · ')
  async function datosExport() {
    const { data, error } = await consulta(false).limit(10000)
    if (error) { setError(mensajeError(error)); return null }
    return (data as unknown as ActivoFila[]) ?? []
  }
  async function fechasAsignacion(d: ActivoFila[]) {
    const m = new Map<string, string>()
    const ids = d.filter(x => x.estatus === 'asignado').map(x => x.id)
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await supabase.from('v_activo_resguardo').select('activo_id,tipo,fecha').in('activo_id', ids.slice(i, i + 300))
      for (const x of (data as { activo_id: string; tipo: string; fecha: string }[]) ?? []) if (['asignacion', 'traspaso'].includes(x.tipo)) m.set(x.activo_id, new Date(x.fecha).toLocaleDateString('es-MX'))
    }
    return m
  }
  async function exportar() {
    const d = await datosExport(); if (!d) return
    const fa = await fechasAsignacion(d)
    descargar(libroExcel<ActivoFila>([{ nombre: 'Activos', titulo: `Activos${descripcionFiltros() ? ' · ' + descripcionFiltros() : ''}`, filas: d,
      columnas: [...cols.map(([k, t, w]) => ({ titulo: t, valor: (r: ActivoFila) => valor(r, k), ancho: w })), { titulo: 'Asignado el', valor: (r: ActivoFila) => fa.get(r.id) ?? '', ancho: 14 },
        { titulo: 'Fecha de alta', valor: (r: ActivoFila) => fechaMx(r.fecha_alta), ancho: 14 }, { titulo: 'Último uso', valor: (r: ActivoFila) => fechaMx(r.ultimo_uso), ancho: 14 },
        { titulo: 'Valor de referencia', valor: (r: ActivoFila) => r.valor_referencia ?? '', ancho: 14 }] }]), `activos-${new Date().toISOString().slice(0, 10)}.xlsx`)
  }
  async function exportarPdf() {
    const d = await datosExport(); if (!d) return
    const pc: (keyof ActivoFila)[] = ['codigo', 'descripcion', 'categoria', 'serie', 'estatus', 'ubicacion', 'responsable']
    await pdfTabla<ActivoFila>({ titulo: 'Activos', subtitulo: `${d.length} activo(s)${descripcionFiltros() ? ' · ' + descripcionFiltros() : ''}`, horizontal: true, nombre: `activos-${new Date().toISOString().slice(0, 10)}`,
      filas: d, columnas: pc.map(k => ({ titulo: cols.find(c => c[0] === k)![1], valor: (r: ActivoFila) => k === 'descripcion' ? [r.descripcion, [r.marca, r.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' · ') : valor(r, k) })) })
  }
  const limpiar = () => { setTexto(''); setSp(new URLSearchParams(), { replace: true }) }

  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA))

  return (
    <div>
      <Encabezado titulo="Activos" sub={filas ? `${total.toLocaleString('es-MX')} activos` : ' '}
        acciones={<>
          <button className={graficas ? 'btn-primario' : 'btn-sec'} onClick={() => setGraficas(v => !v)}><BarChart3 size={16} />Gráficas</button>
          <button className="btn-sec" onClick={exportar}><FileSpreadsheet size={16} />Excel</button>
          <button className="btn-sec" onClick={exportarPdf}><FileText size={16} />PDF</button>
          <Link className="btn-sec" to={`/etiquetas?${sp.toString()}`}><Printer size={16} />Imprimir etiquetas</Link>
          {puedeEditar && <button className="btn-sec" onClick={() => setImportar(true)}><Upload size={16} />Importar Excel</button>}
          {puedeEditar && <Link className="btn-primario" to="/alta"><Plus size={16} />Alta de activos</Link>}
        </>} />
      {importar && <ImportarActivos abierto onCerrar={() => setImportar(false)} onListo={() => { setImportar(false); setF('p', '') }} />}

      <div className="tarjeta">
        {tipos.length > 0 && (
          <div className="flex gap-2 overflow-x-auto border-b border-stone-200 p-3">
            <button onClick={() => { const n = new URLSearchParams(sp); n.delete('tipo'); n.delete('categoria'); n.delete('p'); setSp(n, { replace: true }) }} className={`shrink-0 rounded-full px-3 py-1.5 text-xs ring-1 ring-inset ${!f.tipo ? 'bg-marca/15 text-marca ring-marca/40' : 'text-stone-500 ring-stone-200 hover:text-tinta'}`}>Todo el equipo</button>
            {tipos.map(t => { const I = iconoCategoria(t.nombre); return (
              <button key={t.id} onClick={() => { const n = new URLSearchParams(sp); n.set('tipo', t.id); n.delete('categoria'); n.delete('p'); setSp(n, { replace: true }) }} className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs ring-1 ring-inset ${f.tipo === t.id ? 'bg-marca/15 text-marca ring-marca/40' : 'text-stone-500 ring-stone-200 hover:text-tinta'}`}><I size={13} />{t.nombre}</button>
            ) })}
          </div>
        )}
        <div className="grid gap-3 border-b border-stone-200 p-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
            <input className="campo pl-9" placeholder="Código, No. económico, descripción, serie, placa, responsable…" value={texto} onChange={e => setTexto(e.target.value)} />
          </div>
          <select className="campo" value={f.empresa} onChange={e => { setF('empresa', e.target.value) }}>
            <option value="">Todas las empresas</option>{empresas.items.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}
          </select>
          <select className="campo" value={f.categoria} onChange={e => setF('categoria', e.target.value)}>
            <option value="">{f.tipo ? 'Todos los subtipos' : 'Tipo o subtipo'}</option>
            {f.tipo ? subtipos.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>) : <OpcionesCategoria items={categorias.items} />}
          </select>
          <select className="campo" value={f.estatus} onChange={e => setF('estatus', e.target.value)}>
            <option value="">Todos los estatus</option>{Object.entries(ESTATUS).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
          </select>
          <button className={`btn-sec justify-center ${masFiltros || nFiltros > 2 ? '!border-marca/50 !text-marca' : ''}`} onClick={() => setMasFiltros(x => !x)}><SlidersHorizontal size={15} />Más filtros{nFiltros ? ` · ${nFiltros}` : ''}</button>
          {(masFiltros || f.ubicacion || f.marca || f.resp || f.serie || f.desde || f.hasta || f.garantia || f.eco || f.ecop || f.udesde || f.uhasta || f.sinuso || f.vmin || f.vmax || f.orden) && <>
            <select className="campo" value={f.ubicacion} onChange={e => setF('ubicacion', e.target.value)}>
              <option value="">Todas las ubicaciones</option><OpcionesUbicacion items={ubicaciones.items} empresa={f.empresa} />
            </select>
            <select className="campo" value={f.marca} onChange={e => setF('marca', e.target.value)}>
              <option value="">Todas las marcas</option>{marcas.items.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}
            </select>
            <select className="campo" value={f.resp} onChange={e => setF('resp', e.target.value)}>
              <option value="">Con o sin responsable</option><option value="con">Con responsable</option><option value="sin">Sin responsable</option>
            </select>
            <select className="campo" value={f.serie} onChange={e => setF('serie', e.target.value)}>
              <option value="">Con o sin serie</option><option value="con">Con número de serie</option><option value="sin">Sin número de serie</option>
            </select>
            <select className="campo" value={f.garantia} onChange={e => setF('garantia', e.target.value)}>
              <option value="">Cualquier garantía</option><option value="vigente">Garantía vigente</option><option value="vencer">Garantía vence en 30 días</option><option value="vencida">Garantía vencida</option><option value="sin">Sin garantía registrada</option>
            </select>
            <div className="flex min-w-0 items-center gap-2 text-xs text-stone-500 sm:col-span-2">
              <span className="shrink-0">Alta del</span><input className="campo min-w-0 !py-2" type="date" value={f.desde} onChange={e => setF('desde', e.target.value)} aria-label="Fecha de alta desde" />
              <span className="shrink-0">al</span><input className="campo min-w-0 !py-2" type="date" value={f.hasta} onChange={e => setF('hasta', e.target.value)} aria-label="Fecha de alta hasta" />
            </div>
            <div className="flex min-w-0 items-center gap-2 text-xs text-stone-500 sm:col-span-2">
              <span className="shrink-0">Usado del</span><input className="campo min-w-0 !py-2" type="date" value={f.udesde} onChange={e => setF('udesde', e.target.value)} aria-label="Último uso desde" />
              <span className="shrink-0">al</span><input className="campo min-w-0 !py-2" type="date" value={f.uhasta} onChange={e => setF('uhasta', e.target.value)} aria-label="Último uso hasta" />
            </div>
            <select className="campo" value={f.sinuso} onChange={e => setF('sinuso', e.target.value)} aria-label="Sin uso">
              <option value="">Cualquier uso</option><option value="30">Sin usar en 30 días</option><option value="90">Sin usar en 90 días</option><option value="180">Sin usar en 6 meses</option><option value="365">Sin usar en 1 año</option><option value="nunca">Sin uso registrado</option>
            </select>
            <select className="campo" value={f.eco} onChange={e => setF('eco', e.target.value)} aria-label="Número económico">
              <option value="">Con o sin No. económico</option><option value="con">Con No. económico</option><option value="sin">Sin No. económico</option>
            </select>
            <input className="campo" value={f.ecop} onChange={e => setF('ecop', e.target.value.toUpperCase())} placeholder="No. económico empieza con… (V-, EC-)" aria-label="No. económico empieza con" />
            <div className="flex min-w-0 items-center gap-2 text-xs text-stone-500">
              <span className="shrink-0">Valor $</span><input className="campo min-w-0 !py-2" type="number" min="0" value={f.vmin} onChange={e => setF('vmin', e.target.value)} placeholder="mín." aria-label="Valor mínimo" />
              <input className="campo min-w-0 !py-2" type="number" min="0" value={f.vmax} onChange={e => setF('vmax', e.target.value)} placeholder="máx." aria-label="Valor máximo" />
            </div>
            <select className="campo sm:col-span-2" value={f.orden} onChange={e => setF('orden', e.target.value)} aria-label="Ordenar por">
              {Object.entries(ORDENES).map(([k, [t]]) => <option key={k} value={k}>Ordenar: {t}</option>)}
            </select>
          </>}
          {(nFiltros > 0 || f.q) && <button className="flex items-center gap-1 text-sm text-stone-500 hover:text-marca" onClick={limpiar}><X size={14} />Limpiar filtros</button>}
        </div>

        {graficas && <ResumenActivos cargar={cargarResumen} filtros={descripcionFiltros()} />}
        {error && <div className="p-3"><Aviso>{error}</Aviso></div>}
        {!filas ? <div className="px-4"><Cargando /></div> : filas.length === 0 ? (
          <Vacio titulo="No hay activos" texto={f.q || f.empresa || f.estatus ? 'Ningún activo coincide con los filtros.' : 'Da de alta el primer activo para empezar.'}
            accion={puedeEditar && <Link className="btn-sec" to="/alta"><Plus size={16} />Alta de activos</Link>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Código</th><th className="px-4 py-2.5 font-medium">Activo</th>
                  <th className="px-4 py-2.5 font-medium">No. econ. / Serie</th><th className="px-4 py-2.5 font-medium">Ubicación</th>
                  <th className="px-4 py-2.5 font-medium">Responsable</th><th className="whitespace-nowrap px-4 py-2.5 font-medium">Asignado el</th><th className="whitespace-nowrap px-4 py-2.5 font-medium">Alta · Último uso</th><th className="px-4 py-2.5 font-medium">Estatus</th><th className="px-4 py-2.5 font-medium">Firmas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filas.map(r => (
                  <tr key={r.id} className="cursor-pointer hover:bg-stone-50" onClick={() => nav(`/activos/${r.id}`)}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs">{r.codigo}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium">{r.descripcion}</p>
                      <p className="text-xs text-stone-500">{[r.categoria, r.marca, r.modelo].filter(Boolean).join(' · ')}</p>
                    </td>
                    <td className="px-4 py-2.5 text-xs">
                      <p>{r.numero_economico ?? '—'}{r.placa ? ` · ${r.placa}` : ''}</p>
                      <p className="text-stone-500">{r.serie ?? ''}</p>
                    </td>
                    <td className="px-4 py-2.5"><p>{r.ubicacion ?? '—'}</p><p className="text-xs text-stone-500">{r.empresa}</p></td>
                    <td className="px-4 py-2.5">{r.responsable || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs">{(() => { const g = resg.get(r.id)
                      if (r.estatus !== 'asignado' || !g || !['asignacion', 'traspaso'].includes(g.tipo)) return <span className="text-stone-400">—</span>
                      const d = new Date(g.fecha), dias = Math.floor((Date.now() - d.getTime()) / 864e5)
                      return <><p>{d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: 'numeric' })}</p><p className="text-stone-500">{dias <= 0 ? 'hoy' : dias === 1 ? 'hace 1 día' : dias < 60 ? `hace ${dias} días` : `hace ${Math.round(dias / 30)} meses`}</p></>
                    })()}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs"><p title="Fecha de alta">{fechaMx(r.fecha_alta) || '—'}</p><p className="text-stone-500" title={r.ultimo_uso ? `Último uso: ${fechaMx(r.ultimo_uso)}` : 'Sin uso registrado'}>{r.ultimo_uso ? `Usado ${hace(r.ultimo_uso)}` : 'Sin uso'}</p></td>
                    <td className="px-4 py-2.5"><EstatusBadge estatus={r.estatus} /></td>
                    <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>{(() => { const g = resg.get(r.id); return g ? (
                      <div className="space-y-1">
                        <Firmas m={g} />
                        <div className="flex items-center gap-2 text-xs">
                          <Link to={`/resguardos/${g.movimiento_id}`} className="inline-flex items-center gap-1 text-marca hover:underline"><FileText size={12} />{g.folio}</Link>
                          <Link to={`/resguardos/${g.movimiento_id}?imprimir=1`} className="inline-flex items-center gap-1 text-stone-500 hover:text-marca" title="Imprimir resguardo"><Printer size={12} />Imprimir</Link>
                        </div>
                      </div>) : <span className="text-xs text-stone-400">Sin resguardo</span> })()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {filas && total > POR_PAGINA && (
          <div className="flex items-center justify-between border-t border-stone-200 px-4 py-2 text-sm">
            <span className="text-stone-500">Página {f.pagina} de {paginas}</span>
            <div className="flex gap-2">
              <button className="btn-sec px-2 py-1" disabled={f.pagina <= 1} onClick={() => setF('p', String(f.pagina - 1))} aria-label="Anterior"><ChevronLeft size={16} /></button>
              <button className="btn-sec px-2 py-1" disabled={f.pagina >= paginas} onClick={() => setF('p', String(f.pagina + 1))} aria-label="Siguiente"><ChevronRight size={16} /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

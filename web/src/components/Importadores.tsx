/** Importadores desde Excel para cada base de datos del sistema (catálogos, empleados, activos, licencias, inmuebles, almacén). */
import { useEffect, useState } from 'react'
import { supabase, mensajeError } from '../lib/supabase'
import { nombreEmpleado } from '../lib/hooks'
import { CATEGORIAS_CONS, UNIDADES } from '../lib/almacen'
import ImportarExcel, { normal, aFecha, aNumero, aBool, type ColImport, type ResultadoImport, type Variante, type ModoImport } from './ImportarExcel'
import type { CampoDef } from './Catalogo'

type R = Record<string, unknown> & { id: string }
type Filas = { n: number; datos: Record<string, string> }[]
type Base = { abierto: boolean; onCerrar: () => void; onListo: () => void }

/** Busca por nombre sin importar mayúsculas ni acentos (acepta varios nombres por registro). */
function indice(items: R[], ...nombres: ((r: R) => unknown)[]) {
  const m = new Map<string, R>()
  for (const it of items) for (const f of nombres) { const k = normal(f(it)); if (k && !m.has(k)) m.set(k, it) }
  return (v: string) => m.get(normal(v))
}
async function lista(tabla: string, select: string, soloActivos = true) {
  let q = supabase.from(tabla).select(select).limit(5000)
  if (soloActivos) q = q.eq('activo', true)
  const { data } = await q
  return (data as unknown as R[]) ?? []
}
const etqEmpresa = (e: R) => String(e.nombre_corto || e.nombre)

/** Inserta todo de un jalón; si algo falla, inserta uno por uno para decir qué renglón falló. */
async function insertar(tabla: string, filas: { n: number; fila: Record<string, unknown> }[], errores: ResultadoImport['errores']) {
  if (!filas.length) return 0
  const { error } = await supabase.from(tabla).insert(filas.map(f => f.fila))
  if (!error) return filas.length
  let ok = 0
  for (const f of filas) { const r = await supabase.from(tabla).insert(f.fila); if (r.error) errores.push({ fila: f.n, error: mensajeError(r.error) }); else ok++ }
  return ok
}

/**
 * Guarda según el modo: sobrescribir (actualiza los que coinciden por sus claves y agrega los nuevos)
 * o sustituir (además, elimina —o desactiva— los que ya estaban y no vienen en el archivo, solo dentro del mismo ámbito, p. ej. las empresas del archivo).
 */
async function guardar(tabla: string, filas: { n: number; fila: Record<string, unknown> }[], errores: ResultadoImport['errores'], modo: ModoImport,
  o: { claves: string[]; ambito?: string; desactivar?: boolean; soloSi?: Record<string, unknown>; nombre: string }) {
  const llave = (r: Record<string, unknown>) => { const v = o.claves.map(c => normal(r[c])); return v.every(x => !x) ? '' : v.join('|') }
  const ambitos = o.ambito ? [...new Set(filas.map(f => f.fila[o.ambito!]).filter(Boolean) as string[])] : null
  let q = supabase.from(tabla).select(['id', ...o.claves, ...(o.desactivar ? ['activo'] : [])].join(',')).limit(20000)
  if (ambitos) q = q.in(o.ambito!, ambitos.length ? ambitos : ['00000000-0000-0000-0000-000000000000'])
  for (const [c, v] of Object.entries(o.soloSi ?? {})) q = q.eq(c, v as string)
  const { data, error } = await q
  if (error) throw error
  const existentes = (data as unknown as (Record<string, unknown> & { id: string; activo?: boolean })[]) ?? []
  const porLlave = new Map<string, string>()
  for (const r of existentes) { const k = llave(r); if (k && !porLlave.has(k)) porLlave.set(k, r.id) }
  const usados = new Set<string>(), nuevos: typeof filas = []
  let actualizados = 0
  for (const f of filas) {
    const id = porLlave.get(llave(f.fila))
    if (id && !usados.has(id)) {
      usados.add(id)
      const r = await supabase.from(tabla).update(f.fila).eq('id', id)
      if (r.error) errores.push({ fila: f.n, error: mensajeError(r.error) }); else actualizados++
    } else nuevos.push(f)
  }
  const agregados = await insertar(tabla, nuevos, errores)
  const avisos = [`${agregados} nuevo(s) y ${actualizados} actualizado(s).`]
  if (modo === 'sustituir') {
    const sobran = existentes.filter(r => !usados.has(r.id) && (!o.desactivar || r.activo !== false)).map(r => r.id)
    let quitados = 0, fallaron = 0
    for (let i = 0; i < sobran.length; i += 200) {
      const lote = sobran.slice(i, i + 200)
      const r = o.desactivar ? await supabase.from(tabla).update({ activo: false }).in('id', lote) : await supabase.from(tabla).delete().in('id', lote)
      if (r.error) fallaron += lote.length; else quitados += lote.length
    }
    avisos.push(`${quitados} ${o.nombre} que no venían en el archivo se eliminaron${o.desactivar ? ' (quedan en el historial)' : ''}.`)
    if (fallaron) avisos.push(`${fallaron} no se pudieron eliminar porque tienen información ligada.`)
  }
  return { ok: agregados + actualizados, avisos }
}

function useCargar<T>(abierto: boolean, fn: () => Promise<T>) {
  const [v, setV] = useState<T | null>(null)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (abierto) fn().then(setV) }, [abierto])
  return v
}

// ─────────────────────── Catálogos genéricos (sucursales, ubicaciones, categorías, marcas, CC…) ───────────────────────
export function ImportarCatalogo({ abierto, onCerrar, onListo, tabla, titulo, campos, porEmpresa }: Base & { tabla: string; titulo: string; campos: CampoDef[]; porEmpresa?: boolean }) {
  const datos = useCargar(abierto, async () => {
    const empresas = porEmpresa ? await lista('empresas', 'id,nombre,nombre_corto,razon_social') : []
    const refs: Record<string, R[]> = {}
    for (const c of campos.filter(c => c.tipo === 'ref')) refs[c.key] = await lista(c.ref!.tabla, c.ref!.select ?? (c.ref!.porEmpresa ? 'id,nombre,empresa_id' : 'id,nombre'))
    return { empresas, refs }
  })
  const etq = (c: CampoDef, r: R) => c.ref?.etiqueta ? c.ref.etiqueta(r) : String(r.nombre ?? '')
  const columnas: ColImport[] = [
    ...(porEmpresa ? [{ key: 'empresa', titulo: 'Empresa', requerido: true, valores: datos?.empresas.map(etqEmpresa), ejemplo: datos?.empresas[0] ? etqEmpresa(datos.empresas[0]) : '' }] : []),
    ...campos.map<ColImport>(c => ({ key: c.key, titulo: c.label.replace(/\s*\(.*\)$/, ''), requerido: c.requerido,
      tipo: c.tipo === 'numero' ? 'numero' : c.tipo === 'bool' ? 'bool' : 'texto',
      valores: c.tipo === 'enum' || c.tipo === 'multi' ? Object.values(c.opciones ?? {}) : c.tipo === 'ref' ? [...new Set((datos?.refs[c.key] ?? []).map(r => etq(c, r)))] : undefined,
      ayuda: c.tipo === 'multi' ? 'Uno o varios, separados por coma' : c.tipo === 'ref' ? `Nombre tal como está en ${c.ref!.tabla.replace(/_/g, ' ')}` : undefined,
      ejemplo: c.tipo === 'bool' ? 'Sí' : c.tipo === 'enum' ? Object.values(c.opciones ?? {})[0] : undefined })),
  ]
  const claveCat = campos.some(c => c.key === 'clave') ? 'clave' : campos.some(c => c.key === 'nombre') ? 'nombre' : campos[0]?.key
  async function procesar(filas: Filas, _v: string, modo: ModoImport): Promise<ResultadoImport> {
    const errores: ResultadoImport['errores'] = []
    const emp = indice(datos?.empresas ?? [], e => e.nombre, e => e.nombre_corto, e => e.razon_social)
    const listas: { n: number; fila: Record<string, unknown> }[] = []
    for (const f of filas) {
      const fila: Record<string, unknown> = { activo: true }
      let error = ''
      if (porEmpresa) { const e = emp(f.datos.empresa); if (!e) error = `Empresa "${f.datos.empresa}" no existe`; else fila.empresa_id = e.id }
      for (const c of campos) {
        const v = f.datos[c.key] ?? ''
        if (c.tipo === 'numero') fila[c.key] = v ? aNumero(v) : null
        else if (c.tipo === 'bool') fila[c.key] = v ? aBool(v) : (c.defecto ?? false)
        else if (c.tipo === 'enum') { const k = Object.entries(c.opciones ?? {}).find(([k, t]) => normal(k) === normal(v) || normal(t) === normal(v))?.[0]; if (v && !k) error ||= `${c.label}: "${v}" no es válido`; fila[c.key] = k ?? c.defecto ?? null }
        else if (c.tipo === 'multi') fila[c.key] = v.split(/[,;]/).map(x => Object.entries(c.opciones ?? {}).find(([k, t]) => normal(k) === normal(x) || normal(t) === normal(x))?.[0]).filter(Boolean)
        else if (c.tipo === 'ref') {
          if (!v) { fila[c.key] = null; continue }
          const rs = (datos?.refs[c.key] ?? []).filter(r => !c.ref!.porEmpresa || !fila.empresa_id || r.empresa_id === fila.empresa_id)
          const r = rs.find(r => normal(etq(c, r)) === normal(v) || normal(r.nombre) === normal(v) || normal(r.clave) === normal(v))
          if (!r) error ||= `${c.label}: "${v}" no existe`; fila[c.key] = r?.id ?? null
        } else fila[c.key] = v || null
      }
      if (error) errores.push({ fila: f.n, error }); else listas.push({ n: f.n, fila })
    }
    const r = await guardar(tabla, listas, errores, modo, { claves: porEmpresa ? ['empresa_id', claveCat] : [claveCat], ambito: porEmpresa ? 'empresa_id' : undefined, desactivar: true, nombre: 'registro(s)' })
    return { ok: r.ok, errores, avisos: r.avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo={titulo.toLowerCase()} columnas={columnas} procesar={procesar} nombreArchivo={tabla.replace(/_/g, '-')}
    llave={porEmpresa ? `empresa y ${claveCat}` : claveCat} sustituir={porEmpresa ? `los ${titulo.toLowerCase()} de esas empresas que no vengan en el archivo se eliminan` : `los ${titulo.toLowerCase()} que no vengan en el archivo se eliminan`} />
}

// ─────────────────────── Empleados ───────────────────────
export function ImportarEmpleadosExcel({ abierto, onCerrar, onListo, empresaId }: Base & { empresaId?: string }) {
  const datos = useCargar(abierto, async () => ({ empresas: await lista('empresas', 'id,nombre,nombre_corto,razon_social'), deptos: await lista('departamentos', 'id,nombre,empresa_id') }))
  const columnas: ColImport[] = [
    { key: 'empresa', titulo: 'Empresa', requerido: !empresaId, valores: datos?.empresas.map(etqEmpresa), ayuda: empresaId ? 'Si la dejas vacía se usa la empresa que estás viendo' : undefined, ejemplo: datos?.empresas[0] ? etqEmpresa(datos.empresas[0]) : '' },
    { key: 'nombres', titulo: 'Nombre(s)', requerido: true, ejemplo: 'Juan Carlos' }, { key: 'apellidos', titulo: 'Apellidos', ejemplo: 'Pérez López' },
    { key: 'codigo', titulo: 'No. de empleado', ejemplo: '1024' }, { key: 'puesto', titulo: 'Puesto', ejemplo: 'Residente de obra' },
    { key: 'depto', titulo: 'Departamento', ayuda: 'Si no existe en esa empresa, se crea', ejemplo: 'Obra' },
    { key: 'email', titulo: 'Correo', ejemplo: 'jperez@grupofirmedemexico.com' }, { key: 'telefono', titulo: 'Teléfono', ejemplo: '612 000 0000' },
  ]
  async function procesar(filas: Filas, _v: string, modo: ModoImport): Promise<ResultadoImport> {
    const errores: ResultadoImport['errores'] = []
    const emp = indice(datos?.empresas ?? [], e => e.nombre, e => e.nombre_corto, e => e.razon_social)
    const deptos = [...(datos?.deptos ?? [])]
    const listas: { n: number; fila: Record<string, unknown> }[] = []
    for (const f of filas) {
      const e = f.datos.empresa ? emp(f.datos.empresa) : empresaId ? { id: empresaId } as R : undefined
      if (!e) { errores.push({ fila: f.n, error: `Empresa "${f.datos.empresa}" no existe` }); continue }
      let depto: string | null = null
      if (f.datos.depto) {
        let d = deptos.find(x => x.empresa_id === e.id && normal(x.nombre) === normal(f.datos.depto))
        if (!d) { const r = await supabase.from('departamentos').insert({ empresa_id: e.id, nombre: f.datos.depto.trim() }).select('id,nombre,empresa_id').single(); if (r.data) { d = r.data as R; deptos.push(d) } }
        depto = d?.id ?? null
      }
      listas.push({ n: f.n, fila: { empresa_id: e.id, nombres: f.datos.nombres, apellidos: f.datos.apellidos || null, codigo: f.datos.codigo || null, puesto: f.datos.puesto || null,
        departamento_id: depto, email: f.datos.email || null, telefono: f.datos.telefono || null } })
    }
    const r = await guardar('empleados', listas, errores, modo, { claves: ['empresa_id', 'nombres', 'apellidos'], ambito: 'empresa_id', desactivar: true, nombre: 'empleado(s)' })
    return { ok: r.ok, errores, avisos: r.avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo="empleados" columnas={columnas} procesar={procesar} nombreArchivo="empleados"
    llave="empresa, nombre y apellidos" sustituir="los empleados de esas empresas que no vengan en el archivo se dan de baja" />
}

// ─────────────────────── Activos (plantilla según la categoría) ───────────────────────
const esComputo = (n: string) => /c[oó]mputo|inform[aá]tic|laptop|computadora|escritorio|servidor|tablet|monitor|impresora/i.test(n)
const esTelefonia = (n: string) => /tel[eé]fon|celular|radio|smartphone/i.test(n)
const esMaquinaria = (n: string) => /maquinaria|retro|excavadora|cargador|compactador|grúa|grua|montacargas|tractor/i.test(n)
const EXTRA_NOTAS: Record<string, string> = { procesador: 'Procesador', ram: 'Memoria RAM', disco: 'Almacenamiento', so: 'Sistema operativo', imei: 'IMEI', linea: 'Número de línea', compania: 'Compañía' }

export function ImportarActivos({ abierto, onCerrar, onListo }: Base) {
  const datos = useCargar(abierto, async () => ({
    empresas: await lista('empresas', 'id,nombre,nombre_corto,razon_social'), categorias: await lista('categorias', 'id,nombre,padre_id,es_vehiculo'),
    marcas: await lista('marcas', 'id,nombre'), modelos: await lista('modelos', 'id,nombre,marca_id,categoria_id'),
    ubicaciones: await lista('ubicaciones', 'id,nombre,codigo,empresa_id'), empleados: await lista('empleados', 'id,nombres,apellidos,empresa_id'),
  }))
  const cats = datos?.categorias ?? []
  const nombreCat = (id: string) => cats.find(c => c.id === id)
  const variantes: Variante[] = cats.filter(c => c.padre_id || !cats.some(h => h.padre_id === c.id)).map(c => ({ id: c.id, nombre: String(c.nombre), grupo: c.padre_id ? String(nombreCat(String(c.padre_id))?.nombre ?? '') : 'Otros' }))
    .sort((a, b) => (a.grupo ?? '').localeCompare(b.grupo ?? '') || a.nombre.localeCompare(b.nombre))
  const tipoDe = (id: string) => {
    const c = nombreCat(id); if (!c) return { vehiculo: false, nombre: '' }
    const padre = c.padre_id ? nombreCat(String(c.padre_id)) : undefined
    const nombre = `${padre?.nombre ?? ''} ${c.nombre}`
    return { vehiculo: !!c.es_vehiculo || !!padre?.es_vehiculo, nombre, maquinaria: esMaquinaria(nombre), computo: esComputo(nombre), telefonia: esTelefonia(nombre) }
  }
  const columnas = (variante: string): ColImport[] => {
    const t = tipoDe(variante), c = nombreCat(variante)
    return [
      { key: 'empresa', titulo: 'Empresa', requerido: true, valores: datos?.empresas.map(etqEmpresa), ejemplo: datos?.empresas[0] ? etqEmpresa(datos.empresas[0]) : '' },
      { key: 'categoria', titulo: 'Categoría', requerido: !variante, valores: variantes.map(v => v.nombre), ayuda: variante ? `Si la dejas vacía se usa "${c?.nombre}"` : 'Tipo o subtipo de equipo', ejemplo: String(c?.nombre ?? 'Laptops') },
      { key: 'descripcion', titulo: 'Descripción', requerido: true, ejemplo: t.vehiculo ? 'Camioneta pick-up doble cabina' : t.computo ? 'Laptop 15.6" Core i7 16 GB' : 'Rotomartillo SDS' },
      { key: 'marca', titulo: 'Marca', ayuda: 'Si no existe, se crea', ejemplo: t.vehiculo ? 'Nissan' : t.computo ? 'Dell' : 'Bosch' },
      { key: 'modelo', titulo: 'Modelo', ayuda: 'Si no existe, se crea con esa marca y categoría', ejemplo: t.vehiculo ? 'NP300' : t.computo ? 'Inspiron 15' : 'GBH 2-28' },
      { key: 'serie', titulo: t.vehiculo ? 'VIN / No. de serie' : 'No. de serie', ejemplo: t.vehiculo ? '3N6AD33A0KK800001' : 'CRH6VB4' },
      { key: 'eco', titulo: 'No. económico', ejemplo: t.vehiculo ? 'CP-12' : '' },
      { key: 'nfc', titulo: 'Sticker NFC', ayuda: 'Número del chip (opcional; también se puede ligar después)', ejemplo: '04A2B3C4D5E680' },
      ...(t.vehiculo ? [
        { key: 'placa', titulo: 'Placa', ejemplo: 'CZ-1234-A' }, { key: 'anio', titulo: 'Año', tipo: 'numero' as const, ejemplo: '2024' }, { key: 'color', titulo: 'Color', ejemplo: 'Blanco' },
        { key: 'motor', titulo: 'No. de motor' }, { key: 'km', titulo: t.maquinaria ? 'Horómetro' : 'Kilometraje', tipo: 'numero' as const, ejemplo: t.maquinaria ? '6130' : '48250' },
        { key: 'combustible', titulo: 'Combustible', valores: ['Gasolina', 'Diésel', 'Gas LP', 'Eléctrico', 'Híbrido'], ejemplo: 'Diésel' },
        { key: 'transmision', titulo: 'Transmisión', valores: ['Manual', 'Automática'], ejemplo: 'Manual' }, { key: 'version', titulo: 'Versión', ejemplo: 'Doble cabina 4x4' },
        { key: 'tarjeta', titulo: 'Tarjeta de circulación' }, { key: 'poliza', titulo: 'Póliza de seguro', ejemplo: 'Qualitas 123456' },
      ] : []),
      ...(t.computo ? [{ key: 'procesador', titulo: 'Procesador', ejemplo: 'Core i7 1355U' }, { key: 'ram', titulo: 'Memoria RAM', ejemplo: '16 GB' }, { key: 'disco', titulo: 'Almacenamiento', ejemplo: 'SSD 512 GB' }, { key: 'so', titulo: 'Sistema operativo', ejemplo: 'Windows 11 Pro' }] : []),
      ...(t.telefonia ? [{ key: 'imei', titulo: 'IMEI', ejemplo: '356938035643809' }, { key: 'linea', titulo: 'Número de línea', ejemplo: '612 000 0000' }, { key: 'compania', titulo: 'Compañía', ejemplo: 'Telcel' }] : []),
      { key: 'ubicacion', titulo: 'Ubicación', valores: [...new Set((datos?.ubicaciones ?? []).map(u => String(u.nombre)))], ayuda: 'Nombre o código de la ubicación de esa empresa' },
      { key: 'responsable', titulo: 'Responsable', ayuda: 'Nombre completo del empleado (de cualquier empresa). Se genera su resguardo.', ejemplo: 'Juan Pérez López' },
      { key: 'fecha', titulo: 'Fecha de alta', tipo: 'fecha', ejemplo: '2026-11-20' }, { key: 'factura', titulo: 'Factura' },
      { key: 'garantia', titulo: 'Garantía hasta', tipo: 'fecha', ejemplo: '2027-11-20' }, { key: 'garantia_con', titulo: 'Garantía con', ejemplo: 'Dell' },
      { key: 'valor', titulo: 'Valor de referencia', tipo: 'numero' }, { key: 'notas', titulo: 'Notas' },
    ]
  }
  async function procesar(filas: Filas, variante: string, _modo: ModoImport): Promise<ResultadoImport> {
    if (!datos) throw new Error('Cargando catálogos, intenta de nuevo.')
    let actualizados = 0
    const errores: ResultadoImport['errores'] = []
    const emp = indice(datos.empresas, e => e.nombre, e => e.nombre_corto, e => e.razon_social)
    const cat = indice(datos.categorias, c => c.nombre)
    const marcas = [...datos.marcas], modelos = [...datos.modelos]
    const persona = indice(datos.empleados, e => nombreEmpleado(e as never), e => `${e.apellidos ?? ''} ${e.nombres}`)
    const asignar = new Map<string, { empresa: string; empleado: string; nombre: string; ids: string[]; filas: number[] }>()
    let ok = 0, nuevas = 0
    for (const f of filas) {
      const d = f.datos
      try {
        const e = emp(d.empresa); if (!e) throw new Error(`Empresa "${d.empresa}" no existe`)
        const c = d.categoria ? cat(d.categoria) : nombreCat(variante); if (!c) throw new Error(d.categoria ? `Categoría "${d.categoria}" no existe` : 'Falta la categoría')
        let marcaId: string | null = null, modeloId: string | null = null
        if (d.marca) {
          let m = marcas.find(x => normal(x.nombre) === normal(d.marca))
          if (!m) { const r = await supabase.from('marcas').insert({ nombre: d.marca.trim(), sitio: /^[a-z0-9-]+$/i.test(d.marca.trim()) ? `${d.marca.trim().toLowerCase()}.com` : null }).select('id,nombre').single(); if (r.error) throw r.error; m = r.data as R; marcas.push(m); nuevas++ }
          marcaId = m.id
          if (d.modelo) {
            let mo = modelos.find(x => x.marca_id === marcaId && normal(x.nombre) === normal(d.modelo))
            if (!mo) { const r = await supabase.from('modelos').insert({ nombre: d.modelo.trim(), marca_id: marcaId, categoria_id: c.id, descripcion: d.descripcion }).select('id,nombre,marca_id,categoria_id').single(); if (r.error) throw r.error; mo = r.data as R; modelos.push(mo); nuevas++ }
            modeloId = mo.id
          }
        }
        const u = d.ubicacion ? datos.ubicaciones.find(x => x.empresa_id === e.id && (normal(x.nombre) === normal(d.ubicacion) || normal(x.codigo) === normal(d.ubicacion))) : undefined
        if (d.ubicacion && !u) throw new Error(`Ubicación "${d.ubicacion}" no existe en ${etqEmpresa(e)}`)
        const resp = d.responsable ? persona(d.responsable) : undefined
        if (d.responsable && !resp) throw new Error(`Empleado "${d.responsable}" no existe`)
        const extras = Object.entries(EXTRA_NOTAS).filter(([k]) => d[k]).map(([k, t]) => `${t}: ${d[k]}`)
        const notas = [extras.join(' · '), d.factura && `Factura ${d.factura}`, d.notas].filter(Boolean).join('\n') || null
        const campos = { empresa_id: e.id, categoria_id: c.id, marca_id: marcaId, modelo_id: modeloId, descripcion: d.descripcion.trim(),
          serie: d.serie || null, numero_economico: d.eco || null, ubicacion_id: u?.id ?? null, fecha_alta: aFecha(d.fecha) ?? undefined,
          valor_referencia: d.valor ? aNumero(d.valor) : null, notas, garantia_hasta: aFecha(d.garantia), garantia_proveedor: d.garantia_con || null, nfc_uid: d.nfc || null }
        // Sobrescribir: si ya existe (misma serie o mismo No. económico en esa empresa), se actualiza en vez de duplicarlo
        let existente: string | null = null
        if (d.serie || d.eco) {
          const filtro = [d.serie && `serie.eq.${d.serie.replace(/[,()"]/g, '')}`, d.eco && `numero_economico.eq.${d.eco.replace(/[,()"]/g, '')}`].filter(Boolean).join(',')
          const x = await supabase.from('activos').select('id').eq('empresa_id', e.id).neq('estatus', 'baja').or(filtro).limit(1).maybeSingle()
          existente = (x.data as { id: string } | null)?.id ?? null
        }
        let id: string
        if (existente) {
          const { fecha_alta: _fa, nfc_uid, ...resto } = campos
          const r = await supabase.from('activos').update({ ...resto, ...(nfc_uid ? { nfc_uid } : {}) }).eq('id', existente)
          if (r.error) throw r.error
          id = existente; actualizados++
        } else {
          const r = await supabase.from('activos').insert(campos).select('id').single()
          if (r.error) throw r.error
          id = (r.data as { id: string }).id
        }
        const t = tipoDe(c.id)
        if (t.vehiculo && (d.placa || d.anio || d.color || d.motor || d.km || d.combustible || d.transmision || d.version || d.tarjeta || d.poliza)) {
          await supabase.from('activo_vehiculo').upsert({ activo_id: id, placa: d.placa?.toUpperCase() || null, anio: d.anio ? aNumero(d.anio) : null, color: d.color || null, numero_motor: d.motor || null,
            kilometraje: d.km ? aNumero(d.km) : null, combustible: d.combustible || null, transmision: d.transmision || null, version: d.version || null, tarjeta_circulacion: d.tarjeta || null, poliza: d.poliza || null }, { onConflict: 'activo_id' })
        }
        if (d.km && Number(aNumero(d.km)) > 0) await supabase.from('lecturas').insert({ activo_id: id, empresa_id: e.id, tipo: t.maquinaria ? 'horas' : 'km', valor: aNumero(d.km), nota: 'Importado de Excel' })
        if (resp && !existente) { const k = `${e.id}|${resp.id}`; const g = asignar.get(k) ?? { empresa: e.id, empleado: resp.id, nombre: nombreEmpleado(resp as never), ids: [], filas: [] }; g.ids.push(id); g.filas.push(f.n); asignar.set(k, g) }
        ok++
      } catch (err) { errores.push({ fila: f.n, error: mensajeError(err) }) }
    }
    const avisos: string[] = []
    let asignados = 0
    for (const g of asignar.values()) {
      const r = await supabase.rpc('registrar_movimiento', { p_tipo: 'asignacion', p_empresa: g.empresa, p_activos: g.ids, p_a_empleado: g.empleado, p_a_ubicacion: null,
        p_entrega_nombre: 'Departamento de TICS', p_recibe_nombre: g.nombre, p_notas: 'Importado de Excel', p_estados: {} })
      if (r.error) avisos.push(`No se pudo asignar a ${g.nombre} (filas ${g.filas.join(', ')}): ${mensajeError(r.error)}. Quedaron disponibles.`)
      else asignados += g.ids.length
    }
    if (asignados) avisos.unshift(`${asignados} quedaron asignados con su resguardo pendiente de firma.`)
    if (nuevas) avisos.push(`Se agregaron ${nuevas} marca(s) o modelo(s) nuevos al catálogo.`)
    if (actualizados) avisos.unshift(`${actualizados} ya existían (misma serie o No. económico) y se actualizaron.`)
    return { ok, errores, avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo="activos" columnas={columnas} variantes={variantes} etiquetaVariante="Categoría del equipo"
    procesar={procesar} nombreArchivo="activos" llave="serie o No. económico" sustituir={false} />
}

// ─────────────────────── Licencias de software ───────────────────────
const TIPOS_LIC: Record<string, string> = { suscripcion: 'Suscripción', perpetua: 'Perpetua', cuenta: 'Cuenta / correo', dominio: 'Dominio / hosting', otro: 'Otro' }
export function ImportarLicencias({ abierto, onCerrar, onListo }: Base) {
  const datos = useCargar(abierto, async () => ({ empresas: await lista('empresas', 'id,nombre,nombre_corto,razon_social') }))
  const columnas: ColImport[] = [
    { key: 'empresa', titulo: 'Empresa', requerido: true, valores: datos?.empresas.map(etqEmpresa) },
    { key: 'nombre', titulo: 'Licencia o cuenta', requerido: true, ejemplo: 'Microsoft 365 Business Standard' }, { key: 'fabricante', titulo: 'Fabricante', ejemplo: 'Microsoft' },
    { key: 'tipo', titulo: 'Tipo', valores: Object.values(TIPOS_LIC), ejemplo: 'Suscripción' }, { key: 'asientos', titulo: 'Lugares', tipo: 'numero', ayuda: 'Vacío = sin límite', ejemplo: '25' },
    { key: 'inicio', titulo: 'Inicio', tipo: 'fecha' }, { key: 'vence', titulo: 'Vencimiento', tipo: 'fecha', ejemplo: '2027-01-31' },
    { key: 'auto', titulo: 'Se renueva sola', tipo: 'bool', ejemplo: 'No' }, { key: 'proveedor', titulo: 'Proveedor' }, { key: 'referencia', titulo: 'Contrato o referencia', ayuda: 'No pongas contraseñas ni claves de producto' }, { key: 'notas', titulo: 'Notas' },
  ]
  async function procesar(filas: Filas, _v: string, modo: ModoImport): Promise<ResultadoImport> {
    const errores: ResultadoImport['errores'] = []
    const emp = indice(datos?.empresas ?? [], e => e.nombre, e => e.nombre_corto, e => e.razon_social)
    const listas = filas.flatMap(f => {
      const d = f.datos, e = emp(d.empresa)
      if (!e) { errores.push({ fila: f.n, error: `Empresa "${d.empresa}" no existe` }); return [] }
      const tipo = Object.entries(TIPOS_LIC).find(([k, t]) => normal(k) === normal(d.tipo) || normal(t) === normal(d.tipo))?.[0] ?? 'suscripcion'
      return [{ n: f.n, fila: { empresa_id: e.id, nombre: d.nombre, fabricante: d.fabricante || null, tipo, asientos: d.asientos ? aNumero(d.asientos) : null, fecha_inicio: aFecha(d.inicio), fecha_vencimiento: aFecha(d.vence),
        renovacion_automatica: aBool(d.auto), proveedor: d.proveedor || null, referencia: d.referencia || null, notas: d.notas || null } }]
    })
    const r = await guardar('licencias_software', listas, errores, modo, { claves: ['empresa_id', 'nombre'], ambito: 'empresa_id', desactivar: true, nombre: 'licencia(s)' })
    return { ok: r.ok, errores, avisos: r.avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo="licencias" columnas={columnas} procesar={procesar} nombreArchivo="licencias"
    llave="empresa y nombre" sustituir="las licencias de esas empresas que no vengan en el archivo se eliminan" />
}

// ─────────────────────── Inmuebles ───────────────────────
const TIPOS_INM: Record<string, string> = { terreno: 'Terreno', oficina: 'Oficina', hospedaje: 'Unidades de hospedaje', residencia: 'Residencia ejecutiva', bodega: 'Bodega', taller: 'Taller', campamento: 'Campamento', patio: 'Campamento de maquinaria', casa_personal: 'Casa para personal', edificacion_proceso: 'Edificación en proceso' }
const CLASIF: Record<string, string> = { urbana: 'Urbana', suburbana: 'Suburbana', rustica: 'Rústica o rural' }
const SITUACION: Record<string, string> = { no_disponible: 'No disponible', en_proceso: 'En proceso', reserva: 'De reserva', en_desarrollo: 'En desarrollo', renta: 'En renta', oficina: 'Oficina', campamento: 'Campamento', empresa_socios: 'Empresa y/o socios' }
const SERV: Record<string, string> = { agua: 'Agua', luz: 'Luz', drenaje: 'Drenaje', internet: 'Internet', gas: 'Gas', pavimento: 'Pavimento' }
const clave = (m: Record<string, string>, v: string) => Object.entries(m).find(([k, t]) => normal(k) === normal(v) || normal(t) === normal(v))?.[0]
export function ImportarInmuebles({ abierto, onCerrar, onListo }: Base) {
  const datos = useCargar(abierto, async () => ({ empresas: await lista('empresas', 'id,nombre,nombre_corto,razon_social') }))
  const columnas: ColImport[] = [
    { key: 'empresa', titulo: 'Empresa', requerido: true, valores: datos?.empresas.map(etqEmpresa) }, { key: 'nombre', titulo: 'Nombre', requerido: true, ejemplo: 'Terreno El Centenario' },
    { key: 'tipo', titulo: 'Tipo', valores: Object.values(TIPOS_INM), ejemplo: 'Terreno' }, { key: 'propietario', titulo: 'Propietario' }, { key: 'catastral', titulo: 'Clave catastral' },
    { key: 'terreno', titulo: 'Superficie de terreno (m²)', tipo: 'numero' }, { key: 'construccion', titulo: 'Superficie de construcción (m²)', tipo: 'numero' },
    { key: 'calle', titulo: 'Calle' }, { key: 'numero', titulo: 'Número exterior' }, { key: 'colonia', titulo: 'Colonia' }, { key: 'municipio', titulo: 'Municipio', ejemplo: 'La Paz' },
    { key: 'estado', titulo: 'Estado', ejemplo: 'Baja California Sur' }, { key: 'cp', titulo: 'C.P.' },
    { key: 'clasificacion', titulo: 'Clasificación', valores: Object.values(CLASIF) }, { key: 'situacion', titulo: 'Situación', valores: Object.values(SITUACION) },
    { key: 'servicios', titulo: 'Servicios', valores: Object.values(SERV), ayuda: 'Separados por coma', ejemplo: 'Agua, Luz' },
    { key: 'latitud', titulo: 'Latitud', tipo: 'numero' }, { key: 'longitud', titulo: 'Longitud', tipo: 'numero' }, { key: 'observaciones', titulo: 'Observaciones' },
  ]
  async function procesar(filas: Filas, _v: string, modo: ModoImport): Promise<ResultadoImport> {
    const errores: ResultadoImport['errores'] = []
    const emp = indice(datos?.empresas ?? [], e => e.nombre, e => e.nombre_corto, e => e.razon_social)
    const listas = filas.flatMap(f => {
      const d = f.datos, e = emp(d.empresa)
      if (!e) { errores.push({ fila: f.n, error: `Empresa "${d.empresa}" no existe` }); return [] }
      return [{ n: f.n, fila: { empresa_id: e.id, nombre: d.nombre, tipo: clave(TIPOS_INM, d.tipo) ?? 'terreno', propietario: d.propietario || null, clave_catastral: d.catastral || null,
        superficie_terreno: d.terreno ? aNumero(d.terreno) : null, superficie_construccion: d.construccion ? aNumero(d.construccion) : null, calle: d.calle || null, numero_ext: d.numero || null,
        colonia: d.colonia || null, municipio: d.municipio || null, estado: d.estado || 'Baja California Sur', cp: d.cp || null, clasificacion: d.clasificacion ? clave(CLASIF, d.clasificacion) ?? null : null,
        situacion: d.situacion ? clave(SITUACION, d.situacion) ?? null : null, servicios: (d.servicios ?? '').split(/[,;]/).map(x => clave(SERV, x)).filter(Boolean),
        latitud: d.latitud ? aNumero(d.latitud) : null, longitud: d.longitud ? aNumero(d.longitud) : null, observaciones: d.observaciones || null } }]
    })
    const r = await guardar('inmuebles', listas.map(x => ({ ...x, fila: { ...x.fila, activo: true } })), errores, modo, { claves: ['empresa_id', 'nombre'], ambito: 'empresa_id', desactivar: true, nombre: 'inmueble(s)' })
    return { ok: r.ok, errores, avisos: r.avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo="inmuebles" columnas={columnas} procesar={procesar} nombreArchivo="inmuebles"
    llave="empresa y nombre" sustituir="los inmuebles de esas empresas que no vengan en el archivo se eliminan (sus documentos y pagos quedan en el historial)" />
}

// ─────────────────────── Almacén (artículos y existencia inicial) ───────────────────────
export function ImportarConsumibles({ abierto, onCerrar, onListo }: Base) {
  const datos = useCargar(abierto, async () => ({ empresas: await lista('empresas', 'id,nombre,nombre_corto,razon_social'), ubicaciones: await lista('ubicaciones', 'id,nombre,codigo,empresa_id'), consumibles: await lista('consumibles', 'id,nombre,marca') }))
  const columnas: ColImport[] = [
    { key: 'nombre', titulo: 'Artículo', requerido: true, ejemplo: 'Casco de seguridad blanco' }, { key: 'categoria', titulo: 'Categoría', valores: CATEGORIAS_CONS, ejemplo: 'EPP' },
    { key: 'unidad', titulo: 'Unidad', valores: UNIDADES, ejemplo: 'pieza' }, { key: 'marca', titulo: 'Marca', ejemplo: 'MSA' }, { key: 'minimo', titulo: 'Existencia mínima', tipo: 'numero', ejemplo: '10' },
    { key: 'empresa', titulo: 'Empresa', valores: datos?.empresas.map(etqEmpresa), ayuda: 'Solo si vas a cargar existencia inicial' },
    { key: 'ubicacion', titulo: 'Almacén / ubicación', valores: [...new Set((datos?.ubicaciones ?? []).map(u => String(u.nombre)))] },
    { key: 'cantidad', titulo: 'Existencia inicial', tipo: 'numero', ejemplo: '50' }, { key: 'lote', titulo: 'Lote' },
  ]
  async function procesar(filas: Filas, _v: string, modo: ModoImport): Promise<ResultadoImport> {
    const errores: ResultadoImport['errores'] = []
    const emp = indice(datos?.empresas ?? [], e => e.nombre, e => e.nombre_corto, e => e.razon_social)
    const cons = [...(datos?.consumibles ?? [])]
    const vistos = new Set<string>()
    let ok = 0, entradas = 0, actualizados = 0
    for (const f of filas) {
      const d = f.datos
      try {
        let c = cons.find(x => normal(x.nombre) === normal(d.nombre) && normal(x.marca) === normal(d.marca))
        if (c) {
          const cambios: Record<string, unknown> = {}
          if (d.categoria) cambios.categoria = CATEGORIAS_CONS.find(x => normal(x) === normal(d.categoria)) ?? d.categoria
          if (d.unidad) cambios.unidad = UNIDADES.find(x => normal(x) === normal(d.unidad)) ?? 'pieza'
          if (d.minimo) cambios.minimo = aNumero(d.minimo)
          if (Object.keys(cambios).length) { const r = await supabase.from('consumibles').update(cambios).eq('id', c.id); if (r.error) throw r.error; actualizados++ }
        }
        if (!c) {
          const r = await supabase.from('consumibles').insert({ nombre: d.nombre.trim(), categoria: CATEGORIAS_CONS.find(x => normal(x) === normal(d.categoria)) ?? (d.categoria || null),
            unidad: UNIDADES.find(x => normal(x) === normal(d.unidad)) ?? 'pieza', marca: d.marca || null, minimo: d.minimo ? aNumero(d.minimo) : 0 }).select('id,nombre,marca').single()
          if (r.error) throw r.error; c = r.data as R; cons.push(c)
        }
        vistos.add(c.id)
        const cant = d.cantidad ? Number(aNumero(d.cantidad)) : 0
        if (cant > 0) {
          const e = emp(d.empresa); if (!e) throw new Error(`Para la existencia inicial falta una empresa válida ("${d.empresa}")`)
          const u = d.ubicacion ? datos?.ubicaciones.find(x => x.empresa_id === e.id && (normal(x.nombre) === normal(d.ubicacion) || normal(x.codigo) === normal(d.ubicacion))) : undefined
          if (d.ubicacion && !u) throw new Error(`Ubicación "${d.ubicacion}" no existe en ${etqEmpresa(e)}`)
          const r = await supabase.from('movimientos_consumible').insert({ consumible_id: c.id, empresa_id: e.id, ubicacion_id: u?.id ?? null, tipo: 'entrada', cantidad: cant, lote: d.lote || null, notas: 'Existencia inicial (importada de Excel)' })
          if (r.error) throw r.error
          entradas++
        }
        ok++
      } catch (err) { errores.push({ fila: f.n, error: mensajeError(err) }) }
    }
    const avisos = [...(actualizados ? [`${actualizados} artículo(s) actualizados.`] : []), ...(entradas ? [`${entradas} con existencia inicial registrada como entrada.`] : [])]
    if (modo === 'sustituir') {
      const sobran = cons.filter(x => !vistos.has(x.id)).map(x => x.id)
      if (sobran.length) { const r = await supabase.from('consumibles').update({ activo: false }).in('id', sobran); avisos.push(r.error ? `No se pudieron quitar los artículos que no venían: ${mensajeError(r.error)}` : `${sobran.length} artículo(s) que no venían en el archivo se eliminaron del catálogo (sus movimientos quedan en el historial).`) }
    }
    return { ok, errores, avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo="artículos de almacén" columnas={columnas} procesar={procesar} nombreArchivo="almacen"
    llave="artículo y marca" sustituir="los artículos del catálogo que no vengan en el archivo se eliminan" />
}

// ─────────────────────── Servicios por pagar de los inmuebles ───────────────────────
const TIPOS_SERV: Record<string, string> = { luz: 'Luz (CFE)', agua: 'Agua', predial: 'Predial', internet: 'Internet', telefono: 'Teléfono', gas: 'Gas', renta: 'Renta', mantenimiento: 'Mantenimiento / cuota', seguro: 'Seguro', vigilancia: 'Vigilancia', basura: 'Recolección de basura', otro: 'Otro' }
const PERIOD: Record<string, string> = { unico: 'Una vez', mensual: 'Mensual', bimestral: 'Bimestral', trimestral: 'Trimestral', semestral: 'Semestral', anual: 'Anual' }
export function ImportarServicios({ abierto, onCerrar, onListo }: Base) {
  const datos = useCargar(abierto, async () => ({ inmuebles: await lista('inmuebles', 'id,nombre,codigo,empresa_id') }))
  const columnas: ColImport[] = [
    { key: 'inmueble', titulo: 'Inmueble', requerido: true, valores: datos?.inmuebles.map(i => `${i.codigo} · ${i.nombre}`), ayuda: 'Código (INM-0001) o nombre del inmueble', ejemplo: datos?.inmuebles[0] ? String(datos.inmuebles[0].codigo) : 'INM-0001' },
    { key: 'tipo', titulo: 'Tipo', valores: Object.values(TIPOS_SERV), ejemplo: 'Luz (CFE)' }, { key: 'concepto', titulo: 'Concepto', requerido: true, ejemplo: 'Luz oficina' },
    { key: 'proveedor', titulo: 'A quién se paga', ejemplo: 'CFE' }, { key: 'cuenta', titulo: 'No. de servicio', ejemplo: '123456789012' },
    { key: 'periodicidad', titulo: 'Cada cuándo', valores: Object.values(PERIOD), ejemplo: 'Bimestral' }, { key: 'fecha', titulo: 'Próximo vencimiento', requerido: true, tipo: 'fecha', ejemplo: '2026-12-15' },
    { key: 'monto', titulo: 'Monto aproximado', tipo: 'numero' }, { key: 'notas', titulo: 'Notas', ejemplo: 'Domiciliado' },
  ]
  async function procesar(filas: Filas, _v: string, modo: ModoImport): Promise<ResultadoImport> {
    const errores: ResultadoImport['errores'] = []
    const inm = indice(datos?.inmuebles ?? [], i => i.codigo, i => i.nombre, i => `${i.codigo} · ${i.nombre}`)
    const listas = filas.flatMap(f => {
      const d = f.datos, i = inm(d.inmueble)
      if (!i) { errores.push({ fila: f.n, error: `Inmueble "${d.inmueble}" no existe` }); return [] }
      return [{ n: f.n, fila: { inmueble_id: i.id, empresa_id: i.empresa_id, tipo: clave(TIPOS_SERV, d.tipo) ?? 'otro', concepto: d.concepto, proveedor: d.proveedor || null, cuenta: d.cuenta || null,
        periodicidad: clave(PERIOD, d.periodicidad) ?? 'mensual', fecha_limite: aFecha(d.fecha), monto: d.monto ? aNumero(d.monto) : null, notas: d.notas || null } }]
    })
    const r = await guardar('inmueble_pagos', listas, errores, modo, { claves: ['inmueble_id', 'concepto'], ambito: 'inmueble_id', soloSi: { pagado: false }, nombre: 'servicio(s) pendiente(s)' })
    return { ok: r.ok, errores, avisos: r.avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo="servicios de inmuebles" columnas={columnas} procesar={procesar} nombreArchivo="servicios-inmuebles"
    llave="inmueble y concepto" sustituir="los servicios sin pagar de esos inmuebles que no vengan en el archivo se eliminan (los ya pagados no se tocan)" />
}

// ─────────────────────── Actividades del equipo (agenda / calendario) ───────────────────────
const EST_ACT: Record<string, string> = { pendiente: 'Pendiente', en_curso: 'En curso', atorado: 'Atorado', listo: 'Listo' }
const PRI_ACT: Record<string, string> = { baja: 'Baja', media: 'Media', alta: 'Alta', urgente: 'Urgente' }
export function ImportarActividades({ abierto, onCerrar, onListo }: Base) {
  const datos = useCargar(abierto, async () => {
    const { data } = await supabase.rpc('usuarios_para_asignar')
    return { usuarios: ((data ?? []) as { id: string; nombre: string }[]).map(u => ({ ...u })) as R[], empresas: await lista('empresas', 'id,nombre,nombre_corto,razon_social') }
  })
  const columnas: ColImport[] = [
    { key: 'titulo', titulo: 'Actividad', requerido: true, ejemplo: 'Inventario de equipo de cómputo oficina centro' },
    { key: 'grupo', titulo: 'Grupo', ayuda: 'Ej. Sistemas, Obra, Administración. Vacío = General', ejemplo: 'Sistemas' },
    { key: 'responsable', titulo: 'Responsable', valores: datos?.usuarios.map(u => String(u.nombre)), ayuda: 'Nombre del usuario tal como aparece en el sistema', ejemplo: datos?.usuarios[0] ? String(datos.usuarios[0].nombre) : '' },
    { key: 'participantes', titulo: 'Participantes', ayuda: 'Otros usuarios, separados por coma' },
    { key: 'inicio', titulo: 'Fecha inicio', tipo: 'fecha', ejemplo: '2026-12-01' }, { key: 'fin', titulo: 'Fecha fin', tipo: 'fecha', ejemplo: '2026-12-05' },
    { key: 'estatus', titulo: 'Estatus', valores: Object.values(EST_ACT), ejemplo: 'Pendiente' }, { key: 'prioridad', titulo: 'Prioridad', valores: Object.values(PRI_ACT), ejemplo: 'Media' },
    { key: 'avance', titulo: 'Avance %', tipo: 'numero', ejemplo: '0' },
    { key: 'empresa', titulo: 'Empresa', valores: datos?.empresas.map(etqEmpresa), ayuda: 'Opcional' }, { key: 'descripcion', titulo: 'Descripción' },
  ]
  async function procesar(filas: Filas, _v: string, modo: ModoImport): Promise<ResultadoImport> {
    const errores: ResultadoImport['errores'] = []
    const usr = indice(datos?.usuarios ?? [], u => u.nombre)
    const emp = indice(datos?.empresas ?? [], e => e.nombre, e => e.nombre_corto, e => e.razon_social)
    const listas = filas.flatMap((f, i) => {
      const d = f.datos
      const resp = d.responsable ? usr(d.responsable) : undefined
      if (d.responsable && !resp) { errores.push({ fila: f.n, error: `Responsable "${d.responsable}" no es un usuario del sistema` }); return [] }
      const parts: string[] = []
      for (const p of (d.participantes ?? '').split(/[,;]/).map(x => x.trim()).filter(Boolean)) { const u = usr(p); if (u) parts.push(u.id); else errores.push({ fila: f.n, error: `Participante "${p}" no existe (se omitió)` }) }
      const e = d.empresa ? emp(d.empresa) : undefined
      if (d.empresa && !e) { errores.push({ fila: f.n, error: `Empresa "${d.empresa}" no existe` }); return [] }
      const estatus = clave(EST_ACT, d.estatus) ?? 'pendiente'
      const avance = d.avance ? Math.max(0, Math.min(100, Math.round(Number(aNumero(d.avance)) || 0))) : estatus === 'listo' ? 100 : 0
      return [{ n: f.n, fila: { titulo: d.titulo.trim(), grupo: d.grupo?.trim() || 'General', responsable_id: resp?.id ?? null, participantes: parts, fecha_inicio: aFecha(d.inicio), fecha_fin: aFecha(d.fin) ?? aFecha(d.inicio),
        estatus, prioridad: clave(PRI_ACT, d.prioridad) ?? 'media', avance, empresa_id: e?.id ?? null, descripcion: d.descripcion || null, orden: 1000 + i } }]
    })
    const r = await guardar('actividades', listas, errores, modo, { claves: ['grupo', 'titulo'], ambito: 'grupo', nombre: 'actividad(es)' })
    return { ok: r.ok, errores, avisos: r.avisos }
  }
  return <ImportarExcel abierto={abierto} onCerrar={onCerrar} onListo={onListo} titulo="actividades" columnas={columnas} procesar={procesar} nombreArchivo="actividades"
    llave="grupo y nombre de la actividad" sustituir="las actividades de esos grupos que no vengan en el archivo se eliminan" />
}

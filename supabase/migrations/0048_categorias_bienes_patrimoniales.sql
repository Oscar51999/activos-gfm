-- 0048 · Bienes Patrimoniales: nueva estructura de categorías (CAMBIOS_ERP.docx)
-- Renombra, fusiona y crea categorías; reclasifica vehículos (operativos / administrativos / directivos)
-- y el equipo topográfico que estaba suelto. Nada se borra: lo que sobra queda inactivo y sin equipos.
-- La raíz 'Vehículos' conserva su nombre (servicio, km y costo por vehículo dependen de él).

create or replace function privado.cat_raiz(p_nombre text) returns uuid language sql stable as $$
  select id from public.categorias where padre_id is null and lower(nombre) = lower(p_nombre) order by activo desc, created_at limit 1
$$;
create or replace function privado.cat_hijo(p_padre uuid, p_nombre text) returns uuid language sql stable as $$
  select id from public.categorias where padre_id = p_padre and lower(nombre) = lower(p_nombre) order by activo desc, created_at limit 1
$$;

-- Crea (o reactiva) una categoría; hereda clase ABC y vida útil del padre.
create or replace function privado.cat_asegura(p_padre uuid, p_nombre text, p_veh boolean) returns uuid language plpgsql as $$
declare v uuid;
begin
  v := case when p_padre is null then privado.cat_raiz(p_nombre) else privado.cat_hijo(p_padre, p_nombre) end;
  if v is null then
    insert into public.categorias (nombre, padre_id, es_vehiculo, clase_abc, vida_util_anios)
    select p_nombre, p_padre, p_veh, coalesce(p.clase_abc, 'C'), p.vida_util_anios
      from (select 1) x left join public.categorias p on p.id = p_padre
    returning id into v;
  else
    update public.categorias set activo = true, es_vehiculo = p_veh, updated_at = now() where id = v;
  end if;
  return v;
end $$;

-- Pasa todo lo que cuelga de una categoría a otra y la deja inactiva.
create or replace function privado.cat_fusiona(p_de uuid, p_a uuid) returns void language plpgsql as $$
begin
  if p_de is null or p_a is null or p_de = p_a then return; end if;
  update public.activos set categoria_id = p_a where categoria_id = p_de;
  update public.modelos set categoria_id = p_a where categoria_id = p_de;
  update public.requisitos_operacion set categoria_id = p_a where categoria_id = p_de;
  update public.propuestas_alta set categoria_id = p_a where categoria_id = p_de;
  update public.categorias set padre_id = p_a where padre_id = p_de;
  update public.categorias set activo = false, updated_at = now() where id = p_de;
end $$;

-- Renombra (si existe) o crea.
create or replace function privado.cat_renombra(p_padre uuid, p_viejo text, p_nuevo text, p_veh boolean) returns uuid language plpgsql as $$
declare v uuid; ya uuid;
begin
  v := case when p_padre is null then privado.cat_raiz(p_viejo) else privado.cat_hijo(p_padre, p_viejo) end;
  ya := case when p_padre is null then privado.cat_raiz(p_nuevo) else privado.cat_hijo(p_padre, p_nuevo) end;
  if v is null then return privado.cat_asegura(p_padre, p_nuevo, p_veh); end if;
  if ya is not null and ya <> v then perform privado.cat_fusiona(v, ya); update public.categorias set activo = true where id = ya; return ya; end if;
  update public.categorias set nombre = p_nuevo, activo = true, updated_at = now() where id = v;
  return v;
end $$;

do $$
declare
  veh uuid; v_oper uuid; v_admin uuid; v_dir uuid; v_cam uuid;
  rem uuid; rem_rv uuid;
  maq uuid; lig uuid; herr uuid; topo uuid; info uuid; com uuid; comp uuid; mob uuid; inf uuid; intang uuid; cust uuid; carr uuid;
  t_col uuid; t_eco uuid; t_esc uuid; t_dron uuid; t_gps uuid;
  directivos text[] := array['1FTNW21S53EC26963', '2HGFE1656NH800231', '1C6SRFHTXKN752642', '1FTFW1RG4JFC48426'];
  administrativos text[] := array['JN8CT3MT3TW012014', 'JN8CT3MT7TW012405', 'MA3JC74WXT0241360', 'MR0CX8CB3N0425497', 'JTDAE3AU9R3007582', 'JTDKDTB33M1146026'];
begin
  ------------------------------------------------------------------ Vehículos
  veh := privado.cat_asegura(null, 'Vehículos', true);
  v_oper  := privado.cat_asegura(veh, 'Vehículos operativos', true);
  v_admin := privado.cat_asegura(veh, 'Vehículos administrativos', true);
  v_dir   := privado.cat_asegura(veh, 'Directivos', true);
  v_cam   := privado.cat_renombra(veh, 'Camiones', 'Camiones (incluye pipa)', true);
  perform privado.cat_asegura(veh, 'Tractocamiones', true);
  perform privado.cat_asegura(veh, 'Transporte de personal', true);
  perform privado.cat_asegura(veh, 'En uso de terceros', true);
  perform privado.cat_asegura(veh, 'En consignación', true);

  -- Reclasifica: los que estaban en la raíz o en Pick-up/Sedán/SUV/Motocicletas.
  update public.activos a set categoria_id = case
           when upper(trim(a.serie)) = any(directivos) then v_dir
           when upper(trim(a.serie)) = any(administrativos) then v_admin
           else v_oper end
   where a.categoria_id = veh
      or a.categoria_id in (select id from public.categorias where padre_id = veh and nombre in ('Pick-up', 'Sedán', 'SUV', 'Motocicletas'));
  perform privado.cat_fusiona(privado.cat_hijo(veh, 'Pick-up'), v_oper);
  perform privado.cat_fusiona(privado.cat_hijo(veh, 'Sedán'), v_oper);
  perform privado.cat_fusiona(privado.cat_hijo(veh, 'SUV'), v_oper);
  perform privado.cat_fusiona(privado.cat_hijo(veh, 'Motocicletas'), v_oper);
  perform privado.cat_fusiona(privado.cat_hijo(veh, 'Carreras'), v_oper);

  ------------------------------------------------------------------ Remolques (categoría propia)
  rem := privado.cat_asegura(null, 'Remolques', true);
  rem_rv := privado.cat_asegura(rem, 'Remolques y RV', true);
  perform privado.cat_fusiona(privado.cat_hijo(veh, 'Remolques'), rem_rv);

  ------------------------------------------------------------------ Maquinaria Pesada
  maq := privado.cat_renombra(null, 'Maquinaria pesada', 'Maquinaria Pesada', true);
  perform privado.cat_asegura(maq, 'Excavadoras', true);
  perform privado.cat_asegura(maq, 'Retroexcavadoras', true);
  perform privado.cat_asegura(maq, 'Motoconformadoras', true);
  perform privado.cat_renombra(maq, 'Compactadores', 'Vibrocompactadores', true);
  perform privado.cat_fusiona(privado.cat_hijo(maq, 'Cargadores'), maq);
  perform privado.cat_fusiona(privado.cat_hijo(maq, 'Grúas y montacargas'), maq);

  ------------------------------------------------------------------ Maquinaria Ligera y Equipo Menor
  lig := privado.cat_renombra(null, 'Equipo menor', 'Maquinaria Ligera y Equipo Menor', false);
  herr := privado.cat_raiz('Herramienta');
  if herr is not null then
    perform privado.cat_renombra(herr, 'Soldadoras', 'Equipos de soldadura', false);
    perform privado.cat_fusiona(herr, lig);   -- sus subcategorías pasan a Maquinaria Ligera
  end if;
  update public.categorias set nombre = 'Equipos de soldadura' where padre_id = lig and nombre = 'Soldadoras';
  perform privado.cat_asegura(lig, x, false) from unnest(array['Compresores', 'Generadores', 'Bailarinas', 'Bombas', 'Herramienta manual',
    'Herramienta eléctrica', 'Equipo neumático', 'Equipos de soldadura', 'Cortadoras', 'Compactadoras ligeras', 'Vibradores', 'Escaleras']) x;
  perform privado.cat_fusiona(privado.cat_hijo(lig, 'Revolvedoras'), lig);

  ------------------------------------------------------------------ Equipo Topográfico
  topo := privado.cat_renombra(null, 'Equipo de topografía', 'Equipo Topográfico', false);
  perform privado.cat_asegura(topo, 'Estaciones totales', false);
  perform privado.cat_asegura(topo, 'Niveles', false);
  t_gps  := privado.cat_renombra(topo, 'GPS / GNSS', 'GPS RTK', false);
  t_dron := privado.cat_asegura(topo, 'Drones', false);
  t_esc  := privado.cat_asegura(topo, 'Escáner láser', false);
  t_col  := privado.cat_asegura(topo, 'Colimador', false);
  t_eco  := privado.cat_asegura(topo, 'Ecosondas', false);
  update public.activos set categoria_id = case
           when descripcion ~* 'colimador' then t_col
           when descripcion ~* 'ecosonda' then t_eco
           when descripcion ~* 'slam|lidar|l[aá]ser|esc[aá]ner' then t_esc
           when descripcion ~* 'zenmuse|dron|drone|matrice|phantom|mavic' then t_dron
           when descripcion ~* 'colectora|gps|gnss|rtk|receptor' then t_gps
           else categoria_id end
   where categoria_id = topo;

  ------------------------------------------------------------------ Equipo Informático
  info := privado.cat_renombra(null, 'Equipo de cómputo', 'Equipo Informático', false);
  comp := privado.cat_renombra(info, 'Laptops', 'Computadoras (lap top y CPU)', false);
  perform privado.cat_fusiona(privado.cat_hijo(info, 'Computadoras de escritorio'), comp);
  perform privado.cat_fusiona(privado.cat_hijo(info, 'Accesorios de cómputo'), comp);
  perform privado.cat_renombra(info, 'Impresoras y multifuncionales', 'Impresoras', false);
  perform privado.cat_renombra(info, 'Redes (switch, router, AP)', 'Redes', false);
  com := privado.cat_raiz('Equipo de comunicación');
  if com is not null then
    update public.categorias set padre_id = info where padre_id = com and nombre in ('Celulares', 'Radios');
    perform privado.cat_fusiona(privado.cat_hijo(com, 'Teléfonos de oficina'), privado.cat_asegura(info, 'Celulares', false));
    perform privado.cat_fusiona(privado.cat_hijo(com, 'Antenas y repetidores'), privado.cat_asegura(info, 'Redes', false));
    perform privado.cat_fusiona(com, info);
  end if;
  perform privado.cat_asegura(info, x, false) from unnest(array['Computadoras (lap top y CPU)', 'Servidores', 'Tablets', 'Celulares', 'Radios',
    'Impresoras', 'CCTV', 'Redes', 'Monitores']) x;

  ------------------------------------------------------------------ Mobiliario
  mob := privado.cat_asegura(null, 'Mobiliario', false);
  perform privado.cat_renombra(mob, 'Archiveros y libreros', 'Archiveros', false);
  perform privado.cat_asegura(mob, x, false) from unnest(array['Escritorios', 'Sillas', 'Archiveros', 'Salas de juntas', 'Aires acondicionados', 'Electrodomésticos']) x;
  perform privado.cat_fusiona(privado.cat_hijo(mob, 'Mesas'), privado.cat_hijo(mob, 'Salas de juntas'));

  ------------------------------------------------------------------ Infraestructura Temporal
  inf := privado.cat_renombra(null, 'Infraestructura temporal', 'Infraestructura Temporal', false);
  perform privado.cat_asegura(inf, x, false) from unnest(array['Oficinas móviles', 'Contenedores', 'Cercados', 'Campamentos temporales', 'Instalaciones provisionales']) x;
  update public.activos set categoria_id = case
           when descripcion ~* 'contenedor' then privado.cat_hijo(inf, 'Contenedores')
           when descripcion ~* 'cerca|malla|cercado' then privado.cat_hijo(inf, 'Cercados')
           when descripcion ~* 'campamento|dormitorio|ba[nñ]o' then privado.cat_hijo(inf, 'Campamentos temporales')
           else privado.cat_hijo(inf, 'Oficinas móviles') end
   where categoria_id = inf;

  ------------------------------------------------------------------ Nuevas raíces
  intang := privado.cat_asegura(null, 'Activos Intangibles', false);
  perform privado.cat_asegura(intang, x, false) from unnest(array['ERP', 'Patentes', 'Marcas', 'Estudios técnicos', 'Activos de la información',
    'Dominios y correos institucionales', 'Imagen corporativa']) x;

  cust := privado.cat_asegura(null, 'Bienes en Custodia', false);
  perform privado.cat_asegura(cust, x, false) from unnest(array['Inmuebles rentados', 'Equipo rentado', 'Equipo cliente', 'Herramienta subcontratada']) x;

  carr := privado.cat_asegura(null, 'Equipo de carreras', false);
  perform privado.cat_asegura(carr, 'Chase', true);
  perform privado.cat_asegura(carr, 'Remolques', true);
  perform privado.cat_asegura(carr, 'Herramientas', false);
  perform privado.cat_asegura(carr, 'RZR', true);
  perform privado.cat_asegura(carr, 'Carros competencia', true);
end $$;

drop function privado.cat_renombra(uuid, text, text, boolean);
drop function privado.cat_fusiona(uuid, uuid);
drop function privado.cat_asegura(uuid, text, boolean);
drop function privado.cat_hijo(uuid, text);
drop function privado.cat_raiz(text);

select 'CHK|48|' || string_agg(r.nombre || ':' || (select count(*) from public.categorias s where s.padre_id = r.id and s.activo), ' ' order by r.nombre)
  from public.categorias r where r.padre_id is null and r.activo;

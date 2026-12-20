-- Carga inicial de conocimiento del asistente (se puede volver a correr: reemplaza las mismas entradas sin autor)
delete from public.asistente_conocimiento where created_by is null and titulo = any(array[$q$Empresas del grupo$q$,$q$Departamento de TICS$q$,$q$Apps internas del grupo$q$,$q$Oficinas generales$q$,$q$Levantar un ticket de soporte TI$q$,$q$Levantar una requisición de compra$q$,$q$Categorías de la requisición$q$,$q$Hacer una orden de compra$q$,$q$Comprobar gastos o pedir recurso$q$,$q$Pedir vacaciones o un permiso$q$,$q$Reportar una falla en un inmueble$q$,$q$Consultar el presupuesto$q$,$q$Qué significa cada folio$q$,$q$Estatus de un activo$q$,$q$Prefijos de número económico$q$,$q$Roles de usuario$q$,$q$Buscar rápido$q$,$q$Cierre de sesión por inactividad$q$,$q$Entrar con la cara o la huella$q$,$q$Instalar el sistema como app$q$,$q$Trabajar sin señal$q$,$q$Mis activos (portal del empleado)$q$,$q$Notificaciones (campana)$q$,$q$Avisos por correo$q$,$q$Kits por puesto$q$,$q$Vales de salida$q$,$q$Traspasos entre empresas$q$,$q$Confirmaciones de equipo$q$,$q$Conteo cíclico$q$,$q$Posiciones de almacén$q$,$q$Mapa de obras$q$,$q$Bitácoras$q$,$q$Reporte mensual$q$,$q$Costo por vehículo$q$,$q$Multas y siniestros$q$,$q$Renovación de equipo$q$,$q$Huella de carbono$q$,$q$Equipos de trabajo y actividades$q$,$q$Reservar equipo compartido$q$,$q$Hospedaje y residencias$q$,$q$Fiscal y no fiscal$q$,$q$Carpetas con contraseña en la Bóveda$q$,$q$Qué hacer si se pierde o roban un equipo$q$,$q$Estación NFC$q$,$q$Importar desde Excel$q$]::text[]);
insert into public.asistente_conocimiento (titulo, frases, respuesta, ruta, boton, sugerencias, created_by) values
($q$Empresas del grupo$q$, array[$q$¿Qué empresas forman el grupo?$q$,$q$empresas de grupo firme$q$,$q$¿cuáles son las empresas?$q$,$q$razones sociales$q$]::text[], $q$Grupo Empresarial Firme es el grupo; las empresas que se eligen en el sistema son **7**:
- Grupo Firme de México
- Control de Ingeniería y Servicios Añadidos (**CISA**)
- Construcciones y Terracerías **Vanguardia**
- Proyectos y Desarrollos **Punta Cortez**
- **Santa Cruz Fid**
- Comercializadora **Mupo**
- Inmobiliaria **Atardecer** de La Paz

"Grupo Empresarial Firme" no se elige como empresa: es el grupo.$q$, $q$/empresas$q$, $q$Ver empresas$q$, array[$q$¿Cuántos activos hay por empresa?$q$,$q$¿Cuántos empleados hay por empresa?$q$]::text[], null),
($q$Departamento de TICS$q$, array[$q$¿Quién hizo el sistema?$q$,$q$¿quién administra el ERP?$q$,$q$departamento de tics$q$,$q$¿a quién le pido ayuda con el sistema?$q$,$q$soporte del sistema$q$,$q$contacto de sistemas$q$]::text[], $q$El ERP y las apps internas los desarrolla y administra el **Departamento de TICS** (Oscar Cota Latorre).
- Para fallas de equipo de cómputo, impresoras, internet o cuentas: levanta un ticket en la **Mesa de ayuda** (mesadeayuda.gfmexico.mx).
- Para permisos o usuarios del ERP: pídelo a un administrador.$q$, $q$/tickets$q$, $q$Ir a Mesa de ayuda$q$, array[$q$¿Cómo levanto un ticket de soporte?$q$,$q$¿Qué apps tiene el grupo?$q$]::text[], null),
($q$Apps internas del grupo$q$, array[$q$¿qué apps tiene el grupo?$q$,$q$ligas de las apps$q$,$q$páginas del grupo$q$,$q$sistemas internos$q$,$q$formularios de grupo firme$q$,$q$links$q$]::text[], $q$Además de este ERP (activos.gfmexico.mx) hay **6 apps** internas, cada una con formulario y panel:
- **Mesa de ayuda TI**: mesadeayuda.gfmexico.mx
- **Requisiciones de compra**: requisiciones.gfmexico.mx
- **Órdenes de compra**: compras.gfmexico.mx
- **Comprobación de gastos y solicitudes de recurso**: comprobaciones.gfmexico.mx
- **Incidencias de RH** (permisos y vacaciones): incidencias.gfmexico.mx
- **Fallas en inmuebles**: inmuebles.gfmexico.mx

Lo que se captura en ellas llega solo al ERP cada 10 a 15 minutos.$q$, null, null, array[$q$¿Cómo levanto una requisición?$q$,$q$¿Cómo pido vacaciones?$q$]::text[], null),
($q$Oficinas generales$q$, array[$q$¿cuáles son las oficinas centrales?$q$,$q$oficinas centrales$q$,$q$¿qué oficinas son generales?$q$,$q$a qué oficina mando un activo$q$]::text[], $q$Las **oficinas generales** son ubicación para activos de **cualquier** empresa, sin importar a quién se asigne:
- Oficina Durango
- Oficina Técnica (Félix)
- Oficina Márquez CISA (A)
- Oficina Márquez Firme (B)
- Oficina Márquez Departamento (C)

Al asignar un activo aparecen primero en la lista de ubicaciones.$q$, $q$/inmuebles?grupo=generales$q$, $q$Ver oficinas generales$q$, array[$q$¿Cuáles son las oficinas generales?$q$]::text[], null),
($q$Levantar un ticket de soporte TI$q$, array[$q$¿cómo levanto un ticket?$q$,$q$no prende mi computadora$q$,$q$falla mi impresora$q$,$q$no tengo internet$q$,$q$necesito soporte$q$,$q$reportar problema de computadora$q$,$q$mesa de ayuda como$q$]::text[], $q$Entra a **mesadeayuda.gfmexico.mx** y llena:
1. Tu nombre, empresa y área.
2. Categoría y **urgencia** (Baja, Media, Alta o Crítica).
3. Describe el problema y agrega hasta 3 fotos.
4. Envía: te da un folio **IT-xxxxx**.

Si la falla es de un equipo con sticker, también puedes escanear su QR y tocar **Reportar falla**: se crea el ticket solo.$q$, $q$/tickets$q$, $q$Ver tickets$q$, array[$q$¿Qué tickets están pendientes?$q$]::text[], null),
($q$Levantar una requisición de compra$q$, array[$q$¿cómo hago una requisición?$q$,$q$requisición de compra$q$,$q$pedir que compren algo$q$,$q$necesito comprar$q$,$q$formato FO-GA-02$q$]::text[], $q$Entra a **requisiciones.gfmexico.mx** (formato FO-GA-02):
1. Quién solicita, quién autoriza, correo o extensión y empresa.
2. Centro de costo, obra (opcional) y **categoría**: Activo fijo, Insumos de oficina o Transportación.
3. Insumo, presupuesto disponible y tipo **Ordinaria** o **Extraordinaria**.
4. Agrega los artículos: cantidad, unidad, descripción y prioridad (Baja/Media/Alta/Urgente).
5. Envía: te da un folio **REQ-xxxxx** y llega a Administración.$q$, $q$/requisiciones$q$, $q$Ver requisiciones$q$, array[$q$¿Qué categoría elijo en la requisición?$q$,$q$¿Qué requisiciones están pendientes?$q$]::text[], null),
($q$Categorías de la requisición$q$, array[$q$¿qué categoría elijo?$q$,$q$activo fijo o insumo$q$,$q$qué es insumos de oficina$q$,$q$categoria transportacion$q$]::text[], $q$- **Activos fijos**: equipo de cómputo, mobiliario de oficina.
- **Insumos de oficina**: papelería, cafetería y limpieza, programas y accesorios, equipos menores, herramientas y útiles.
- **Transportación**: vuelos, autobús, barco.

**Ordinaria** es lo planeado; **Extraordinaria**, lo urgente o fuera de lo normal.$q$, null, null, array[$q$¿Cómo levanto una requisición?$q$]::text[], null),
($q$Hacer una orden de compra$q$, array[$q$¿cómo hago una orden de compra?$q$,$q$orden de compra$q$,$q$oc nueva$q$,$q$pagar a un proveedor$q$]::text[], $q$Entra a **compras.gfmexico.mx**:
1. Elige empresa, centro de costo, frente e insumo (puedes traer los artículos de una requisición con su folio REQ).
2. Elige el proveedor del catálogo o da de alta uno nuevo.
3. Captura las partidas y adjunta la **factura del proveedor** (obligatoria).
4. Envía: la autoriza tu jefe inmediato con una liga. Si la rechaza, te llega un correo para **corregir y reenviar**.$q$, $q$/compras$q$, $q$Ver compras$q$, array[$q$¿Qué órdenes de compra faltan por autorizar?$q$,$q$¿Dónde consulto el presupuesto?$q$]::text[], null),
($q$Comprobar gastos o pedir recurso$q$, array[$q$¿cómo compruebo gastos?$q$,$q$comprobación de gastos$q$,$q$solicitud de recurso$q$,$q$pedir viáticos$q$,$q$reembolso$q$,$q$FO-GF-01$q$]::text[], $q$Entra a **comprobaciones.gfmexico.mx** (formato FO-GF-01):
- **Solicitud de recurso**: pides el dinero antes del gasto.
- **Comprobación**: subes las facturas (PDF/XML) y el sistema lee proveedor y montos solo.

Lo autoriza tu jefe; si lo rechazan te llega una liga para **corregir y reenviar**.$q$, $q$/compras$q$, $q$Ver gastos$q$, array[$q$¿Qué gastos están pendientes?$q$]::text[], null),
($q$Pedir vacaciones o un permiso$q$, array[$q$¿cómo pido vacaciones?$q$,$q$pedir permiso$q$,$q$faltar al trabajo$q$,$q$incidencia de rh$q$,$q$solicitar día$q$,$q$FO-GR-08$q$]::text[], $q$Entra a **incidencias.gfmexico.mx** (formato FO-GR-08):
1. Llena tus datos, el tipo (vacaciones, permiso, falta…) y las fechas; cuentan de lunes a sábado.
2. Firma y adjunta soporte si lo tienes (hasta 5 archivos). Te da un folio **INC-xxxxx**.
3. Tu jefe directo recibe un correo para **autorizar** o regresarla para corrección.
4. Al autorizar te llega tu solicitud firmada en PDF; luego RH la registra.$q$, $q$/incidencias$q$, $q$Ver incidencias$q$, array[$q$¿Qué incidencias están pendientes?$q$]::text[], null),
($q$Reportar una falla en un inmueble$q$, array[$q$¿cómo reporto una gotera?$q$,$q$falla en la oficina$q$,$q$se descompuso el aire$q$,$q$fuga de agua$q$,$q$reportar falla del edificio$q$,$q$falla en campamento$q$]::text[], $q$Entra a **inmuebles.gfmexico.mx**:
1. Elige la empresa, el inmueble y la zona exacta.
2. Tipo de falla y **urgencia**.
3. Describe el problema y agrega al menos 1 foto (máximo 3).
4. Envía: te da un folio **INM-xxxxx** y el equipo de mantenimiento le da seguimiento.$q$, $q$/fallas-inmuebles$q$, $q$Ver fallas en inmuebles$q$, array[$q$¿Hay fallas abiertas en inmuebles?$q$]::text[], null),
($q$Consultar el presupuesto$q$, array[$q$¿dónde veo el presupuesto?$q$,$q$presupuesto disponible$q$,$q$tengo presupuesto$q$,$q$consultar presupuesto$q$]::text[], $q$El presupuesto disponible se consulta en el sistema de presupuestos: **firmemexico.sytes.net:8580** (también está la liga en el formulario de Órdenes de compra, junto a "Insumo").$q$, null, null, '{}'::text[], null),
($q$Qué significa cada folio$q$, array[$q$¿qué significa RES?$q$,$q$folios$q$,$q$qué es RG$q$,$q$qué es FAL$q$,$q$nomenclatura de folios$q$,$q$prefijos de folio$q$,$q$qué es ACT$q$]::text[], $q$Folios del sistema:
- **ACT-000123**: activo
- **RES-000123**: resguardo (asignación, traspaso o devolución)
- **RG-…**: resguardo general de un empleado
- **FAL-00001**: reporte de falla de un equipo
- **IT-00001**: ticket de Mesa de ayuda
- **INM-0001**: inmueble · **INM-00001** en la app de fallas: reporte de falla de inmueble
- **REQ-00001**: requisición · **INC-00001**: incidencia de RH · **COMP-0001**: comprobación$q$, null, null, array[$q$¿Qué significan los estatus de un activo?$q$]::text[], null),
($q$Estatus de un activo$q$, array[$q$¿qué significan los estatus?$q$,$q$qué es disponible$q$,$q$estatus asignado$q$,$q$qué es siniestrado$q$,$q$estados del activo$q$]::text[], $q$- **Disponible**: en almacén u oficina, sin responsable.
- **Asignado**: lo tiene un empleado con resguardo.
- **Mantenimiento**: en taller o servicio.
- **Siniestrado**: chocado, robado o dañado por siniestro.
- **Baja**: ya no forma parte del inventario (se puede reactivar si fue por error).$q$, $q$/activos$q$, $q$Ver activos$q$, array[$q$¿Cuántos activos hay por estatus?$q$]::text[], null),
($q$Prefijos de número económico$q$, array[$q$¿qué prefijo uso?$q$,$q$prefijos económicos$q$,$q$qué significa V-$q$,$q$qué significa EC$q$,$q$MP maquinaria$q$]::text[], $q$Número económico por tipo de bien:
- **V** vehículos · **MP** maquinaria pesada · **ML** maquinaria ligera
- **HE** herramientas · **EC** equipo de cómputo · **ET** topográfico
- **MB** mobiliario · **IT** infraestructura temporal · **RM** remolques

El sistema te sugiere el siguiente libre al editar un activo o en Alta.$q$, $q$/activos$q$, $q$Ver activos$q$, array[$q$¿Qué número económico sigue para vehículos?$q$]::text[], null),
($q$Roles de usuario$q$, array[$q$¿qué roles hay?$q$,$q$qué puede hacer un supervisor$q$,$q$rol consulta$q$,$q$rol captura$q$,$q$diferencia entre roles$q$,$q$qué es administrador$q$]::text[], $q$- **Administrador**: todo, incluidos usuarios y catálogos.
- **Supervisor**: edita y hace resguardos.
- **Captura**: registra km/horas, combustible, checklist, viajes y fallas; no resguarda ni exporta.
- **Consulta**: solo ve.
- **Según su área**: ve los módulos de su área (RH, Finanzas, Flotilla, Dirección, Obra…).

Además cada quien ve solo las empresas que tiene permitidas.$q$, $q$/usuarios$q$, $q$Ir a Usuarios$q$, array[$q$¿Cómo doy acceso a la bóveda?$q$]::text[], null),
($q$Buscar rápido$q$, array[$q$¿cómo busco algo?$q$,$q$buscador$q$,$q$ctrl k$q$,$q$buscar un activo rápido$q$,$q$atajo de teclado$q$]::text[], $q$Usa el buscador de arriba o presiona **Ctrl+K**: encuentra activos, empleados y pantallas.
Para este asistente usa **Ctrl+J**.$q$, null, null, '{}'::text[], null),
($q$Cierre de sesión por inactividad$q$, array[$q$¿por qué se cerró mi sesión?$q$,$q$me sacó del sistema$q$,$q$se cierra solo$q$,$q$sesión expirada$q$]::text[], $q$Por seguridad, si no usas el sistema **30 minutos** se cierra la sesión solo (salvo que tengas un viaje con GPS en curso). Vuelve a entrar con tu usuario y contraseña.$q$, null, null, array[$q$¿Cómo entro con mi huella o cara?$q$]::text[], null),
($q$Entrar con la cara o la huella$q$, array[$q$¿puedo entrar con mi huella?$q$,$q$entrar con la cara$q$,$q$face id$q$,$q$biometría$q$,$q$sin contraseña$q$]::text[], $q$Sí. En el celular, después de entrar con tu contraseña el sistema te ofrece **activar la entrada con la cara o la huella**; la próxima vez solo te reconoce el teléfono.
Ojo: para abrir la **Bóveda** siempre se pide la contraseña.$q$, null, null, '{}'::text[], null),
($q$Instalar el sistema como app$q$, array[$q$¿cómo instalo la app?$q$,$q$poner en el celular$q$,$q$acceso directo$q$,$q$descargar la app$q$,$q$agregar a pantalla de inicio$q$]::text[], $q$En el celular abre **activos.gfmexico.mx**:
- **Android**: toca **Instalar** cuando aparezca el aviso (o menú ⋮ › Instalar app).
- **iPhone**: toca **Compartir** › **Agregar a pantalla de inicio**.

Si lo abriste desde WhatsApp, ábrelo primero en Chrome o Safari.$q$, null, null, '{}'::text[], null),
($q$Trabajar sin señal$q$, array[$q$¿funciona sin internet?$q$,$q$no tengo señal$q$,$q$sin conexión$q$,$q$modo offline$q$]::text[], $q$Algunas capturas **sí funcionan sin señal**: lecturas de inventario, odómetro/horómetro, entregas de almacén y checklists. Se guardan en el equipo y se mandan solas cuando regresa la señal. Lo demás necesita internet.$q$, null, null, '{}'::text[], null),
($q$Mis activos (portal del empleado)$q$, array[$q$¿qué tengo asignado?$q$,$q$mis equipos$q$,$q$mis activos$q$,$q$lo que tengo a mi cargo$q$,$q$mi resguardo$q$]::text[], $q$En **Mis activos** ves el equipo que tienes a tu cargo, tus resguardos por firmar, y desde ahí puedes reportar fallas o pedir equipo. Lo ve cualquier usuario ligado a su ficha de empleado.$q$, $q$/mis-equipos$q$, $q$Ver mis activos$q$, array[$q$¿Cómo firmo un resguardo?$q$]::text[], null),
($q$Notificaciones (campana)$q$, array[$q$¿qué es la campana?$q$,$q$notificaciones$q$,$q$avisos del sistema$q$,$q$número rojo arriba$q$]::text[], $q$La **campana** de arriba te avisa lo pendiente para ti: autorizaciones, resguardos por firmar, vencimientos, etc. Además, a cada encargado le llega un **correo** con lo pendiente de sus temas.$q$, $q$/avisos$q$, $q$Avisos por correo$q$, '{}'::text[], null),
($q$Avisos por correo$q$, array[$q$¿por qué me llegan correos?$q$,$q$configurar avisos$q$,$q$dejar de recibir correos$q$,$q$correo diario$q$]::text[], $q$Cada mañana le llega un correo a cada encargado con lo pendiente de sus temas (vigencias, préstamos, servicios, incidencias, compras…), solo de las empresas que puede ver. Lo configura un administrador en **Usuarios** ("Encargado de") y en **Avisos por correo**.$q$, $q$/avisos$q$, $q$Avisos por correo$q$, '{}'::text[], null),
($q$Kits por puesto$q$, array[$q$¿qué es un kit?$q$,$q$kits$q$,$q$paquete de equipo por puesto$q$,$q$entregar kit$q$]::text[], $q$Un **kit** es un paquete de productos que se entrega junto según el puesto (por ejemplo laptop + mouse + mochila), con **un solo resguardo**.$q$, $q$/kits$q$, $q$Ver kits$q$, '{}'::text[], null),
($q$Vales de salida$q$, array[$q$¿qué es un vale de salida?$q$,$q$sacar equipo de la obra$q$,$q$vale$q$,$q$vigilancia revisa$q$]::text[], $q$Los **vales de salida** registran lo que sale de una obra o almacén hacia otro lugar. Vigilancia los revisa escaneando el **QR del vale**.$q$, $q$/vales$q$, $q$Ver vales$q$, '{}'::text[], null),
($q$Traspasos entre empresas$q$, array[$q$¿cómo paso un activo a otra empresa?$q$,$q$traspaso entre empresas$q$,$q$cambiar de empresa un activo$q$]::text[], $q$Para que un activo pase de una empresa del grupo a otra se hace un **traspaso entre empresas**, que debe aprobar un administrador. (Para cambiarlo solo de persona usa un traspaso normal en Resguardos.)$q$, $q$/traspasos$q$, $q$Ver traspasos$q$, array[$q$¿Cómo transfiero un activo a otra persona?$q$]::text[], null),
($q$Confirmaciones de equipo$q$, array[$q$¿qué son las confirmaciones?$q$,$q$que el empleado confirme su equipo$q$,$q$confirmar activos$q$]::text[], $q$Con **Confirmaciones** generas una liga para que cada empleado confirme desde su celular que sí tiene los activos que el sistema dice.$q$, $q$/confirmaciones$q$, $q$Ver confirmaciones$q$, '{}'::text[], null),
($q$Conteo cíclico$q$, array[$q$¿qué es el conteo cíclico?$q$,$q$contar poco a poco$q$,$q$conteo abc$q$]::text[], $q$En vez de un inventario anual completo, cada día se cuenta un poco: lo valioso (**A**) cada 30 días, **B** cada 90 y **C** cada 180.$q$, $q$/conteo-ciclico$q$, $q$Ir a Conteo cíclico$q$, '{}'::text[], null),
($q$Posiciones de almacén$q$, array[$q$¿qué son las posiciones?$q$,$q$pasillo rack nivel$q$,$q$ubicar en el almacén$q$]::text[], $q$Las **posiciones** (pasillo · rack · nivel) dicen dónde está cada cosa dentro del almacén para encontrarla rápido y contarla.$q$, $q$/posiciones$q$, $q$Ver posiciones$q$, '{}'::text[], null),
($q$Mapa de obras$q$, array[$q$¿dónde veo el mapa?$q$,$q$mapa de obras$q$,$q$dónde están las obras$q$]::text[], $q$El **Mapa de obras** muestra dónde está cada lugar (obras, oficinas, campamentos) y cuánto equipo tiene.$q$, $q$/mapa$q$, $q$Ver mapa$q$, '{}'::text[], null),
($q$Bitácoras$q$, array[$q$¿quién cambió este activo?$q$,$q$bitácora$q$,$q$historial de cambios$q$,$q$auditoría$q$]::text[], $q$En **Bitácoras** queda registrado quién cambió qué y cuándo. En la ficha de cada activo también ves su historial.$q$, $q$/bitacoras$q$, $q$Ver bitácoras$q$, '{}'::text[], null),
($q$Reporte mensual$q$, array[$q$¿qué es el reporte mensual?$q$,$q$reporte para dirección$q$,$q$reporte del mes$q$]::text[], $q$El **Reporte mensual** para Dirección se manda solo por correo el día 1; en la pantalla se puede imprimir o guardar en PDF.$q$, $q$/reporte-mensual$q$, $q$Ver reporte mensual$q$, '{}'::text[], null),
($q$Costo por vehículo$q$, array[$q$¿cuánto cuesta cada vehículo?$q$,$q$costo por kilómetro$q$,$q$costo de la camioneta$q$]::text[], $q$**Costo por vehículo** suma combustible y servicios entre los kilómetros recorridos para saber cuánto cuesta cada unidad.$q$, $q$/costo-vehiculos$q$, $q$Ver costo por vehículo$q$, '{}'::text[], null),
($q$Multas y siniestros$q$, array[$q$¿cómo registro una multa?$q$,$q$infracción$q$,$q$choque$q$,$q$siniestro$q$,$q$accidente de vehículo$q$]::text[], $q$En **Multas y siniestros** registras la infracción o el siniestro del vehículo. El **responsable se toma solo** de los resguardos según la fecha del evento.$q$, $q$/multas$q$, $q$Ir a Multas$q$, '{}'::text[], null),
($q$Renovación de equipo$q$, array[$q$¿cuándo hay que cambiar el equipo?$q$,$q$vida útil$q$,$q$renovación$q$,$q$equipo viejo$q$]::text[], $q$El **plan de renovación** dice cuándo cumple su vida útil cada equipo, según su categoría y fecha de alta.$q$, $q$/renovacion$q$, $q$Ver renovación$q$, '{}'::text[], null),
($q$Huella de carbono$q$, array[$q$¿qué es la huella de carbono?$q$,$q$emisiones$q$,$q$co2$q$]::text[], $q$La **huella de carbono** calcula las emisiones a partir del combustible y los viajes registrados.$q$, $q$/huella-carbono$q$, $q$Ver huella de carbono$q$, '{}'::text[], null),
($q$Equipos de trabajo y actividades$q$, array[$q$¿qué son los equipos de trabajo?$q$,$q$actividades$q$,$q$tareas del equipo$q$]::text[], $q$En **Equipos de trabajo** se organizan grupos de personas y en **Actividades** sus tareas con avances.$q$, $q$/equipos$q$, $q$Ver equipos$q$, '{}'::text[], null),
($q$Reservar equipo compartido$q$, array[$q$¿cómo aparto una camioneta?$q$,$q$apartar proyector$q$,$q$agenda de equipo$q$,$q$reservar camioneta$q$]::text[], $q$En **Reservas de equipo** apartas equipo compartido (camionetas, proyectores, topografía…) por fechas, sin choques de horario.$q$, $q$/reservas$q$, $q$Ir a Reservas$q$, '{}'::text[], null),
($q$Hospedaje y residencias$q$, array[$q$¿qué es hospedaje?$q$,$q$unidades de hospedaje$q$,$q$residencia ejecutiva$q$,$q$departamentos de santa cruz$q$]::text[], $q$En Inmuebles, **Hospedaje y residencias** agrupa las unidades de hospedaje (departamentos Querétaro, Santa Cruz Suites Abasolo y La Ribera) y las residencias ejecutivas.$q$, $q$/inmuebles?grupo=hospedaje$q$, $q$Ver hospedaje$q$, '{}'::text[], null),
($q$Fiscal y no fiscal$q$, array[$q$¿qué es fiscal?$q$,$q$no fiscal$q$,$q$servicio fiscal$q$,$q$lleva factura$q$]::text[], $q$En **Servicios por pagar** cada servicio dice si es **Fiscal** (se paga con factura a nombre de la empresa) o **No fiscal**. Se cambia al editar el servicio.$q$, $q$/servicios$q$, $q$Ir a Servicios$q$, array[$q$¿Qué servicios están vencidos?$q$]::text[], null),
($q$Carpetas con contraseña en la Bóveda$q$, array[$q$¿cómo creo una carpeta con contraseña?$q$,$q$carpeta privada$q$,$q$olvidé la contraseña de la carpeta$q$]::text[], $q$En la **Bóveda** toca **Nueva carpeta**, ponle nombre y contraseña (mínimo 4 caracteres). Para abrirla se pide su contraseña y queda abierta 15 minutos. Después de 5 intentos fallidos se bloquea 15 minutos. Si se olvida, el administrador principal le pone una nueva.$q$, $q$/boveda$q$, $q$Ir a la Bóveda$q$, '{}'::text[], null),
($q$Qué hacer si se pierde o roban un equipo$q$, array[$q$me robaron el equipo$q$,$q$me robaron$q$,$q$robaron la laptop$q$,$q$perdí la laptop$q$,$q$perdí mi celular$q$,$q$se perdió un activo$q$,$q$robo de celular$q$]::text[], $q$1. Repórtalo de inmediato a tu jefe y a TICS (ticket urgente en la Mesa de ayuda).
2. En la ficha del activo toca **Reportar problema** y elige robo o extravío.
3. Si aplica, levanta la denuncia y súbela como documento.
4. Un administrador decide si pasa a **siniestrado** o a **baja**.$q$, $q$/reportes$q$, $q$Ver reportes$q$, '{}'::text[], null),
($q$Estación NFC$q$, array[$q$¿qué es la estación nfc?$q$,$q$lector acr122$q$,$q$app de nfc en la pc$q$,$q$grabar stickers$q$]::text[], $q$La **Estación NFC** es una app de Windows para el lector **ACR122U**. Tiene dos pestañas:
- **Leer**: acercas el sticker y ves el activo.
- **Escribir**: filtras por empresa o empleado, eliges el activo y grabas el sticker.
El lector debe ir conectado directo a la PC.$q$, $q$/etiquetas-nfc$q$, $q$Ir a Etiquetas NFC$q$, array[$q$¿Cómo grabo un sticker NFC?$q$]::text[], null),
($q$Importar desde Excel$q$, array[$q$¿puedo cargar muchos activos?$q$,$q$subir excel$q$,$q$carga masiva de empleados$q$]::text[], $q$Sí: en Activos, Empleados, Inmuebles, Servicios y Almacén está el botón **Importar Excel**. Descarga la plantilla, llénala y súbela; el sistema revisa cada renglón antes de guardar.$q$, $q$/activos$q$, $q$Ir a Activos$q$, '{}'::text[], null);
select 'CHK|ok · ' || count(*) || ' respuestas' from public.asistente_conocimiento;

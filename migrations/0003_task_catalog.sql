-- Catálogo editable de tareas en D1 y datos de apoyo de la nueva interfaz.
-- Seguro de ejecutar una sola vez: usa IF NOT EXISTS e INSERT OR IGNORE.

CREATE TABLE IF NOT EXISTS task_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE,
  title TEXT NOT NULL,
  area TEXT NOT NULL,
  shift TEXT NOT NULL,
  deadline_min INTEGER NOT NULL DEFAULT 60,
  est_min INTEGER NOT NULL DEFAULT 30,
  steps TEXT NOT NULL DEFAULT '[]',
  repeat_mode TEXT NOT NULL DEFAULT 'daily',
  repeat_days TEXT NOT NULL DEFAULT '',
  repeat_hours INTEGER,
  assign_mode TEXT NOT NULL DEFAULT 'area',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS task_assignees (
  catalog_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (catalog_id, user_id)
);

CREATE TABLE IF NOT EXISTS task_reopen_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  reopened_by INTEGER NOT NULL,
  reopened_at INTEGER NOT NULL,
  prev_completed_at INTEGER
);

ALTER TABLE summaries ADD COLUMN pct INTEGER;
ALTER TABLE summaries ADD COLUMN done INTEGER;
ALTER TABLE summaries ADD COLUMN total INTEGER;
ALTER TABLE summaries ADD COLUMN late INTEGER;
ALTER TABLE summaries ADD COLUMN data_json TEXT;

INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-manana-1', 'Revisar y encender la cocina', 'cocina', 'manana', 30, 15, '["Revisa que hornillas, horno y plancha estén limpios y libres.","Enciende cada equipo y confirma que calienta bien.","Si algo falla, apágalo y avisa al jefe."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-manana-2', 'Preparar el mise en place del día', 'cocina', 'manana', 120, 40, '["Lava y corta las verduras del menú de hoy.","Pesa y separa los ingredientes de cada plato en recipientes.","Tapa, etiqueta con la fecha y guarda en la nevera."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-manana-3', 'Cocinar los pedidos del almuerzo', 'cocina', 'manana', 360, 120, '["Lee la comanda completa antes de empezar cada plato.","Cocina en el orden en que llegan los pedidos.","Entrega cada plato caliente y avisa al salón."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-tarde-1', 'Preparar insumos para la cena', 'cocina', 'tarde', 90, 30, '["Revisa qué falta para la cena y sácalo de la nevera.","Lava, corta y porciona los insumos.","Deja cada bandeja tapada y a la mano."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-tarde-2', 'Cocinar los pedidos de la cena', 'cocina', 'tarde', 300, 120, '["Confirma la comanda con el salón antes de cocinar.","Cocina por orden de llegada y cuida el tiempo de cada plato.","Entrega caliente y avisa cuando el plato esté listo."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-tarde-3', 'Limpiar las estaciones de cocina', 'cocina', 'tarde', 440, 30, '["Lava hornillas, plancha y mesones.","Guarda utensilios e ingredientes en su lugar.","Bota los desechos y deja el piso seco."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-noche-1', 'Cerrar y limpiar la cocina', 'cocina', 'noche', 240, 45, '["Apaga y limpia horno, hornillas y freidora.","Lava las ollas y utensilios que quedaron.","Tapa y guarda los alimentos que sobran."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('cocina-noche-2', 'Dejar la cocina lista para mañana', 'cocina', 'noche', 420, 30, '["Revisa que no quede ningún equipo encendido.","Saca la basura y limpia el piso.","Avisa al jefe que la cocina quedó cerrada."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-manana-1', 'Abrir caja y contar el fondo', 'caja', 'manana', 40, 20, '["Cuenta el fondo y compáralo con la hoja de caja.","Anota la diferencia si existe y avisa al jefe.","Deja la caja lista para cobrar."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-manana-2', 'Registrar las ventas del turno', 'caja', 'manana', 300, 60, '["Cobra cada pedido y entrega su recibo o factura.","Registra el pago en el sistema al momento.","Guarda los recibos en orden."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-manana-3', 'Cuadrar la caja del mediodía', 'caja', 'manana', 440, 20, '["Cuenta el efectivo y compáralo con el sistema.","Separa el efectivo de los tickets y pagos digitales.","Anota el cuadre en la hoja de caja."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-tarde-1', 'Revisar el fondo de caja', 'caja', 'tarde', 40, 15, '["Cuenta el fondo al recibir el turno.","Confirma que coincida con la hoja de caja.","Avisa al jefe si falta dinero."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-tarde-2', 'Cobrar y facturar los pedidos', 'caja', 'tarde', 300, 60, '["Cobra cada pedido y pregunta si necesita factura.","Registra el pago al momento.","Entrega el recibo o factura al cliente."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-tarde-3', 'Cuadre y cierre de caja', 'caja', 'tarde', 440, 25, '["Cuenta todo el efectivo del turno.","Compáralo con el reporte del sistema.","Guarda el cuadre firmado y avisa al jefe."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-noche-1', 'Cierre de caja y reporte del día', 'caja', 'noche', 240, 30, '["Cierra el turno en el sistema e imprime el reporte.","Cuenta el efectivo y compáralo con el reporte.","Avisa al jefe si hay diferencia."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('caja-noche-2', 'Guardar el fondo para mañana', 'caja', 'noche', 420, 15, '["Deja el fondo acordado en la caja.","Guarda el resto en la caja fuerte.","Cierra con llave y entrega la llave al jefe."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-manana-1', 'Limpiar y montar las mesas', 'mesas', 'manana', 60, 30, '["Limpia mesas, sillas y menús.","Coloca saleros, servilletas y cubiertos.","Revisa que no falte nada en cada mesa."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-manana-2', 'Atender mesas y tomar pedidos', 'mesas', 'manana', 300, 120, '["Recibe al cliente con un saludo y entrega el menú.","Toma el pedido y repítelo para confirmar.","Lleva el pedido a cocina o caja y sirve a tiempo."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-manana-3', 'Reponer mesas para el almuerzo', 'mesas', 'manana', 420, 20, '["Retira platos y limpia las mesas que se desocupen.","Vuelve a montar cada mesa.","Avisa a caja si falta algún insumo en el salón."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-tarde-1', 'Recibir y ubicar a los clientes', 'mesas', 'tarde', 60, 20, '["Saluda y lleva cada grupo a una mesa libre.","Entrega el menú y ofrece la bebida.","Avisa a cocina cuando llegue un grupo grande."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-tarde-2', 'Atender mesas y tomar pedidos', 'mesas', 'tarde', 300, 120, '["Toma el pedido y repítelo para confirmar.","Lleva la comanda a cocina y caja.","Sirve los platos apenas estén listos."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-tarde-3', 'Preparar las mesas para la noche', 'mesas', 'tarde', 430, 25, '["Limpia y monta cada mesa.","Revisa que las mesas estén completas.","Deja el salón ordenado y listo."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-noche-1', 'Atender las últimas mesas', 'mesas', 'noche', 240, 60, '["Toma los últimos pedidos y llévalos a cocina.","Sirve a tiempo y cobra con caja.","Despide a los clientes con amabilidad."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('mesas-noche-2', 'Recoger y limpiar el salón', 'mesas', 'noche', 420, 40, '["Retira platos, vasos y manteles.","Limpia mesas, sillas y piso.","Deja las sillas en su lugar."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-manana-1', 'Limpiar baños y áreas comunes', 'limpieza', 'manana', 90, 40, '["Limpia inodoros, lavamanos y espejos.","Repón papel, jabón y toallas.","Barre y trapea el piso del baño."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-manana-2', 'Barrer y trapear el salón', 'limpieza', 'manana', 240, 40, '["Barre desde los rincones hacia la puerta.","Trapea con agua y desinfectante.","Coloca el aviso de piso mojado."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-manana-3', 'Sacar la basura', 'limpieza', 'manana', 420, 15, '["Cierra bien las bolsas y llévalas al depósito.","Lava y coloca bolsas nuevas en los envases.","Lávate las manos al terminar."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-tarde-1', 'Repaso de baños y salón', 'limpieza', 'tarde', 90, 30, '["Revisa y limpia los baños.","Repón papel y jabón si falta.","Barre y trapea las zonas de paso."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-tarde-2', 'Lavar platos y utensilios', 'limpieza', 'tarde', 300, 60, '["Retira restos de comida antes de lavar.","Lava con agua caliente y jabón.","Seca y guarda cada pieza en su lugar."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-tarde-3', 'Limpiar cocina y salón al cierre', 'limpieza', 'tarde', 450, 40, '["Limpia mesones y fregadero.","Barre y trapea cocina y salón.","Bota la basura y revisa que no quede nada sucio."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-noche-1', 'Limpieza profunda del salón', 'limpieza', 'noche', 240, 60, '["Mueve sillas y limpia debajo de las mesas.","Lava el piso con desinfectante.","Limpia ventanas y puertas."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('limpieza-noche-2', 'Guardar implementos y cerrar', 'limpieza', 'noche', 420, 30, '["Lava, seca y guarda trapeadores y paños.","Deja los productos en el depósito.","Revisa que no quede agua ni basura."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-manana-1', 'Contar productos de la nevera', 'inventario', 'manana', 90, 30, '["Cuenta cada producto de la nevera y anota la cantidad.","Revisa fechas de vencimiento y separa lo vencido.","Avisa al jefe si algo está por vencerse."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-manana-2', 'Revisar stock de cocina y caja', 'inventario', 'manana', 240, 40, '["Cuenta lo que hay en estantes y depósito.","Compara con la hoja de inventario.","Anota las diferencias."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-manana-3', 'Anotar faltantes en la lista de compras', 'inventario', 'manana', 420, 20, '["Escribe cada producto que esté bajo.","Indica la cantidad que falta.","Entrega la lista al jefe."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-tarde-1', 'Revisar la mercancía que llega', 'inventario', 'tarde', 120, 30, '["Cuenta lo que llega y compáralo con la factura.","Revisa estado y fecha de los productos.","Guarda cada producto en su lugar."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-tarde-2', 'Actualizar el conteo de inventario', 'inventario', 'tarde', 300, 45, '["Cuenta los productos que salieron durante el día.","Actualiza la hoja de inventario.","Marca los productos que están bajos."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-tarde-3', 'Reportar faltantes al jefe', 'inventario', 'tarde', 440, 15, '["Revisa la lista de productos bajos.","Avisa al jefe qué falta y con urgencia.","Entrega la lista actualizada."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-noche-1', 'Conteo final de inventario', 'inventario', 'noche', 240, 45, '["Cuenta nevera, estantes y depósito.","Anota el conteo final del día.","Guarda la hoja en la carpeta de inventario."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('inventario-noche-2', 'Dejar lista la reposición para mañana', 'inventario', 'noche', 420, 20, '["Escribe los productos que faltan para mañana.","Indica las cantidades.","Deja la lista visible para el jefe."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);

-- Tareas reales de ejemplo del negocio (editables desde la pestaña Tareas).
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('negocio-preparar-salsas', 'Preparar salsas', 'cocina', 'manana', 90, 25, '["Lava y pica los ingredientes de cada salsa.","Prepara cada salsa en su recipiente limpio.","Etiqueta con la fecha y guarda en la nevera."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('negocio-mover-mesas', 'Mover mesas', 'mesas', 'manana', 45, 20, '["Retira sillas y deja libre la zona que hay que mover.","Mueve las mesas al lugar indicado por el jefe.","Vuelve a colocar las sillas y revisa que todo quede firme."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('negocio-prefritar-papas', 'Prefritar papas', 'cocina', 'tarde', 60, 30, '["Pela y corta las papas del día.","Prefríe en tandas sin llenar la freidora de más.","Escurre, guarda en bandejas y deja listas para terminar."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('negocio-preasar-carnes', 'Preasar carnes', 'cocina', 'tarde', 45, 30, '["Saca las carnes de la nevera y revisa que estén en buen estado.","Preasa cada pieza en la plancha y marca el punto.","Guarda en bandejas tapadas y deja la plancha limpia."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('negocio-hacer-hieleras', 'Hacer hieleras', 'mesas', 'manana', 75, 15, '["Lava las hieleras y revisa que estén secas.","Llena cada hielera con hielo limpio.","Guarda las hieleras en la nevera o en el puesto de bebidas."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);
INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES ('negocio-meter-refrescos', 'Meter refrescos', 'inventario', 'manana', 60, 20, '["Cuenta los refrescos que llegaron o que están en el depósito.","Lava y seca las latas y botellas que hagan falta.","Colócalos en la nevera por fecha de vencimiento."]', 'daily', '', NULL, 'area', 1, 1767200000000, 1767200000000);

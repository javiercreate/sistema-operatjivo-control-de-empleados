// Datos base: roles (áreas), turnos y catálogo de tareas por rol y turno.

const ROLES = [
  { key: 'cocina', label: 'Cocina' },
  { key: 'caja', label: 'Caja' },
  { key: 'mesas', label: 'Mesas / Salón' },
  { key: 'limpieza', label: 'Limpieza' },
  { key: 'inventario', label: 'Inventario' },
];

const ROLE_BY_KEY = Object.fromEntries(ROLES.map((r) => [r.key, r]));

// Cada turno dura 8 horas.
const SHIFTS = [
  { key: 'manana', label: 'Mañana', start: '06:00', end: '14:00' },
  { key: 'tarde', label: 'Tarde', start: '14:00', end: '22:00' },
  { key: 'noche', label: 'Noche', start: '22:00', end: '06:00' },
];

// deadlineMin = minutos desde el inicio del turno para dar la tarea por atrasada.
const TEMPLATES = [
  // ---------------- COCINA ----------------
  {
    id: 'cocina-manana-1', role: 'cocina', shift: 'manana', order: 1,
    title: 'Revisar y encender la cocina', minutes: 15, deadlineMin: 30,
    steps: [
      'Revisa que hornillas, horno y plancha estén limpios y libres.',
      'Enciende cada equipo y confirma que calienta bien.',
      'Si algo falla, apágalo y avisa al jefe.',
    ],
  },
  {
    id: 'cocina-manana-2', role: 'cocina', shift: 'manana', order: 2,
    title: 'Preparar el mise en place del día', minutes: 40, deadlineMin: 120,
    photo: '/img/cocina.jpg',
    steps: [
      'Lava y corta las verduras del menú de hoy.',
      'Pesa y separa los ingredientes de cada plato en recipientes.',
      'Tapa, etiqueta con la fecha y guarda en la nevera.',
    ],
  },
  {
    id: 'cocina-manana-3', role: 'cocina', shift: 'manana', order: 3,
    title: 'Cocinar los pedidos del almuerzo', minutes: 120, deadlineMin: 360,
    steps: [
      'Lee la comanda completa antes de empezar cada plato.',
      'Cocina en el orden en que llegan los pedidos.',
      'Entrega cada plato caliente y avisa al salón.',
    ],
  },
  {
    id: 'cocina-tarde-1', role: 'cocina', shift: 'tarde', order: 1,
    title: 'Preparar insumos para la cena', minutes: 30, deadlineMin: 90,
    steps: [
      'Revisa qué falta para la cena y sácalo de la nevera.',
      'Lava, corta y porciona los insumos.',
      'Deja cada bandeja tapada y a la mano.',
    ],
  },
  {
    id: 'cocina-tarde-2', role: 'cocina', shift: 'tarde', order: 2,
    title: 'Cocinar los pedidos de la cena', minutes: 120, deadlineMin: 300,
    steps: [
      'Confirma la comanda con el salón antes de cocinar.',
      'Cocina por orden de llegada y cuida el tiempo de cada plato.',
      'Entrega caliente y avisa cuando el plato esté listo.',
    ],
  },
  {
    id: 'cocina-tarde-3', role: 'cocina', shift: 'tarde', order: 3,
    title: 'Limpiar las estaciones de cocina', minutes: 30, deadlineMin: 440,
    photo: '/img/limpieza.jpg',
    steps: [
      'Lava hornillas, plancha y mesones.',
      'Guarda utensilios e ingredientes en su lugar.',
      'Bota los desechos y deja el piso seco.',
    ],
  },
  {
    id: 'cocina-noche-1', role: 'cocina', shift: 'noche', order: 1,
    title: 'Cerrar y limpiar la cocina', minutes: 45, deadlineMin: 240,
    photo: '/img/limpieza.jpg',
    steps: [
      'Apaga y limpia horno, hornillas y freidora.',
      'Lava las ollas y utensilios que quedaron.',
      'Tapa y guarda los alimentos que sobran.',
    ],
  },
  {
    id: 'cocina-noche-2', role: 'cocina', shift: 'noche', order: 2,
    title: 'Dejar la cocina lista para mañana', minutes: 30, deadlineMin: 420,
    steps: [
      'Revisa que no quede ningún equipo encendido.',
      'Saca la basura y limpia el piso.',
      'Avisa al jefe que la cocina quedó cerrada.',
    ],
  },

  // ---------------- CAJA ----------------
  {
    id: 'caja-manana-1', role: 'caja', shift: 'manana', order: 1,
    title: 'Abrir caja y contar el fondo', minutes: 20, deadlineMin: 40,
    steps: [
      'Cuenta el fondo y compáralo con la hoja de caja.',
      'Anota la diferencia si existe y avisa al jefe.',
      'Deja la caja lista para cobrar.',
    ],
  },
  {
    id: 'caja-manana-2', role: 'caja', shift: 'manana', order: 2,
    title: 'Registrar las ventas del turno', minutes: 60, deadlineMin: 300,
    steps: [
      'Cobra cada pedido y entrega su recibo o factura.',
      'Registra el pago en el sistema al momento.',
      'Guarda los recibos en orden.',
    ],
  },
  {
    id: 'caja-manana-3', role: 'caja', shift: 'manana', order: 3,
    title: 'Cuadrar la caja del mediodía', minutes: 20, deadlineMin: 440,
    photo: '/img/caja.jpg',
    steps: [
      'Cuenta el efectivo y compáralo con el sistema.',
      'Separa el efectivo de los tickets y pagos digitales.',
      'Anota el cuadre en la hoja de caja.',
    ],
  },
  {
    id: 'caja-tarde-1', role: 'caja', shift: 'tarde', order: 1,
    title: 'Revisar el fondo de caja', minutes: 15, deadlineMin: 40,
    steps: [
      'Cuenta el fondo al recibir el turno.',
      'Confirma que coincida con la hoja de caja.',
      'Avisa al jefe si falta dinero.',
    ],
  },
  {
    id: 'caja-tarde-2', role: 'caja', shift: 'tarde', order: 2,
    title: 'Cobrar y facturar los pedidos', minutes: 60, deadlineMin: 300,
    steps: [
      'Cobra cada pedido y pregunta si necesita factura.',
      'Registra el pago al momento.',
      'Entrega el recibo o factura al cliente.',
    ],
  },
  {
    id: 'caja-tarde-3', role: 'caja', shift: 'tarde', order: 3,
    title: 'Cuadre y cierre de caja', minutes: 25, deadlineMin: 440,
    photo: '/img/caja.jpg',
    steps: [
      'Cuenta todo el efectivo del turno.',
      'Compáralo con el reporte del sistema.',
      'Guarda el cuadre firmado y avisa al jefe.',
    ],
  },
  {
    id: 'caja-noche-1', role: 'caja', shift: 'noche', order: 1,
    title: 'Cierre de caja y reporte del día', minutes: 30, deadlineMin: 240,
    photo: '/img/caja.jpg',
    steps: [
      'Cierra el turno en el sistema e imprime el reporte.',
      'Cuenta el efectivo y compáralo con el reporte.',
      'Avisa al jefe si hay diferencia.',
    ],
  },
  {
    id: 'caja-noche-2', role: 'caja', shift: 'noche', order: 2,
    title: 'Guardar el fondo para mañana', minutes: 15, deadlineMin: 420,
    steps: [
      'Deja el fondo acordado en la caja.',
      'Guarda el resto en la caja fuerte.',
      'Cierra con llave y entrega la llave al jefe.',
    ],
  },

  // ---------------- MESAS / SALÓN ----------------
  {
    id: 'mesas-manana-1', role: 'mesas', shift: 'manana', order: 1,
    title: 'Limpiar y montar las mesas', minutes: 30, deadlineMin: 60,
    steps: [
      'Limpia mesas, sillas y menús.',
      'Coloca saleros, servilletas y cubiertos.',
      'Revisa que no falte nada en cada mesa.',
    ],
  },
  {
    id: 'mesas-manana-2', role: 'mesas', shift: 'manana', order: 2,
    title: 'Atender mesas y tomar pedidos', minutes: 120, deadlineMin: 300,
    steps: [
      'Recibe al cliente con un saludo y entrega el menú.',
      'Toma el pedido y repítelo para confirmar.',
      'Lleva el pedido a cocina o caja y sirve a tiempo.',
    ],
  },
  {
    id: 'mesas-manana-3', role: 'mesas', shift: 'manana', order: 3,
    title: 'Reponer mesas para el almuerzo', minutes: 20, deadlineMin: 420,
    steps: [
      'Retira platos y limpia las mesas que se desocupen.',
      'Vuelve a montar cada mesa.',
      'Avisa a caja si falta algún insumo en el salón.',
    ],
  },
  {
    id: 'mesas-tarde-1', role: 'mesas', shift: 'tarde', order: 1,
    title: 'Recibir y ubicar a los clientes', minutes: 20, deadlineMin: 60,
    steps: [
      'Saluda y lleva cada grupo a una mesa libre.',
      'Entrega el menú y ofrece la bebida.',
      'Avisa a cocina cuando llegue un grupo grande.',
    ],
  },
  {
    id: 'mesas-tarde-2', role: 'mesas', shift: 'tarde', order: 2,
    title: 'Atender mesas y tomar pedidos', minutes: 120, deadlineMin: 300,
    steps: [
      'Toma el pedido y repítelo para confirmar.',
      'Lleva la comanda a cocina y caja.',
      'Sirve los platos apenas estén listos.',
    ],
  },
  {
    id: 'mesas-tarde-3', role: 'mesas', shift: 'tarde', order: 3,
    title: 'Preparar las mesas para la noche', minutes: 25, deadlineMin: 430,
    steps: [
      'Limpia y monta cada mesa.',
      'Revisa que las mesas estén completas.',
      'Deja el salón ordenado y listo.',
    ],
  },
  {
    id: 'mesas-noche-1', role: 'mesas', shift: 'noche', order: 1,
    title: 'Atender las últimas mesas', minutes: 60, deadlineMin: 240,
    steps: [
      'Toma los últimos pedidos y llévalos a cocina.',
      'Sirve a tiempo y cobra con caja.',
      'Despide a los clientes con amabilidad.',
    ],
  },
  {
    id: 'mesas-noche-2', role: 'mesas', shift: 'noche', order: 2,
    title: 'Recoger y limpiar el salón', minutes: 40, deadlineMin: 420,
    photo: '/img/limpieza.jpg',
    steps: [
      'Retira platos, vasos y manteles.',
      'Limpia mesas, sillas y piso.',
      'Deja las sillas en su lugar.',
    ],
  },

  // ---------------- LIMPIEZA ----------------
  {
    id: 'limpieza-manana-1', role: 'limpieza', shift: 'manana', order: 1,
    title: 'Limpiar baños y áreas comunes', minutes: 40, deadlineMin: 90,
    photo: '/img/limpieza.jpg',
    steps: [
      'Limpia inodoros, lavamanos y espejos.',
      'Repón papel, jabón y toallas.',
      'Barre y trapea el piso del baño.',
    ],
  },
  {
    id: 'limpieza-manana-2', role: 'limpieza', shift: 'manana', order: 2,
    title: 'Barrer y trapear el salón', minutes: 40, deadlineMin: 240,
    steps: [
      'Barre desde los rincones hacia la puerta.',
      'Trapea con agua y desinfectante.',
      'Coloca el aviso de piso mojado.',
    ],
  },
  {
    id: 'limpieza-manana-3', role: 'limpieza', shift: 'manana', order: 3,
    title: 'Sacar la basura', minutes: 15, deadlineMin: 420,
    steps: [
      'Cierra bien las bolsas y llévalas al depósito.',
      'Lava y coloca bolsas nuevas en los envases.',
      'Lávate las manos al terminar.',
    ],
  },
  {
    id: 'limpieza-tarde-1', role: 'limpieza', shift: 'tarde', order: 1,
    title: 'Repaso de baños y salón', minutes: 30, deadlineMin: 90,
    steps: [
      'Revisa y limpia los baños.',
      'Repón papel y jabón si falta.',
      'Barre y trapea las zonas de paso.',
    ],
  },
  {
    id: 'limpieza-tarde-2', role: 'limpieza', shift: 'tarde', order: 2,
    title: 'Lavar platos y utensilios', minutes: 60, deadlineMin: 300,
    steps: [
      'Retira restos de comida antes de lavar.',
      'Lava con agua caliente y jabón.',
      'Seca y guarda cada pieza en su lugar.',
    ],
  },
  {
    id: 'limpieza-tarde-3', role: 'limpieza', shift: 'tarde', order: 3,
    title: 'Limpiar cocina y salón al cierre', minutes: 40, deadlineMin: 450,
    photo: '/img/limpieza.jpg',
    steps: [
      'Limpia mesones y fregadero.',
      'Barre y trapea cocina y salón.',
      'Bota la basura y revisa que no quede nada sucio.',
    ],
  },
  {
    id: 'limpieza-noche-1', role: 'limpieza', shift: 'noche', order: 1,
    title: 'Limpieza profunda del salón', minutes: 60, deadlineMin: 240,
    photo: '/img/limpieza.jpg',
    steps: [
      'Mueve sillas y limpia debajo de las mesas.',
      'Lava el piso con desinfectante.',
      'Limpia ventanas y puertas.',
    ],
  },
  {
    id: 'limpieza-noche-2', role: 'limpieza', shift: 'noche', order: 2,
    title: 'Guardar implementos y cerrar', minutes: 30, deadlineMin: 420,
    steps: [
      'Lava, seca y guarda trapeadores y paños.',
      'Deja los productos en el depósito.',
      'Revisa que no quede agua ni basura.',
    ],
  },

  // ---------------- INVENTARIO ----------------
  {
    id: 'inventario-manana-1', role: 'inventario', shift: 'manana', order: 1,
    title: 'Contar productos de la nevera', minutes: 30, deadlineMin: 90,
    steps: [
      'Cuenta cada producto de la nevera y anota la cantidad.',
      'Revisa fechas de vencimiento y separa lo vencido.',
      'Avisa al jefe si algo está por vencerse.',
    ],
  },
  {
    id: 'inventario-manana-2', role: 'inventario', shift: 'manana', order: 2,
    title: 'Revisar stock de cocina y caja', minutes: 40, deadlineMin: 240,
    steps: [
      'Cuenta lo que hay en estantes y depósito.',
      'Compara con la hoja de inventario.',
      'Anota las diferencias.',
    ],
  },
  {
    id: 'inventario-manana-3', role: 'inventario', shift: 'manana', order: 3,
    title: 'Anotar faltantes en la lista de compras', minutes: 20, deadlineMin: 420,
    steps: [
      'Escribe cada producto que esté bajo.',
      'Indica la cantidad que falta.',
      'Entrega la lista al jefe.',
    ],
  },
  {
    id: 'inventario-tarde-1', role: 'inventario', shift: 'tarde', order: 1,
    title: 'Revisar la mercancía que llega', minutes: 30, deadlineMin: 120,
    steps: [
      'Cuenta lo que llega y compáralo con la factura.',
      'Revisa estado y fecha de los productos.',
      'Guarda cada producto en su lugar.',
    ],
  },
  {
    id: 'inventario-tarde-2', role: 'inventario', shift: 'tarde', order: 2,
    title: 'Actualizar el conteo de inventario', minutes: 45, deadlineMin: 300,
    steps: [
      'Cuenta los productos que salieron durante el día.',
      'Actualiza la hoja de inventario.',
      'Marca los productos que están bajos.',
    ],
  },
  {
    id: 'inventario-tarde-3', role: 'inventario', shift: 'tarde', order: 3,
    title: 'Reportar faltantes al jefe', minutes: 15, deadlineMin: 440,
    steps: [
      'Revisa la lista de productos bajos.',
      'Avisa al jefe qué falta y con urgencia.',
      'Entrega la lista actualizada.',
    ],
  },
  {
    id: 'inventario-noche-1', role: 'inventario', shift: 'noche', order: 1,
    title: 'Conteo final de inventario', minutes: 45, deadlineMin: 240,
    steps: [
      'Cuenta nevera, estantes y depósito.',
      'Anota el conteo final del día.',
      'Guarda la hoja en la carpeta de inventario.',
    ],
  },
  {
    id: 'inventario-noche-2', role: 'inventario', shift: 'noche', order: 2,
    title: 'Dejar lista la reposición para mañana', minutes: 20, deadlineMin: 420,
    steps: [
      'Escribe los productos que faltan para mañana.',
      'Indica las cantidades.',
      'Deja la lista visible para el jefe.',
    ],
  },
];

const TEMPLATE_BY_ID = Object.fromEntries(TEMPLATES.map((t) => [t.id, t]));
const SHIFT_BY_KEY = Object.fromEntries(SHIFTS.map((s) => [s.key, s]));

module.exports = { ROLES, ROLE_BY_KEY, SHIFTS, SHIFT_BY_KEY, TEMPLATES, TEMPLATE_BY_ID };

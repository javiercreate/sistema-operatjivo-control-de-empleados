// Genera migrations/0003_task_catalog.sql a partir del catálogo base (src/data.js)
// más las tareas reales de ejemplo del negocio. Solo escribe el archivo SQL.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATES } from '../src/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(__dirname, '..', 'migrations', '0003_task_catalog.sql');
const q = (s) => `'${String(s == null ? '' : s).replace(/'/g, "''")}'`;

const NEW_TASKS = [
  {
    slug: 'negocio-preparar-salsas', role: 'cocina', shift: 'manana', deadlineMin: 90, minutes: 25,
    title: 'Preparar salsas',
    steps: [
      'Lava y pica los ingredientes de cada salsa.',
      'Prepara cada salsa en su recipiente limpio.',
      'Etiqueta con la fecha y guarda en la nevera.',
    ],
  },
  {
    slug: 'negocio-mover-mesas', role: 'mesas', shift: 'manana', deadlineMin: 45, minutes: 20,
    title: 'Mover mesas',
    steps: [
      'Retira sillas y deja libre la zona que hay que mover.',
      'Mueve las mesas al lugar indicado por el jefe.',
      'Vuelve a colocar las sillas y revisa que todo quede firme.',
    ],
  },
  {
    slug: 'negocio-prefritar-papas', role: 'cocina', shift: 'tarde', deadlineMin: 60, minutes: 30,
    title: 'Prefritar papas',
    steps: [
      'Pela y corta las papas del día.',
      'Prefríe en tandas sin llenar la freidora de más.',
      'Escurre, guarda en bandejas y deja listas para terminar.',
    ],
  },
  {
    slug: 'negocio-preasar-carnes', role: 'cocina', shift: 'tarde', deadlineMin: 45, minutes: 30,
    title: 'Preasar carnes',
    steps: [
      'Saca las carnes de la nevera y revisa que estén en buen estado.',
      'Preasa cada pieza en la plancha y marca el punto.',
      'Guarda en bandejas tapadas y deja la plancha limpia.',
    ],
  },
  {
    slug: 'negocio-hacer-hieleras', role: 'mesas', shift: 'manana', deadlineMin: 75, minutes: 15,
    title: 'Hacer hieleras',
    steps: [
      'Lava las hieleras y revisa que estén secas.',
      'Llena cada hielera con hielo limpio.',
      'Guarda las hieleras en la nevera o en el puesto de bebidas.',
    ],
  },
  {
    slug: 'negocio-meter-refrescos', role: 'inventario', shift: 'manana', deadlineMin: 60, minutes: 20,
    title: 'Meter refrescos',
    steps: [
      'Cuenta los refrescos que llegaron o que están en el depósito.',
      'Lava y seca las latas y botellas que hagan falta.',
      'Colócalos en la nevera por fecha de vencimiento.',
    ],
  },
];

const now = 1767200000000; // valor fijo; no afecta el funcionamiento

const lines = [];
lines.push('-- Catálogo editable de tareas en D1 y datos de apoyo de la nueva interfaz.');
lines.push('-- Seguro de ejecutar una sola vez: usa IF NOT EXISTS e INSERT OR IGNORE.');
lines.push('');
lines.push(`CREATE TABLE IF NOT EXISTS task_catalog (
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
);`);
lines.push('');
lines.push(`CREATE TABLE IF NOT EXISTS task_assignees (
  catalog_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (catalog_id, user_id)
);`);
lines.push('');
lines.push(`CREATE TABLE IF NOT EXISTS task_reopen_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL,
  reopened_by INTEGER NOT NULL,
  reopened_at INTEGER NOT NULL,
  prev_completed_at INTEGER
);`);
lines.push('');
lines.push('ALTER TABLE summaries ADD COLUMN pct INTEGER;');
lines.push('ALTER TABLE summaries ADD COLUMN done INTEGER;');
lines.push('ALTER TABLE summaries ADD COLUMN total INTEGER;');
lines.push('ALTER TABLE summaries ADD COLUMN late INTEGER;');
lines.push('ALTER TABLE summaries ADD COLUMN data_json TEXT;');
lines.push('');

const insertCatalog = (slug, role, shift, title, deadlineMin, minutes, steps) =>
  `INSERT OR IGNORE INTO task_catalog (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
VALUES (${q(slug)}, ${q(title)}, ${q(role)}, ${q(shift)}, ${deadlineMin}, ${minutes}, ${q(JSON.stringify(steps))}, 'daily', '', NULL, 'area', 1, ${now}, ${now});`;

for (const t of TEMPLATES) {
  lines.push(insertCatalog(t.id, t.role, t.shift, t.title, t.deadlineMin, t.minutes, t.steps || []));
}
lines.push('');
lines.push('-- Tareas reales de ejemplo del negocio (editables desde la pestaña Tareas).');
for (const t of NEW_TASKS) {
  lines.push(insertCatalog(t.slug, t.role, t.shift, t.title, t.deadlineMin, t.minutes, t.steps));
}
lines.push('');

fs.writeFileSync(out, lines.join('\n'), 'utf8');
console.log('escrito:', out, '(' + lines.length + ' líneas)');

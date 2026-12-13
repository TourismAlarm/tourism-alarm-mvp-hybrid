#!/usr/bin/env node
// 🗺️ Lleva al mapa las señales aceptadas del buzón.
//
// Junta las señales aceptadas de todas las entregas procesadas que valgan
// para hoy o mañana (hora de Madrid) y las escribe en current.json con la
// misma función que usa publish-snapshot.js. El navegador ya sabe aplicarlas
// (src/lib/signals.js): una ocupación medida corrige la estimación y los
// eventos suman, con tope.
//
// Ojo: sustituye el bloque `signals` entero. Mientras el buzón sea la única
// vía de entrada, es lo correcto; si se vuelve a usar la cola de Supabase,
// habrá que juntar las dos aquí.
//
//   node scripts/inbox/apply-inbox.js
//   node scripts/inbox/apply-inbox.js --dry-run

import { parseArgs } from '../collect/lib.js';
import { mergeIntoSnapshot } from '../publish-snapshot.js';
import { collectAccepted, madridHorizon } from './lib.js';
import { loadResults, readJson, SNAPSHOT_PATH, writeJson } from './io.js';

const args = parseArgs();
const days = madridHorizon(new Date(), Number(args.days) || 2);
const results = await loadResults();
const signals = collectAccepted(results, days);

const snapshot = await readJson(SNAPSHOT_PATH);
const { snapshot: next, published, skipped } = mergeIntoSnapshot(snapshot, signals, { days });

for (const { signal, reason } of skipped) {
  console.warn(`   ⚠️ descartada (${reason}): ${signal.source_id} · ${signal.metric}`);
}

console.log(`\n🗺️ ${published} señal(es) para ${days.join(' y ')}`);
for (const [day, list] of Object.entries(next.signals.days)) {
  const byMetric = {};
  for (const s of list) byMetric[s.metric] = (byMetric[s.metric] || 0) + 1;
  console.log(`   ${day}: ${Object.entries(byMetric).map(([m, n]) => `${n} ${m}`).join(', ')}`);
}

if (args['dry-run']) {
  console.log('\n📋 Ensayo: no se ha escrito nada.\n');
} else {
  // Sin datos nuevos se escribe igual: así caducan las señales de ayer.
  // Compacto, como lo escribe build-map-data.js: es un fichero grande.
  await writeJson(SNAPSHOT_PATH, next, { compact: true });
  console.log(`✅ Escrito ${SNAPSHOT_PATH}\n`);
}

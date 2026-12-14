#!/usr/bin/env node
// 📋 Índice del buzón para la página interna (/buzon.html).
//
// Junta en un solo fichero lo que ha pasado con las últimas entregas de los
// agentes: qué trajeron, qué se aceptó, qué se rechazó y por qué, el estado
// de cada fuente y lo que está publicado ahora en el mapa.
//
// Se genera en cada build (Vercel lo ejecuta con `npm run build`), así que la
// página siempre refleja lo último que haya subido la revisión diaria. No hay
// que tocar la tarea programada.
//
//   node scripts/inbox/build-index.js

import { loadResults, readJson, writeJson, SNAPSHOT_PATH, SOURCES_PATH } from './io.js';

const OUTPUT_PATH = 'public/data/buzon.json';
const MAX_DELIVERIES = 30;

const results = await loadResults();
const snapshot = await readJson(SNAPSHOT_PATH);
const sourcesConfig = await readJson(SOURCES_PATH);

const names = new Map(snapshot.municipalities.map(m => [String(m.id).replace(/^0+/, ''), m.name]));
const nameOf = id => names.get(String(id ?? '').replace(/^0+/, '')) || `Municipio ${id}`;

function slimSignal(signal) {
  return {
    municipio: nameOf(signal.municipality_id),
    metrica: signal.metric,
    dia: signal.valid_for,
    valor: signal.value,
    nombre: signal.payload?.name || signal.payload?.description || null,
    impacto: signal.payload?.impact || null,
    impacto_recortado_de: signal.payload?.impact_capped_from || null,
    valor_original: signal.payload?.raw_value ?? null,
    lugar: signal.payload?.place || null,
    evidencia: signal.payload?.evidence || null,
    fuente: signal.source_id,
    metodo: signal.method,
    url: signal.source_url,
    observado: signal.observed_at
  };
}

function slimRejected(entry) {
  if (entry.signal) return { ...slimSignal(entry.signal), motivos: entry.reasons };
  const item = entry.item || {};
  return {
    municipio: item.municipio ?? null,
    metrica: item.metrica ?? null,
    dia: item.dia ?? null,
    nombre: item.nombre ?? null,
    valor_original: item.valor_original ?? null,
    fuente: item.fuente ?? null,
    url: item.url ?? null,
    motivos: entry.reasons
  };
}

const deliveries = results
  .slice()
  .sort((a, b) => String(b.delivery).localeCompare(String(a.delivery)))
  .slice(0, MAX_DELIVERIES)
  .map(result => ({
    nombre: result.delivery,
    ejecucion: result.run_at ?? null,
    procesada: result.processed_at ?? null,
    valida: result.valid,
    problemas: result.problems ?? [],
    descartada: result.discarded ?? null,
    stats: result.stats,
    fuentes: (result.sources_checked ?? []).map(s => ({ fuente: s.fuente, estado: s.estado, nota: s.nota ?? null })),
    aceptadas: (result.accepted ?? []).map(slimSignal),
    rechazadas: (result.rejected ?? []).map(slimRejected),
    propuestas: result.proposed_sources ?? [],
    notas: result.notes ?? null
  }));

const published = Object.entries(snapshot.signals?.days ?? {}).map(([day, list]) => ({
  dia: day,
  senales: list.map(slimSignal)
}));

await writeJson(OUTPUT_PATH, {
  generado: new Date().toISOString(),
  publicado: { as_of: snapshot.signals?.as_of ?? null, dias: published },
  fuentes: sourcesConfig.fuentes.map(f => ({ id: f.id, nombre: f.nombre, estado: f.estado ?? 'activa', temporada: f.temporada })),
  entregas: deliveries
}, { compact: true });

console.log(`📋 ${OUTPUT_PATH}: ${deliveries.length} entrega(s), ${published.reduce((n, d) => n + d.senales.length, 0)} señal(es) publicadas`);

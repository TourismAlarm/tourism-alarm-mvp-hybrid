#!/usr/bin/env node
// 🧪 Pruebas del buzón de Grok Bot.
//
// Lo que tiene que garantizar: que un dato bien traído entra con la cifra que
// pone la fuente, y que todo lo demás —fuente inventada, enlace de otro
// dominio, valor que no sale del texto copiado, X dando porcentajes— se queda
// fuera con un motivo legible.

import { readFileSync } from 'node:fs';
import {
  parseRawValue, buildMunicipalityIndex, ingestDelivery, madridHorizon, madridDay,
  rejectAccepted, collectAccepted, normalizeName
} from './inbox/lib.js';
import { mergeIntoSnapshot } from './publish-snapshot.js';
import { applySignals } from '../src/lib/signals.js';

let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  if (condition) {
    console.log(`  ✅ ${name}`);
    passed++;
  } else {
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

const sourcesConfig = JSON.parse(readFileSync('agents/grok-bot/fuentes.json', 'utf-8'));
const municipalitiesList = [
  { id: '439057', name: 'Salou' },
  { id: '171576', name: 'Sant Andreu Salou' },
  { id: '80193', name: 'Barcelona' },
  { id: '170950', name: 'Lloret de Mar' },
  { id: '430136', name: "l'Ametlla de Mar" },
  { id: '80060', name: 'Arenys de Mar' }
];
const municipalities = buildMunicipalityIndex(municipalitiesList);

// Domingo 16 de agosto de 2026, 12:30 en Madrid (10:30 UTC).
const RUN = '2026-08-16T12:30:00+02:00';
const NOW = new Date('2026-08-16T10:35:00Z');
const HOY = '2026-08-16';
const MANANA = '2026-08-17';

const salouBeach = (overrides = {}) => ({
  fuente: 'platges-salou',
  municipio: 'Salou',
  metrica: 'beach_occupancy',
  dia: HOY,
  valor_original: '82 %',
  evidencia: 'Platja de Llevant · Ocupació 82 % · actualitzat 12:20',
  url: 'https://platges.salou.cat/ca/platja-de-llevant',
  observado: '2026-08-16T12:20:00+02:00',
  lugar: 'Platja de Llevant',
  ...overrides
});

const delivery = (datos, extra = {}) => ({
  formato: 1,
  agente: 'grok-bot',
  ejecucion: RUN,
  fuentes_revisadas: [{ fuente: 'platges-salou', estado: 'ok' }],
  datos,
  ...extra
});

const ingest = (d) => ingestDelivery(d, { sourcesConfig, municipalities, deliveryName: 'prueba', now: NOW });
const reasonsOf = (result) => result.rejected.flatMap(r => r.reasons).join(' | ');

console.log('\n🔢 Conversión de valores (la hace el código, no el agente)');
check('"82 %" → 0.82', parseRawValue('82 %') === 0.82);
check('"64,5%" → 0.645', parseRawValue('64,5%') === 0.645);
check('"Ocupació alta" → 0.75', parseRawValue('Ocupació alta') === 0.75);
check('"Molt alta" → 0.95', parseRawValue('Molt alta') === 0.95);
check('"Nivell d\'ocupació: baixa" → 0.25', parseRawValue("Nivell d'ocupació: baixa") === 0.25);
check('"Normal" → 0.5', parseRawValue('Normal') === 0.5);
check('"Sense informació" → null', parseRawValue('Sense informació') === null);
check('"bastante gente" → null', parseRawValue('bastante gente') === null);
check('"140 %" → null', parseRawValue('140 %') === null);

console.log('\n🏘️ Municipios');
check('sin acentos ni mayúsculas', municipalities.resolve('lloret de mar')?.id === '170950');
check('con artículo y apóstrofo', municipalities.resolve("L'Ametlla de Mar")?.id === '430136');
check('sin artículo', municipalities.resolve('Ametlla de Mar')?.id === '430136');
check('por código con cero inicial', municipalities.resolve('080193')?.name === 'Barcelona');
check('"Salou" no se confunde con Sant Andreu Salou', municipalities.resolve('Salou')?.id === '439057');
check('desconocido → null', municipalities.resolve('Springfield') === null);
check('normalizeName quita artículos', normalizeName("l'Ametlla de Mar") === 'ametlla de mar');

console.log('\n🕐 Horizonte en hora de Madrid');
check('23:30 UTC del 15 ya es día 16 en Madrid', madridDay('2026-08-15T23:30:00Z') === '2026-08-16');
check('horizonte = hoy y mañana', madridHorizon(new Date(RUN)).join() === `${HOY},${MANANA}`);

console.log('\n✅ Lo que tiene que entrar');
{
  const result = ingest(delivery([salouBeach()]));
  const [signal] = result.accepted;
  check('playa de Salou aceptada', result.stats.accepted === 1, reasonsOf(result));
  check('valor 0.82 calculado del texto', signal?.value === 0.82);
  check('método measured (de fuentes.json)', signal?.method === 'measured');
  check('source_id con prefijo grok:', signal?.source_id === 'grok:platges-salou');
  check('municipio normalizado', signal?.municipality_id === '439057');
  check('guarda evidencia y valor original', signal?.payload?.evidence?.includes('82 %') && signal?.payload?.raw_value === '82 %');
  check('tiene dedup_key', typeof signal?.dedup_key === 'string' && signal.dedup_key.length === 24);
}
{
  const result = ingest(delivery([{
    fuente: 'platges-barcelona', municipio: 'Barcelona', metrica: 'beach_occupancy', dia: HOY,
    valor_original: 'Ocupació alta', evidencia: 'Bogatell — Ocupació alta',
    url: 'https://www.barcelona.cat/ca/que-pots-fer-a-bcn/banys-i-platges', observado: '2026-08-16T12:10:00+02:00'
  }]));
  check('semáforo de Barcelona aceptado y → 0.75', result.accepted[0]?.value === 0.75, reasonsOf(result));
}
{
  const result = ingest(delivery([{
    fuente: 'agendas-oficiales', municipio: 'Arenys de Mar', metrica: 'event', dia: MANANA,
    nombre: 'Festa Major de Sant Zenon', impacto: 'alto', evidencia: 'Festa Major de Sant Zenon, 17 d\'agost',
    url: 'https://www.arenysdemar.cat/agenda/festa-major', observado: '2026-08-16T08:00:00+02:00'
  }]));
  const signal = result.accepted[0];
  check('evento oficial de mañana aceptado', !!signal, reasonsOf(result));
  check('evento conserva impacto alto', signal?.payload?.impact === 'alto');
  check('evento sin valor numérico', signal?.value === null);
}
{
  const result = ingest(delivery([{
    fuente: 'x-afluencia', municipio: 'Lloret de Mar', metrica: 'event', dia: HOY,
    nombre: 'Playa de Lloret a reventar', impacto: 'alto', evidencia: 'Lloret está a reventar hoy',
    url: 'https://x.com/alguien/status/123', observado: '2026-08-16T11:00:00+02:00'
  }]));
  const signal = result.accepted[0];
  check('post de X aceptado como evento', !!signal, reasonsOf(result));
  check('impacto de X limitado a bajo', signal?.payload?.impact === 'bajo' && signal?.payload?.impact_capped_from === 'alto');
  check('X entra como estimated', signal?.method === 'estimated');
}

console.log('\n❌ Lo que se tiene que quedar fuera');
const rejects = (name, items, expected) => {
  const result = ingest(delivery(items));
  check(name, result.stats.accepted === 0 && reasonsOf(result).includes(expected), reasonsOf(result) || 'aceptado');
};
rejects('fuente que no está en fuentes.json', [salouBeach({ fuente: 'blog-de-playas' })], 'fuente desconocida');
rejects('enlace de otro dominio', [salouBeach({ url: 'https://theobjective.com/playas-cataluna' })], 'url fuera de los dominios');
rejects('dominio parecido pero falso', [salouBeach({ url: 'https://platges.salou.cat.evil.com/x' })], 'url fuera de los dominios');
rejects('valor que no sale de la evidencia', [salouBeach({ valor_original: '45 %' })], 'la evidencia no contiene');
rejects('valor que no se entiende', [salouBeach({ valor_original: 'bastante', evidencia: 'hay bastante gente' })], 'valor_original no reconocido');
rejects('sin evidencia', [salouBeach({ evidencia: '' })], 'falta evidencia');
rejects('X dando ocupación de playa', [salouBeach({ fuente: 'x-afluencia', url: 'https://x.com/a/status/1' })], 'no puede dar beach_occupancy');
rejects('fuente de Salou usada para otro municipio', [salouBeach({ municipio: 'Cambrils' })], 'municipio no reconocido');
rejects('fuente de Salou para Barcelona', [salouBeach({ municipio: 'Barcelona' })], 'solo cubre Salou');
rejects('ocupación medida hoy usada para mañana', [salouBeach({ dia: MANANA })], 'solo vale para el día');
rejects('día fuera del horizonte', [salouBeach({ dia: '2026-08-20' })], 'fuera del horizonte');
rejects('observación de hace dos días', [salouBeach({ observado: '2026-08-14T12:00:00+02:00', dia: HOY })], 'más de 36 h');
rejects('observación en el futuro', [salouBeach({ observado: '2026-08-16T18:00:00+02:00' })], 'en el futuro');
rejects('fuente por confirmar', [salouBeach({
  fuente: 'platges-lloret', municipio: 'Lloret de Mar', url: 'https://www.lloret.cat/platges'
})], 'por confirmar');
rejects('evento sin nombre', [{
  fuente: 'agendas-oficiales', municipio: 'Salou', metrica: 'event', dia: HOY, impacto: 'medio',
  evidencia: 'algo', url: 'https://www.salou.cat/agenda', observado: '2026-08-16T08:00:00+02:00'
}], 'necesita nombre');
rejects('impacto inventado', [{
  fuente: 'agendas-oficiales', municipio: 'Salou', metrica: 'event', dia: HOY, impacto: 'brutal', nombre: 'X',
  evidencia: 'X', url: 'https://www.salou.cat/agenda', observado: '2026-08-16T08:00:00+02:00'
}], 'impacto inválido');
{
  const result = ingest(delivery([salouBeach(), salouBeach()]));
  check('duplicado dentro de la entrega', result.stats.accepted === 1 && reasonsOf(result).includes('duplicado'));
}

console.log('\n📦 Entrega mal formada');
{
  const result = ingest({ formato: 1, ejecucion: RUN, datos: [salouBeach()] });
  check('sin fuentes_revisadas se rechaza entera', !result.valid && result.problems.some(p => p.includes('fuentes_revisadas')));
  check('y no acepta nada', result.accepted.length === 0);
}
check('null no revienta', !ingest(null).valid);
check('formato equivocado', !ingest(delivery([], { formato: 2 })).valid);

console.log('\n🧹 Revisión y publicación');
{
  const result = ingest(delivery([salouBeach(), salouBeach({ lugar: 'Platja dels Capellans', url: 'https://platges.salou.cat/ca/capellans' })]));
  const key = result.accepted[0].dedup_key;
  check('rejectAccepted mueve a rechazadas', rejectAccepted(result, key, 'la web no lo muestra') && result.stats.accepted === 1);
  check('con el motivo de la revisión', result.rejected.at(-1).reasons[0].startsWith('revisión:'));
  check('clave inexistente → false', rejectAccepted(result, 'no-existe', 'x') === false);

  const other = ingest(delivery([salouBeach({ observado: '2026-08-16T12:25:00+02:00' })]));
  const merged = collectAccepted([result, other], [HOY, MANANA]);
  check('collectAccepted junta entregas', merged.length === 2);
  check('una entrega descartada entera no cuenta', collectAccepted([{ ...other, discarded: { reason: 'x' } }], [HOY]).length === 0);

  const snapshot = { municipalities: [{ id: '439057' }, { id: '80193' }], signals: { as_of: null, days: {} } };
  const { snapshot: next, published } = mergeIntoSnapshot(snapshot, merged, { days: [HOY, MANANA], now: NOW });
  check('llega al snapshot', published === 2 && next.signals.days[HOY]?.length === 2);

  const salou = { id: '439057', total_places: 37027, places_per_km2: 2452.12 };
  const applied = applySignals(salou, 0.5, next.signals.days[HOY], NOW.getTime());
  check('y el mapa la usa: corrige la estimación hacia lo medido', applied.occupancy > 0.75 && applied.confidence === 'measured',
    JSON.stringify({ occupancy: applied.occupancy, confidence: applied.confidence }));
}

console.log(`\n${failed ? '❌' : '✅'} ${passed} correctas, ${failed} fallidas\n`);
if (failed) process.exit(1);

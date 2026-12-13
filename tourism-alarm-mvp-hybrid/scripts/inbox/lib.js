// 📥 Buzón de entregas de agentes externos (Grok Bot).
//
// Grok Bot recorre webs sin API y X, y deja cada día un fichero de entrega.
// Este módulo lo convierte en señales con el mismo formato que usa el resto
// del sistema (src/lib/signals.js), o lo rechaza con un motivo legible.
//
// La regla es la misma de siempre: ninguna cifra llega al mapa sin saber de
// dónde salió. Aquí se impone sin depender de que el agente se porte bien:
//
//   · Solo fuentes declaradas en agents/grok-bot/fuentes.json, y el enlace
//     tiene que estar en uno de sus dominios.
//   · El agente NO calcula el valor. Copia lo que pone la web ("Ocupació
//     alta", "64 %") y la conversión la hace este código, siempre igual.
//   · La evidencia (texto copiado de la fuente) tiene que contener ese valor.
//   · X nunca da ocupaciones: solo eventos o tráfico, con impacto limitado.
//
// Funciones puras: sin red ni disco, para poder probarlas.

import { createHash } from 'node:crypto';
import { validateSignal } from '../../src/lib/signals.js';

export const DELIVERY_FORMAT = 1;
export const TIME_ZONE = 'Europe/Madrid';

// Antigüedad máxima de una observación respecto a la hora de la entrega.
const MAX_AGE_HOURS = 36;
// Margen para relojes desajustados: una observación "del futuro" se rechaza.
const FUTURE_TOLERANCE_MIN = 15;
const MAX_EVIDENCE_CHARS = 600;

const IMPACT_ORDER = ['bajo', 'medio', 'alto'];
const OCCUPANCY_METRICS = new Set(['occupancy', 'beach_occupancy']);
const ALLOWED_METRICS = new Set(['occupancy', 'beach_occupancy', 'event', 'traffic']);

// Niveles cualitativos que publican las webs, en catalán, castellano e
// inglés. El valor es el punto medio del tramo, documentado y fijo: así el
// mismo texto da siempre la misma cifra, la ponga quien la ponga.
const LEVELS = [
  [/^(molt alta|muy alta|very high|plena|ple|lleno|llena|completa|complet|full)$/, 0.95],
  [/^(alta|alt|high|elevada)$/, 0.75],
  [/^(normal|media|mitjana|moderada|medium|moderate)$/, 0.5],
  [/^(baixa|baja|low|poca|escasa)$/, 0.25],
  [/^(molt baixa|muy baja|very low|buida|vacia|empty)$/, 0.08]
];

// Palabras que acompañan al nivel y no lo cambian: "Ocupació alta" = "alta".
const LEVEL_NOISE = /\b(ocupacio|ocupacion|occupancy|nivell|nivel|level|grau|grado|d'|de)\b/g;

/** Minúsculas, sin acentos ni puntuación sobrante. */
export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[·.,;:!?"«»()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Texto normalizado y sin espacios: "64 %" y "64%" son lo mismo. */
function compact(text) {
  return normalizeText(text).replace(/\s+/g, '');
}

/** Nombre de municipio comparable: sin acentos, artículos ni guiones. */
export function normalizeName(name) {
  return normalizeText(name)
    .replace(/['’`-]/g, ' ')
    .replace(/\b(l|el|la|els|les|los|las)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Índice nombre → id a partir de los municipios del snapshot. */
export function buildMunicipalityIndex(municipalities) {
  const byName = new Map();
  const byId = new Map();
  for (const m of municipalities) {
    const id = String(m.id).replace(/^0+/, '');
    byId.set(id, m);
    byName.set(normalizeName(m.name), m);
  }
  return {
    resolve(value) {
      if (value === null || value === undefined || value === '') return null;
      const asId = String(value).trim().replace(/^0+/, '');
      if (/^\d{4,6}$/.test(asId) && byId.has(asId)) return byId.get(asId);
      return byName.get(normalizeName(value)) || null;
    }
  };
}

/**
 * Convierte el valor tal como lo publica la fuente en 0..1.
 * Devuelve null si no lo entiende: mejor sin dato que con uno adivinado.
 */
export function parseRawValue(raw) {
  if (raw === null || raw === undefined) return null;
  const text = normalizeText(raw);
  if (!text) return null;

  // Los decimales se buscan en el texto original: normalizeText quita comas.
  const percent = String(raw).match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
  if (percent) {
    const value = Number(percent[1].replace(',', '.')) / 100;
    return value >= 0 && value <= 1 ? Math.round(value * 1000) / 1000 : null;
  }

  const level = text.replace(LEVEL_NOISE, ' ').replace(/\s+/g, ' ').trim();
  for (const [pattern, value] of LEVELS) {
    if (pattern.test(level)) return value;
  }
  return null;
}

/** Fecha YYYY-MM-DD de un instante, en hora de Madrid. */
export function madridDay(instant) {
  const date = instant instanceof Date ? instant : new Date(instant);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const get = type => parts.find(p => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Hoy y mañana (o más días) en hora de Madrid. */
export function madridHorizon(from = new Date(), count = 2) {
  const days = [];
  const base = new Date(`${madridDay(from)}T12:00:00Z`);
  for (let i = 0; i < count; i++) {
    const day = new Date(base);
    day.setUTCDate(base.getUTCDate() + i);
    days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

function hostMatches(url, domains) {
  let host;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    host = parsed.hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some(domain => host === domain || host.endsWith(`.${domain}`));
}

function capImpact(impact, max) {
  const wanted = IMPACT_ORDER.indexOf(impact);
  const cap = IMPACT_ORDER.indexOf(max || 'alto');
  if (wanted < 0) return null;
  return IMPACT_ORDER[Math.min(wanted, cap < 0 ? 2 : cap)];
}

function dedupKey(parts) {
  return createHash('sha256').update(parts.map(p => String(p ?? '')).join('|')).digest('hex').slice(0, 24);
}

/**
 * Valida la estructura general de la entrega. Si falla, no se mira nada más:
 * un fichero mal formado se rechaza entero.
 */
export function checkDelivery(delivery) {
  const problems = [];
  if (!delivery || typeof delivery !== 'object') return ['la entrega no es un objeto JSON'];
  if (delivery.formato !== DELIVERY_FORMAT) problems.push(`formato debe ser ${DELIVERY_FORMAT}`);
  if (!delivery.ejecucion || Number.isNaN(new Date(delivery.ejecucion).getTime())) {
    problems.push('falta ejecucion o no es una fecha ISO');
  }
  if (!Array.isArray(delivery.datos)) problems.push('datos tiene que ser una lista (vacía si no hay nada)');
  if (!Array.isArray(delivery.fuentes_revisadas)) {
    problems.push('fuentes_revisadas tiene que ser una lista: sin ella no se distingue "no había nada" de "no lo miré"');
  }
  return problems;
}

/**
 * Convierte un dato de la entrega en señal, o explica por qué no.
 *
 * @returns {{ signal: object } | { reasons: string[] }}
 */
export function itemToSignal(item, { sources, municipalities, runAt, now = new Date() }) {
  const reasons = [];
  const source = sources.get(item?.fuente);

  if (!source) {
    return { reasons: [`fuente desconocida: ${item?.fuente ?? '(vacía)'} — no está en fuentes.json`] };
  }
  if (source.estado === 'por_confirmar') {
    reasons.push(`la fuente ${source.id} está por confirmar: primero hay que validar su url`);
  }

  const metric = item.metrica;
  if (!ALLOWED_METRICS.has(metric)) reasons.push(`métrica inválida: ${metric}`);
  else if (!source.metricas.includes(metric)) {
    reasons.push(`la fuente ${source.id} no puede dar ${metric} (solo ${source.metricas.join(', ')})`);
  }

  const municipality = municipalities.resolve(item.municipio ?? source.municipio);
  if (!municipality) reasons.push(`municipio no reconocido: ${item.municipio ?? '(vacío)'}`);
  if (source.municipio && municipality && normalizeName(municipality.name) !== normalizeName(source.municipio)) {
    reasons.push(`la fuente ${source.id} solo cubre ${source.municipio}, no ${municipality.name}`);
  }

  if (!item.url || !hostMatches(item.url, source.dominios)) {
    reasons.push(`url fuera de los dominios de ${source.id}: ${item.url ?? '(vacía)'}`);
  }

  const evidence = typeof item.evidencia === 'string' ? item.evidencia.trim() : '';
  if (!evidence) reasons.push('falta evidencia: el texto copiado de la fuente');
  else if (evidence.length > MAX_EVIDENCE_CHARS) reasons.push(`evidencia demasiado larga (>${MAX_EVIDENCE_CHARS})`);

  const observed = new Date(item.observado);
  if (!item.observado || Number.isNaN(observed.getTime())) {
    reasons.push('falta observado o no es una fecha ISO');
  } else {
    if (observed.getTime() > now.getTime() + FUTURE_TOLERANCE_MIN * 60000) {
      reasons.push('observado está en el futuro');
    }
    if (runAt.getTime() - observed.getTime() > MAX_AGE_HOURS * 3600000) {
      reasons.push(`observación de hace más de ${MAX_AGE_HOURS} h`);
    }
  }

  const horizon = madridHorizon(runAt);
  if (!horizon.includes(item.dia)) {
    reasons.push(`dia ${item.dia ?? '(vacío)'} fuera del horizonte ${horizon.join('/')}`);
  }

  let value = null;
  const payload = {
    agent: 'grok-bot',
    raw_value: item.valor_original ?? null,
    evidence
  };
  if (item.lugar) payload.place = String(item.lugar).slice(0, 120);

  if (OCCUPANCY_METRICS.has(metric)) {
    value = parseRawValue(item.valor_original);
    if (value === null) reasons.push(`valor_original no reconocido: ${item.valor_original ?? '(vacío)'}`);
    else if (evidence && !compact(evidence).includes(compact(item.valor_original))) {
      reasons.push('la evidencia no contiene el valor_original: el valor tiene que salir del texto copiado');
    }
    // Una ocupación medida es de un momento: vale para el día en que se midió.
    if (!Number.isNaN(observed.getTime()) && item.dia !== madridDay(observed)) {
      reasons.push('una ocupación medida solo vale para el día en que se observó');
    }
  }

  if (metric === 'event') {
    if (!item.nombre) reasons.push('un evento necesita nombre');
    const impact = capImpact(item.impacto, source.impacto_max);
    if (!impact) reasons.push(`impacto inválido: ${item.impacto ?? '(vacío)'} (bajo, medio o alto)`);
    payload.name = String(item.nombre ?? '').slice(0, 140);
    payload.impact = impact;
    if (impact && impact !== item.impacto) payload.impact_capped_from = item.impacto;
  }

  if (metric === 'traffic') {
    payload.description = String(item.nombre ?? item.valor_original ?? '').slice(0, 200);
    if (!payload.description) reasons.push('un aviso de tráfico necesita nombre o valor_original');
  }

  if (reasons.length) return { reasons };

  const signal = {
    source_id: `grok:${source.id}`,
    scope: 'municipality',
    municipality_id: String(municipality.id).replace(/^0+/, ''),
    metric,
    valid_for: item.dia,
    value,
    payload,
    method: source.metodo,
    source_url: item.url,
    observed_at: observed.toISOString(),
    dedup_key: dedupKey([source.id, municipality.id, metric, item.dia, item.url, item.valor_original, item.nombre, item.lugar])
  };

  try {
    validateSignal(signal);
  } catch (error) {
    return { reasons: [`no supera validateSignal: ${error.message}`] };
  }
  return { signal };
}

/**
 * Procesa una entrega completa.
 *
 * @returns resultado listo para guardar en data/signals/inbox/
 */
export function ingestDelivery(delivery, { sourcesConfig, municipalities, deliveryName, now = new Date() }) {
  const structural = checkDelivery(delivery);
  if (structural.length) {
    return {
      delivery: deliveryName,
      processed_at: now.toISOString(),
      valid: false,
      problems: structural,
      accepted: [],
      rejected: [],
      sources_checked: [],
      proposed_sources: [],
      stats: { received: Array.isArray(delivery?.datos) ? delivery.datos.length : 0, accepted: 0, rejected: 0 }
    };
  }

  const sources = new Map(sourcesConfig.fuentes.map(s => [s.id, s]));
  const runAt = new Date(delivery.ejecucion);
  const accepted = [];
  const rejected = [];
  const seen = new Set();

  for (const item of delivery.datos) {
    const result = itemToSignal(item, { sources, municipalities, runAt, now });
    if (result.signal) {
      if (seen.has(result.signal.dedup_key)) {
        rejected.push({ item, reasons: ['duplicado dentro de la misma entrega'] });
        continue;
      }
      seen.add(result.signal.dedup_key);
      accepted.push(result.signal);
    } else {
      rejected.push({ item, reasons: result.reasons });
    }
  }

  const bySource = {};
  for (const s of accepted) bySource[s.source_id] = (bySource[s.source_id] || 0) + 1;

  return {
    delivery: deliveryName,
    processed_at: now.toISOString(),
    run_at: runAt.toISOString(),
    valid: true,
    problems: [],
    accepted,
    rejected,
    sources_checked: delivery.fuentes_revisadas,
    proposed_sources: Array.isArray(delivery.fuentes_nuevas) ? delivery.fuentes_nuevas : [],
    notes: typeof delivery.notas === 'string' ? delivery.notas.slice(0, 2000) : null,
    stats: {
      received: delivery.datos.length,
      accepted: accepted.length,
      rejected: rejected.length,
      by_source: bySource
    }
  };
}

/**
 * Marca como descartada una señal ya aceptada (lo usa la revisión de Opus
 * cuando la comprobación contra la fuente falla). No borra: la mueve a
 * `rejected` con el motivo, para que quede rastro.
 */
export function rejectAccepted(result, dedupKeyToReject, reason) {
  const index = result.accepted.findIndex(s => s.dedup_key === dedupKeyToReject);
  if (index < 0) return false;
  const [signal] = result.accepted.splice(index, 1);
  result.rejected.push({ signal, reasons: [`revisión: ${reason}`] });
  result.stats.accepted = result.accepted.length;
  result.stats.rejected = result.rejected.length;
  return true;
}

/** Señales aceptadas de varias entregas, sin duplicados, para los días dados. */
export function collectAccepted(results, days) {
  const byKey = new Map();
  for (const result of results) {
    if (!result?.valid || result.discarded) continue;
    for (const signal of result.accepted) {
      if (days && !days.includes(signal.valid_for)) continue;
      const previous = byKey.get(signal.dedup_key);
      if (!previous || new Date(signal.observed_at) > new Date(previous.observed_at)) {
        byKey.set(signal.dedup_key, signal);
      }
    }
  }
  return [...byKey.values()];
}

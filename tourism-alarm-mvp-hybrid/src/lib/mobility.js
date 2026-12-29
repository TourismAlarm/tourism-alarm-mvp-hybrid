// 📱 Gente que duerme fuera de casa, según los móviles.
//
// El INE y el IDESCAT cuentan hoteles, campings y turismo rural. No ven las
// segundas residencias, que es donde duerme media Cerdanya en Navidad. El
// Ministerio de Transportes publica cada noche cuánta gente duerme en cada
// zona sin residir en ella (telefonía móvil anonimizada), y eso sí lo ve.
//
// No es un dato en directo: se publica con meses de retraso. Aquí se usa el
// PATRÓN de años anteriores, según el tipo de día. Lo resume
// scripts/official/mobility.js en data/official/mobility.json, y este módulo
// lo comparten ese script y el navegador.

import { clamp, round, logScore, occupancyOnDay, PEAK_OCCUPANCY } from './pressure.js';
import { holidayName, easterSunday, dayOfYear } from './calendar.js';

// Visitantes por cada residente, en noche punta, a partir de los cuales la
// municipio cuenta entero como destino. Con 0,5, Sabadell (0,03) no da alarma
// y Puigcerdà (0,7) sí. Y visitantes a partir de los cuales hay de verdad
// gente: que Gisclareny pase de 27 vecinos a 100 no es una aglomeración.
// Son criterios elegidos a mano, no mediciones.
const FULL_VISITORS_PER_RESIDENT = 0.5;
const VISITORS_FLOOR = 50;     // 50 visitantes    -> 0
const VISITORS_CEILING = 1000; // 1.000 visitantes -> 1

// Gente que cabe en una segunda residencia, para compararla con las plazas de
// hotel al repartir los visitantes de una zona entre sus pueblos.
const PEOPLE_PER_SECOND_HOME = 3;

// Vacaciones de Navidad: del 20 de diciembre al 8 de enero.
export const CHRISTMAS_DAYS = 20;
// Semana Santa: del viernes anterior a Ramos (-9) al Dilluns de Pasqua (+1).
export const EASTER_FROM = -9;
export const EASTER_DAYS = 11;

export const KINDS = ['laborable', 'finde', 'puente'];

const shift = (date, days) => {
  const moved = new Date(date);
  moved.setDate(moved.getDate() + days);
  return moved;
};

const isFree = date => date.getDay() === 0 || date.getDay() === 6 || holidayName(date) !== null;
// Un laborable suelto entre dos festivos hace puente.
const isOff = date => isFree(date) || (isFree(shift(date, -1)) && isFree(shift(date, 1)));

function runLength(date) {
  if (!isOff(date)) return 0;
  let days = 1;
  for (let i = 1; i < 8 && isOff(shift(date, -i)); i++) days++;
  for (let i = 1; i < 8 && isOff(shift(date, i)); i++) days++;
  return days;
}

/**
 * Tipo de día en cuanto a escapadas. La víspera cuenta ya como fin de semana
 * o puente, porque esa noche la gente duerme allí.
 *
 * @param date fecha local a mediodía
 * @returns { period: 'navidad'|'pasqua'|null, index, kind }
 */
export function dayKind(date) {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if (month === 12 && day >= 20) return { period: 'navidad', index: day - 20, kind: null };
  if (month === 1 && day <= 8) return { period: 'navidad', index: day + 11, kind: null };

  const easter = easterSunday(date.getFullYear());
  const offset = Math.round(
    (Date.UTC(date.getFullYear(), date.getMonth(), day) - easter.getTime()) / 86400000
  ) - EASTER_FROM;
  if (offset >= 0 && offset < EASTER_DAYS) return { period: 'pasqua', index: offset, kind: null };

  const run = Math.max(runLength(date), runLength(shift(date, 1)));
  return { period: null, index: null, kind: run >= 3 ? 'puente' : run > 0 ? 'finde' : 'laborable' };
}

/** Nombre del periodo de vacaciones, para explicarlo en la interfaz. */
export function holidayPeriod(date) {
  return { navidad: 'vacaciones de Navidad', pasqua: 'Semana Santa' }[dayKind(date).period] || null;
}

/** Sitio para dormir de quien no vive allí: alojamientos y segundas residencias. */
export const bedsFor = (places, secondHomes) => places + PEOPLE_PER_SECOND_HOME * secondHomes;

/** Cuánto pesa un municipio como destino (0-1), según sus visitantes en punta. */
export function visitorWeight(visitors, population) {
  if (!(population > 0)) return 0;
  return round(
    clamp(visitors / population / FULL_VISITORS_PER_RESIDENT, 0, 1) *
      logScore(visitors, VISITORS_FLOOR, VISITORS_CEILING)
  );
}

/** Lo llena que suele estar la zona ese tipo de día: 0 noche tranquila, 1 punta. */
export function usualFill(zone, date) {
  const { period, index, kind } = dayKind(date);
  if (period) return zone[period][index] / 100;

  const curve = kind === 'laborable' ? zone.laborable : zone.finde;
  const usual = occupancyOnDay(curve, dayOfYear(date)) / 100;

  // Solo hay puentes guardados en los meses en que ha habido alguno, y a veces
  // es uno solo: nunca rebajan un fin de semana normal.
  const bridge = kind === 'puente' ? zone.puente[date.getMonth() + 1] : undefined;
  return bridge === undefined ? usual : Math.max(bridge / 100, usual);
}

/**
 * Afluencia por gente que duerme allí sin vivir allí (0-1). Usa el mismo techo
 * que la ocupación hotelera: una previsión no promete el 100%.
 */
export function mobilityPressure(municipality, zones, date) {
  const zone = zones?.[municipality?.mobility_zone];
  if (!zone) return 0;
  return round(clamp(usualFill(zone, date), 0, 1) * PEAK_OCCUPANCY * (municipality.mobility_weight || 0));
}


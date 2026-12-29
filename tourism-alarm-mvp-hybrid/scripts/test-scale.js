#!/usr/bin/env node
// 🧪 Pruebas de la escala de afluencia.
//
// Fijan lo que el número promete: que diga cómo de lleno está un sitio, y no
// cuántos hoteles tiene. Usan los datos publicados, con las curvas del INE.

import { readFile } from 'node:fs/promises';
import {
  applyDayFactor, combinedPressure, daytripPressure, intensityFor, occupancyOnDay, tourismWeight
} from '../src/lib/pressure.js';
import { calendarFactor, dayOfYear } from '../src/lib/calendar.js';
import { applySignals } from '../src/lib/signals.js';
import { mobilityPressure } from '../src/lib/mobility.js';

let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  console.log(`  ${condition ? '✅' : '❌'} ${name}${condition || !detail ? '' : ` — ${detail}`}`);
  condition ? passed++ : failed++;
}

const { municipalities, mobility } = JSON.parse(await readFile('public/data/current.json', 'utf-8'));
const find = name => {
  const municipality = municipalities.find(m => m.name === name);
  if (!municipality) throw new Error(`no está ${name} en los datos`);
  return municipality;
};

// Misma cuenta que src/main.js, con el tiempo como factor explícito.
function crowding(m, isoDate, weather = 1) {
  const date = new Date(`${isoDate}T12:00:00`);
  const calendar = calendarFactor(date).factor;
  const seasonal = occupancyOnDay(m.occupancy, dayOfYear(date));
  return combinedPressure(
    Math.max(
      intensityFor(m, applyDayFactor(seasonal, calendar)),
      mobilityPressure(m, mobility?.zones, date)
    ),
    daytripPressure(m, seasonal, calendar * weather)
  );
}
const pct = value => `${(value * 100).toFixed(0)}%`;

const WINTER = '2026-12-28';
const SKI = '2027-02-13';
const SUMMER = '2027-08-14';

console.log('\n🧪 Factor del día');
check('sin efecto, no cambia nada', applyDayFactor(0.5, 1) === 0.5);
check('hacia abajo es proporcional', Math.abs(applyDayFactor(0.8, 0.5) - 0.4) < 1e-9);
check('hacia arriba sube', applyDayFactor(0.5, 1.2) > 0.5);
check('nunca llega al 100% desde el 95%', applyDayFactor(0.95, 1.4) < 1);
check('vacío sigue vacío', applyDayFactor(0, 1.4) === 0);

console.log('\n🧪 Muchos hoteles vacíos no son mucha gente');
for (const name of ['Salou', 'Lloret de Mar', 'Cambrils', 'Roses']) {
  const winter = crowding(find(name), WINTER);
  const summer = crowding(find(name), SUMMER);
  check(`${name} baja en diciembre (${pct(winter)})`, winter < 0.2);
  check(`${name} sale lleno en agosto (${pct(summer)})`, summer > 0.6);
}

console.log('\n🧪 El invierno señala la nieve');
for (const name of ['Naut Aran', 'Vielha e Mijaran']) {
  check(`${name} supera a Salou en febrero`, crowding(find(name), SKI) > crowding(find('Salou'), SKI) + 0.3);
}

console.log('\n🧪 Donde el turismo apenas cuenta, no hay alarma');
for (const name of ['Sabadell', 'Granollers', 'Vic', 'Gisclareny', 'Vallromanes']) {
  const summer = crowding(find(name), SUMMER);
  check(`${name} no sale alto en agosto (${pct(summer)})`, summer <= 0.6);
}
check('Montgat, sin hoteles, se llena de excursionistas en agosto',
  crowding(find('Montgat'), SUMMER, 1.12) > 0.6);

console.log('\n🧪 El tiempo afecta a la excursión, no a la reserva');
check('la lluvia vacía Montgat', crowding(find('Montgat'), SUMMER, 0.6) < crowding(find('Montgat'), SUMMER));
check('la lluvia no vacía los hoteles de Vielha',
  crowding(find('Vielha e Mijaran'), SKI, 0.6) === crowding(find('Vielha e Mijaran'), SKI));

console.log('\n🧪 Los eventos cuentan aunque no haya hoteles');
const event = {
  source_id: 'agenda', municipality_id: 'x', metric: 'event', valid_for: WINTER, value: null,
  method: 'measured', source_url: 'https://example.org', observed_at: `${WINTER}T07:00:00Z`,
  payload: { name: 'Fira', impact: 'alto' }, dedup_key: 'e1'
};
const village = find('Gisclareny');
check('sin evento, cero', applySignals(village, 0.5, []).intensity === 0);
check('con evento, sube', applySignals(village, 0.5, [event]).intensity >= 0.15);

console.log('\n🧪 Los 947 municipios');
const values = municipalities.flatMap(m => [WINTER, SKI, SUMMER].map(day => crowding(m, day, 1.12)));
check('todos entre 0 y 1', values.every(v => v >= 0 && v <= 1));
check('ninguno promete el 100%', values.every(v => v < 0.995), `máximo ${Math.max(...values)}`);
check('todos los pesos entre 0 y 1', municipalities.every(m => {
  const weight = tourismWeight(m);
  return weight >= 0 && weight <= 1;
}));

console.log(`\n${failed === 0 ? '✅' : '❌'} ${passed} correctas, ${failed} fallidas\n`);
process.exit(failed === 0 ? 0 : 1);

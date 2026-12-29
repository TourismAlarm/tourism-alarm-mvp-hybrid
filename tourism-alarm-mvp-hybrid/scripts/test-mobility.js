#!/usr/bin/env node
// 🧪 Pruebas de la afluencia por móviles.
//
// Fijan lo que el mapa no veía: la gente que duerme en segundas residencias, y
// que en Navidad un martes no es un martes cualquiera.

import { readFile } from 'node:fs/promises';
import { dayKind, holidayPeriod, mobilityPressure, usualFill, visitorWeight } from '../src/lib/mobility.js';
import { applySignals } from '../src/lib/signals.js';
import { summarize } from './official/mobility.js';

let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  console.log(`  ${condition ? '✅' : '❌'} ${name}${condition || !detail ? '' : ` — ${detail}`}`);
  condition ? passed++ : failed++;
}

const day = iso => new Date(`${iso}T12:00:00`);
const kind = iso => dayKind(day(iso)).kind;

console.log('\n🧪 Tipo de día');
check('un martes normal es laborable', kind('2026-11-17') === 'laborable');
check('viernes, sábado y domingo son fin de semana',
  ['2026-11-20', '2026-11-21', '2026-11-22'].every(iso => kind(iso) === 'finde'));
check('el lunes siguiente, no', kind('2026-11-23') === 'laborable');
check('festivo en lunes hace puente', ['2026-10-09', '2026-10-10', '2026-10-12'].every(iso => kind(iso) === 'puente'));
check('festivo en martes: el lunes de en medio es puente', kind('2026-12-07') === 'puente');
check('festivo suelto en miércoles no es puente', kind('2025-06-24') !== 'laborable' && kind('2024-05-01') === 'finde');
check('29 de diciembre es Navidad', dayKind(day('2026-12-29')).period === 'navidad');
check('Navidad va del 20 de diciembre al 8 de enero',
  dayKind(day('2026-12-20')).index === 0 && dayKind(day('2027-01-08')).index === 19 &&
  dayKind(day('2026-12-19')).period === null && dayKind(day('2027-01-09')).period === null);
check('Semana Santa de 2027: del 19 al 29 de marzo',
  dayKind(day('2027-03-19')).index === 0 && dayKind(day('2027-03-29')).index === 10 &&
  dayKind(day('2027-03-18')).period === null && dayKind(day('2027-03-30')).period === null);
check('se explica en la interfaz', holidayPeriod(day('2026-12-29')) === 'vacaciones de Navidad' &&
  holidayPeriod(day('2026-11-17')) === null);

console.log('\n🧪 Resumen de las noches');
const nights = {};
for (let i = 0; i < 366; i++) {
  const date = new Date(2024, 0, 1 + i, 12);
  const id = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  // El fichero del sábado y el del domingo traen las noches de viernes y sábado.
  nights[id] = { a: [1000, [0, 6].includes(date.getDay()) ? 900 : 100], b: [1000, 0] };
}
const { a, b } = summarize(nights, () => true);
check('viernes a domingo, lleno', a.finde[11] === 100, `${a.finde[11]}`);
check('entre semana, vacío', a.laborable[11] === 0, `${a.laborable[11]}`);
check('visitantes por residente', a.ratio === 0.8, `${a.ratio}`);
check('una zona sin visitantes no se publica', b === undefined);

console.log('\n🧪 Los datos publicados');
const { municipalities, mobility } = JSON.parse(await readFile('public/data/current.json', 'utf-8'));
const find = name => municipalities.find(m => m.name === name);

if (!mobility) {
  console.log('  ⚠️  El snapshot aún no lleva móviles: ejecuta `npm run data:build` para probar esta parte');
} else {
  const at = (name, iso) => mobilityPressure(find(name), mobility.zones, day(iso));
  for (const name of ['Alp', 'Puigcerdà', 'Bellver de Cerdanya', 'Sort', 'Naut Aran', 'Vielha e Mijaran']) {
    const christmas = at(name, '2026-12-30');
    check(`${name} se llena en Navidad (${(christmas * 100).toFixed(0)}%)`, christmas > 0.6);
    check(`${name} está tranquilo un martes de noviembre`, at(name, '2026-11-17') < 0.2);
  }
  check('Salou, no', at('Salou', '2026-12-30') < 0.25);
  check('Salou sí en agosto', at('Salou', '2027-08-14') > 0.6);
  check('Barcelona y Sabadell no usan móviles', !find('Barcelona').mobility_zone && !find('Sabadell').mobility_zone);
  check('sin zona, cero', mobilityPressure({}, mobility.zones, day('2026-12-30')) === 0);

  const zones = Object.values(mobility.zones);
  const year = Array.from({ length: 730 }, (_, i) => new Date(2026, 0, 1 + i, 12));
  check('dos años enteros, todas las zonas entre 0 y 1',
    zones.every(zone => year.every(date => usualFill(zone, date) >= 0 && usualFill(zone, date) <= 1)));
  check('Gisclareny, con 27 vecinos, no da alarma por compartir zona con Bagà',
    ['2026-12-30', '2027-03-27', '2027-08-14'].every(iso => at('Gisclareny', iso) < 0.4), `${at('Gisclareny', '2027-08-14')}`);
  check('más visitantes pesan más', visitorWeight(2000, 1000) === 1 && visitorWeight(300, 1000) < 1 && visitorWeight(40, 20) === 0);
  check('sin población, sin peso', visitorWeight(500, null) === 0);
}

console.log('\n🧪 Convive con los hoteles y los eventos');
const alp = find('Alp');
check('manda la mayor de las dos', applySignals(alp, 0.1, [], Date.now(), 0.7).intensity === 0.7);
check('no rebaja a los hoteles', applySignals(alp, 0.9, [], Date.now(), 0).intensity === applySignals(alp, 0.9).intensity);

console.log(`\n${failed === 0 ? '✅' : '❌'} ${passed} correctas, ${failed} fallidas\n`);
process.exit(failed === 0 ? 0 : 1);

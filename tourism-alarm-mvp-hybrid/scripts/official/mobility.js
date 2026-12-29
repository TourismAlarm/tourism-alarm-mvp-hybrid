#!/usr/bin/env node
// 📱 Pernoctaciones por telefonía móvil → data/official/mobility.json
//
// Fuente: Ministerio de Transportes, estudio de movilidad con Big Data
// (https://movilidad-opendata.mitma.es). Un fichero por noche con cuánta gente
// duerme en cada zona y dónde reside. Los municipios pequeños van agrupados:
// 386 zonas para los 947 municipios.
//
// Baja unos 1,5 GB, así que NO corre en cada build: se lanza a mano y se
// versiona el resumen. De cada noche solo se guarda, en la carpeta de caché,
// [residentes, visitantes] por zona; repetirlo no vuelve a descargar nada.
//
// Para repartir los visitantes de una zona entre sus pueblos se añaden las
// viviendas no principales de cada municipio (IDESCAT, censo de 2021).
//
// Uso: npm run data:mobility -- --cache=RUTA [--offline]

import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { dayKind, CHRISTMAS_DAYS, EASTER_DAYS, KINDS } from '../../src/lib/mobility.js';

const BASE = 'https://movilidad-opendata.mitma.es';
const HOMES_URL = 'https://api.idescat.cat/emex/v1/dades.json?i=f398&tipus=mun&lang=ca';
const OUT = 'data/official/mobility.json';
const CATALUNYA = /^(08|17|25|43)/;

// Todo de la misma metodología: el Ministerio la cambió el 1 de julio de 2025 y
// pide no comparar volúmenes entre una y otra.
const YEAR_RANGE = ['20240101', '20250630'];
const EXTRA_RANGES = [
  ['20221218', '20230110'], ['20230330', '20230412'], ['20231218', '20231231']
];

// Por debajo de esto una zona apenas recibe visitantes y no movería el mapa.
const MIN_RATIO = 0.1;

const inRange = (day, [from, to]) => day >= from && day <= to;
const wanted = day => [YEAR_RANGE, ...EXTRA_RANGES].some(range => inRange(day, range));
const toDate = day => new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6), 12);
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.floor(q * (list.length - 1))];

function nextDay(day) {
  const d = toDate(day);
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Resume las noches en un patrón por zona.
 *
 * @param nights { 'AAAAMMDD': { zona: [residentes, visitantes] } }
 * @param isBaseline qué noches definen la noche tranquila y la noche punta
 */
export function summarize(nights, isBaseline = day => inRange(day, YEAR_RANGE)) {
  const days = Object.keys(nights).sort();
  const baseline = days.filter(isBaseline);
  const kinds = Object.fromEntries(days.map(day => [day, dayKind(toDate(day))]));
  const zones = {};

  for (const id of Object.keys(nights[baseline[0]])) {
    const visitors = baseline.map(day => nights[day][id]?.[1] ?? 0);
    const residents = quantile(baseline.map(day => nights[day][id]?.[0] ?? 0), 0.5);
    // Siempre hay quien duerme fuera de casa por trabajo o familia: la noche
    // tranquila es el cero, y no cuenta como turismo.
    const quiet = quantile(visitors, 0.1);
    const peak = quantile(visitors, 0.98);
    if (!(residents > 0) || peak <= quiet) continue;

    const fill = day => ((nights[day]?.[id]?.[1] ?? NaN) - quiet) / (peak - quiet);
    const buckets = {};
    for (const day of days) {
      // El fichero de un día es la noche con la que EMPIEZA ese día: el del
      // sábado trae la noche del viernes. Durante el día están los que han
      // dormido allí y los que dormirán.
      const both = [fill(day), fill(nextDay(day))];
      if (both.some(Number.isNaN)) continue;
      const { period, index, kind } = kinds[day];
      // Los meses, solo con el año y medio completo; las vacaciones, con todas.
      if (!period && !isBaseline(day)) continue;
      const key = period ? `${period}:${index}` : `${kind}:${toDate(day).getMonth() + 1}`;
      (buckets[key] ??= []).push(Math.min(Math.max(...both, 0), 1));
    }

    const percent = key => (buckets[key] ? Math.round(mean(buckets[key]) * 100) : undefined);
    const byMonth = kind => Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [i + 1, percent(`${kind}:${i + 1}`)])
        .filter(([, value]) => value !== undefined)
    );

    zones[id] = {
      ratio: Number(((peak - quiet) / residents).toFixed(2)),
      visitors: Math.round(peak - quiet),
      ...Object.fromEntries(KINDS.map(kind => [kind, byMonth(kind)])),
      navidad: Array.from({ length: CHRISTMAS_DAYS }, (_, i) => percent(`navidad:${i}`)),
      pasqua: Array.from({ length: EASTER_DAYS }, (_, i) => percent(`pasqua:${i}`))
    };
  }
  return zones;
}

/** Lee las noches ya resumidas de una carpeta. */
export async function readCache(dir) {
  const nights = {};
  for (const file of (await readdir(dir)).filter(name => /^\d{8}\.json$/.test(name)).sort()) {
    nights[file.slice(0, 8)] = JSON.parse(await readFile(join(dir, file), 'utf-8'));
  }
  return nights;
}

async function getText(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error(`${response.status} en ${url}`);
  return response.text();
}

// Las grandes ciudades vienen por distrito en la residencia: hay que pasarlas a
// municipio, o un barcelonés que duerme en su casa contaría como visitante.
async function readRelation() {
  const districtToZone = {};
  const municipalityToZone = {};
  const lines = (await getText(`${BASE}/zonificacion/relacion_ine_zonificacionMitma.csv`)).split(/\r?\n/);
  for (const line of lines.slice(1)) {
    const [, , municipality, district, zone] = line.split('|');
    if (!zone) continue;
    districtToZone[district] = zone;
    if (CATALUNYA.test(municipality)) municipalityToZone[municipality] = zone;
  }
  return { districtToZone, municipalityToZone };
}

/** Viviendas no principales (segundas residencias y vacías) por código INE. */
async function readSecondHomes() {
  const { indicadors, cols } = JSON.parse(await getText(HOMES_URL)).fitxes;
  const values = [indicadors.i].flat()[0].v.split(',').map(Number);
  const towns = cols.col.filter(col => col.scheme === 'mun');
  if (values.length !== cols.col.length) throw new Error('el IDESCAT ha cambiado el formato de las viviendas');
  const homes = {};
  cols.col.forEach((col, i) => {
    if (col.scheme === 'mun' && values[i] >= 0) homes[col.id.slice(0, 5)] = values[i];
  });
  if (Object.keys(homes).length < 940) throw new Error(`solo ${towns.length} municipios con viviendas`);
  return homes;
}

async function downloadNight(url, districtToZone) {
  const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error(String(response.status));
  const night = {};
  const lines = createInterface({ input: Readable.fromWeb(response.body).pipe(createGunzip()) });
  for await (const line of lines) {
    const [, residence, zone, people] = line.split('|');
    if (!zone || !CATALUNYA.test(zone)) continue;
    const isHome = (districtToZone[residence] || residence) === zone;
    (night[zone] ??= [0, 0])[isHome ? 0 : 1] += Number(people);
  }
  const zones = Object.keys(night);
  if (zones.length < 380) throw new Error(`solo ${zones.length} zonas`);
  for (const zone of zones) night[zone] = night[zone].map(Math.round);
  return night;
}

async function download(cache, districtToZone) {
  const rss = await getText(`${BASE}/RSS.xml`);
  const urls = new Map();
  for (const [url, day] of rss.matchAll(
    /https:[^"<> ]+por-municipios\/pernoctaciones\/ficheros-diarios\/[^"<> ]+?(\d{8})_[^"<> ]+/g
  )) if (wanted(day)) urls.set(day, url);

  const queue = [...urls].filter(([day]) => !existsSync(join(cache, `${day}.json`)));
  console.log(`⬇️  ${queue.length} noches por descargar`);
  const failed = [];
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (queue.length) {
      const [day, url] = queue.shift();
      try {
        await writeFile(join(cache, `${day}.json`), JSON.stringify(await downloadNight(url, districtToZone)));
      } catch (error) {
        failed.push(`${day} (${error.message})`);
      }
    }
  }));
  if (failed.length) console.warn(`⚠️  Sin descargar: ${failed.join(', ')}. Repite el comando.`);
}

async function main() {
  const args = process.argv.slice(2);
  const cache = args.find(arg => arg.startsWith('--cache='))?.slice(8);
  if (!cache) throw new Error('falta --cache=RUTA (carpeta para los resúmenes de cada noche)');
  await mkdir(cache, { recursive: true });

  const { districtToZone, municipalityToZone } = await readRelation();
  const homes = await readSecondHomes();
  if (!args.includes('--offline')) await download(cache, districtToZone);

  const nights = Object.fromEntries(Object.entries(await readCache(cache)).filter(([day]) => wanted(day)));
  const count = Object.keys(nights).length;
  if (count < 500) throw new Error(`solo hay ${count} noches; con menos de 500 no se cubre el año`);

  const all = summarize(nights);
  const zones = Object.fromEntries(Object.entries(all).filter(([, zone]) => zone.ratio >= MIN_RATIO));
  const output = {
    generated_at: new Date().toISOString(),
    source: 'Basado en datos abiertos MITMA — pernoctaciones por telefonía móvil',
    source_url: `${BASE}/`,
    nights: count,
    range: [Object.keys(nights)[0], Object.keys(nights).at(-1)],
    zones,
    // Código INE de cinco cifras → zona y viviendas no principales.
    municipalities: Object.fromEntries(
      Object.entries(municipalityToZone)
        .filter(([, zone]) => zones[zone])
        .map(([code, zone]) => [code, { zone, second_homes: homes[code] ?? 0 }])
    )
  };
  await writeFile(OUT, JSON.stringify(output));
  console.log(`✅ ${OUT}: ${Object.keys(zones).length} de ${Object.keys(all).length} zonas, ` +
    `${Object.keys(output.municipalities).length} municipios, ${count} noches`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error('❌', error.message);
    process.exit(1);
  });
}

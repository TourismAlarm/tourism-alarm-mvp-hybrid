#!/usr/bin/env node
// ✅ Verificación de los datos que consume el mapa.
//
// Comprueba lo que realmente rompía la aplicación: que cada polígono del
// TopoJSON encuentre su municipio en el JSON de datos. Antes solo casaban
// 4 de 947 y el mapa se pintaba entero con el color por defecto.
//
// Uso: npm run test:data

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import * as topojson from 'topojson-client';
import { normalizeId } from './lib/comarques.js';
import { intensityFor, occupancyOnDay } from '../src/lib/pressure.js';
import { mobilityPressure } from '../src/lib/mobility.js';

const GEOJSON_PATH = 'public/geojson/cat-municipis.json';
const DATA_PATHS = ['public/data/current.json', 'public/data/last-good.json'];

const problems = [];
const warnings = [];

// El fichero principal es bloqueante. El de respaldo solo genera avisos: la
// aplicación únicamente cae en él si el principal falla, y `npm run build` lo
// regenera al final del proceso.
let strict = true;

function check(condition, message) {
  if (condition) return true;
  (strict ? problems : warnings).push(message);
  return false;
}

async function verifyFile(path, geoIds) {
  console.log(`\n📄 ${path}`);

  let data;
  try {
    data = JSON.parse(await readFile(resolve(path), 'utf-8'));
  } catch (error) {
    problems.push(`${path}: no se puede leer (${error.message})`);
    console.log('   ❌ no se puede leer');
    return;
  }

  if (!check(Array.isArray(data.municipalities), `${path}: falta el array "municipalities"`)) return;

  const municipalities = data.municipalities;
  console.log(`   municipios: ${municipalities.length}`);

  // 1. Identificadores únicos y sin entradas inventadas.
  const ids = municipalities.map(m => normalizeId(m.id));
  const unique = new Set(ids);
  check(unique.size === ids.length, `${path}: hay ${ids.length - unique.size} identificadores duplicados`);

  const synthetic = municipalities.filter(m => /_var\d+$/.test(String(m.id)) || /^Municipio /.test(String(m.name)));
  check(synthetic.length === 0, `${path}: ${synthetic.length} municipios sintéticos (p. ej. "${synthetic[0]?.name}")`);

  // 2. Cobertura: todos los polígonos deben tener datos.
  const missing = [...geoIds].filter(id => !unique.has(id));
  const coverage = ((geoIds.size - missing.length) / geoIds.size) * 100;
  console.log(`   cobertura del mapa: ${geoIds.size - missing.length}/${geoIds.size} (${coverage.toFixed(1)}%)`);
  check(missing.length === 0, `${path}: ${missing.length} polígonos sin datos (${missing.slice(0, 5).join(', ')}…)`);

  const extra = [...unique].filter(id => !geoIds.has(id));
  if (extra.length) {
    warnings.push(`${path}: ${extra.length} municipios que no existen en el TopoJSON (${extra.slice(0, 5).join(', ')}…)`);
  }

  // 3. Intensidades: presentes, en rango y con los 12 meses.
  const badIntensity = municipalities.filter(m => {
    const monthly = m.monthly_intensity;
    if (!monthly) return true;
    for (let month = 1; month <= 12; month++) {
      const value = monthly[month] ?? monthly[String(month)];
      if (typeof value !== 'number' || value < 0 || value > 1) return true;
    }
    return false;
  });
  check(badIntensity.length === 0, `${path}: ${badIntensity.length} municipios con intensidad mensual ausente o fuera de [0,1]`);

  // 3b. La aplicación calcula el día en el navegador: hacen falta la curva de
  //     ocupación por marca y los puntos de previsión meteorológica.
  check(
    data.occupancy_by_brand && Object.keys(data.occupancy_by_brand).length >= 9,
    `${path}: falta la ocupación mensual de alguna marca turística`
  );
  check(
    Array.isArray(data.weather_points) && data.weather_points.length > 0,
    `${path}: faltan los puntos de previsión meteorológica`
  );

  // 3c. Cada municipio tiene que llevar su propia curva de ocupación, con los
  //     doce meses y en tanto por uno. Sin ella el navegador no puede calcular
  //     el día.
  const badCurve = municipalities.filter(m => {
    if (!m.occupancy) return true;
    for (let month = 1; month <= 12; month++) {
      const value = m.occupancy[month] ?? m.occupancy[String(month)];
      if (typeof value !== 'number' || value < 0 || value > 1) return true;
    }
    return false;
  });
  check(badCurve.length === 0,
    `${path}: ${badCurve.length} municipios sin curva de ocupación completa ` +
    `(${badCurve.slice(0, 5).map(m => m.name).join(', ')}…)`);

  // 3d. De dónde sale esa curva. Que la mayoría venga del INE es el objetivo;
  //     que TODO venga del proxy de pernoctaciones significa que la descarga
  //     de datos oficiales no se ha hecho.
  const sources = municipalities.reduce((acc, m) => {
    const key = m.occupancy_source || 'desconocido';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  console.log(`   ocupación: ${Object.entries(sources).map(([k, v]) => `${v} ${k}`).join(', ')}`);

  const measured = (sources.municipio || 0) + (sources.marca || 0);
  if (measured === 0) {
    warnings.push(
      `${path}: ningún municipio usa la ocupación medida del INE; ` +
      'ejecuta `npm run data:official` (workflow "Datos oficiales", modo fetch)'
    );
  } else {
    check(measured >= municipalities.length * 0.9,
      `${path}: solo ${measured}/${municipalities.length} municipios con ocupación del INE`);
    check((sources.municipio || 0) >= 15,
      `${path}: solo ${sources.municipio || 0} municipios con ocupación propia medida, se esperaban ~26`);
  }

  // 3e. Población del padró: es la que da plazas por habitante.
  const withPopulation = municipalities.filter(m => typeof m.population === 'number' && m.population > 0);
  console.log(`   con población: ${withPopulation.length}/${municipalities.length}`);
  if (withPopulation.length) {
    check(withPopulation.length >= municipalities.length * 0.95,
      `${path}: solo ${withPopulation.length} municipios con población`);

    const total = withPopulation.reduce((sum, m) => sum + m.population, 0);
    check(total > 7_800_000 && total < 8_600_000,
      `${path}: la población total suma ${total}, fuera de lo razonable para Catalunya`);

    const barcelona = municipalities.find(m => m.name === 'Barcelona');
    check(barcelona?.population > 1_500_000,
      `${path}: Barcelona figura con ${barcelona?.population} habitantes`);
  }

  const coastal = municipalities.filter(m => m.coastal);
  console.log(`   municipios costeros: ${coastal.length}`);
  check(coastal.length >= 60 && coastal.length <= 80,
    `${path}: ${coastal.length} municipios costeros, se esperaban ~70`);

  const knownBeaches = ['Salou', 'Lloret de Mar', 'Sitges', 'Cambrils', 'Cadaqués', 'Castelldefels'];
  const missingBeaches = knownBeaches.filter(name => !coastal.some(m => m.name === name));
  check(missingBeaches.length === 0, `${path}: no marca como costeros a ${missingBeaches.join(', ')}`);

  const knownInland = ['Girona', 'Vic', 'Lleida', 'Manresa', 'Olot'];
  const wrongInland = knownInland.filter(name => coastal.some(m => m.name === name));
  check(wrongInland.length === 0, `${path}: marca como costeros a ${wrongInland.join(', ')}`);

  // 4. Cordura: los grandes destinos deben salir llenos en agosto. Se calcula
  //    aquí con la fórmula vigente en vez de leer `monthly_intensity`, que en
  //    un snapshot antiguo puede venir de la escala anterior.
  const inMonth = (m, month) => intensityFor(m, m.occupancy?.[month] ?? 0);
  const august = [...municipalities]
    .sort((a, b) => inMonth(b, 8) - inMonth(a, 8))
    .slice(0, 30)
    .map(m => m.name);

  console.log(`   top agosto: ${august.slice(0, 5).join(', ')}`);
  const expected = ['Salou', 'Barcelona', 'Lloret de Mar'];
  const found = expected.filter(name => august.includes(name));
  check(
    found.length === expected.length,
    `${path}: el top de agosto no incluye ${expected.filter(n => !found.includes(n)).join(', ')}`
  );

  // 5. La curva diaria debe reproducir la estacionalidad: en la Costa Daurada,
  //    un día de agosto tiene que dar mucho más que uno de enero.
  const salouDaily = municipalities.find(m => m.name === 'Salou');
  if (salouDaily) {
    const curve = salouDaily.occupancy || data.occupancy_by_brand?.[salouDaily.brand];
    const winter = intensityFor(salouDaily, occupancyOnDay(curve, 20));
    const summer = intensityFor(salouDaily, occupancyOnDay(curve, 227));
    console.log(`   Salou (curva diaria): 20 ene ${(winter * 100).toFixed(0)}% → 15 ago ${(summer * 100).toFixed(0)}%`);
    check(summer > winter, `${path}: la curva diaria de Salou no sube en verano`);
    // El fallo que corrigió esta escala: Salou salía "alta" con el 5% lleno.
    check(winter < 0.2, `${path}: Salou sale al ${(winter * 100).toFixed(0)}% en enero, con casi todo cerrado`);
    check(summer > 0.6, `${path}: Salou sale solo al ${(summer * 100).toFixed(0)}% en agosto`);
  }

  // 5b. Los móviles: que cada municipio encuentre su zona y que la Cerdanya, que
  //     vive de segundas residencias, no salga vacía en Navidad.
  const zones = data.mobility?.zones;
  if (!zones) {
    // Un snapshot anterior a los móviles sigue valiendo: el siguiente build los
    // añade. No puede parar la entrega diaria.
    warnings.push(`${path}: sin datos de móviles; los añade \`npm run data:build\``);
  } else if (check(Object.keys(zones).length >= 150, `${path}: solo ${Object.keys(zones).length} zonas de móviles`)) {
    const linked = municipalities.filter(m => m.mobility_zone);
    console.log(`   con datos de móviles: ${linked.length}/${municipalities.length}`);
    check(linked.length >= 600, `${path}: solo ${linked.length} municipios con zona de móviles`);
    check(linked.every(m => zones[m.mobility_zone]), `${path}: hay municipios con una zona de móviles que no existe`);

    check(linked.every(m => m.mobility_weight >= 0 && m.mobility_weight <= 1), `${path}: hay pesos de móviles fuera de [0,1]`);

    const alp = municipalities.find(m => m.name === 'Alp');
    const christmas = mobilityPressure(alp, zones, new Date(2026, 11, 30, 12));
    check(christmas > 0.6, `${path}: Alp sale al ${(christmas * 100).toFixed(0)}% el 30 de diciembre`);
  }

  // 6. Variación estacional real: agosto debe superar a enero en la costa.
  const salou = municipalities.find(m => m.name === 'Salou');
  if (salou?.occupancy) {
    const jan = inMonth(salou, 1);
    const aug = inMonth(salou, 8);
    console.log(`   Salou: enero ${(jan * 100).toFixed(0)}% → agosto ${(aug * 100).toFixed(0)}%`);
    check(aug > jan, `${path}: Salou no muestra estacionalidad (enero ${jan}, agosto ${aug})`);
  }
}

async function main() {
  console.log('✅ Verificando los datos del mapa');

  const topo = JSON.parse(await readFile(resolve(GEOJSON_PATH), 'utf-8'));
  const objectName = Object.keys(topo.objects)[0];
  const collection = topojson.feature(topo, topo.objects[objectName]);
  const geoIds = new Set(collection.features.map(f => normalizeId(f.id)));

  console.log(`\n🗺️  TopoJSON: ${geoIds.size} municipios`);

  for (const path of DATA_PATHS) {
    strict = path === DATA_PATHS[0];
    await verifyFile(path, geoIds);
  }

  if (warnings.length) {
    console.log('\n⚠️  Avisos:');
    warnings.forEach(w => console.log(`   ${w}`));
  }

  if (problems.length) {
    console.log('\n❌ Problemas encontrados:');
    problems.forEach(p => console.log(`   ${p}`));
    process.exit(1);
  }

  console.log('\n✅ Todo correcto: el mapa tiene datos para los 947 municipios.');
}

main().catch(error => {
  console.error('❌ Error verificando los datos:', error);
  process.exit(1);
});

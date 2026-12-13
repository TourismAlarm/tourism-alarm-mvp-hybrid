// Lectura y escritura del buzón en disco. La lógica está en lib.js.

import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { buildMunicipalityIndex } from './lib.js';

export const SOURCES_PATH = 'agents/grok-bot/fuentes.json';
export const RESULTS_DIR = 'data/signals/inbox';
export const SNAPSHOT_PATH = 'public/data/current.json';

// Dónde deja Grok Bot sus entregas: una rama aparte, para que nunca toque
// main. La ruta es relativa a la raíz del repositorio git.
export const INBOX_BRANCH = 'grok-inbox';
export const INBOX_PATH = 'tourism-alarm-mvp-hybrid/data/inbox/grok';

export async function readJson(path) {
  return JSON.parse(await readFile(resolve(path), 'utf-8'));
}

export async function writeJson(path, data, { compact = false } = {}) {
  const text = compact ? JSON.stringify(data) : `${JSON.stringify(data, null, 2)}\n`;
  await writeFile(resolve(path), text, 'utf-8');
}

export async function loadContext() {
  const [sourcesConfig, snapshot] = await Promise.all([readJson(SOURCES_PATH), readJson(SNAPSHOT_PATH)]);
  return {
    sourcesConfig,
    snapshot,
    municipalities: buildMunicipalityIndex(snapshot.municipalities)
  };
}

export function resultPath(deliveryName) {
  return join(RESULTS_DIR, `${deliveryName}.json`);
}

/** Nombres de las entregas ya procesadas (sin extensión). */
export async function processedDeliveries() {
  await mkdir(resolve(RESULTS_DIR), { recursive: true });
  const files = await readdir(resolve(RESULTS_DIR));
  return new Set(files.filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, '')));
}

export async function loadResults() {
  const names = await processedDeliveries();
  const results = [];
  for (const name of [...names].sort()) {
    results.push(await readJson(resultPath(name)));
  }
  return results;
}

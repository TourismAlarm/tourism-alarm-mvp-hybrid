#!/usr/bin/env node
// 📥 Trae las entregas nuevas de Grok Bot y las valida.
//
// Grok Bot deja cada entrega como un fichero JSON en la rama `grok-inbox`
// (nunca en main). Este script:
//
//   1. hace fetch de esa rama,
//   2. busca las entregas que todavía no tienen resultado en data/signals/inbox/,
//   3. valida cada una con scripts/inbox/lib.js,
//   4. guarda el resultado (aceptadas + rechazadas con motivo).
//
// No toca el mapa. Eso lo hace apply-inbox.js, después de la revisión.
//
//   node scripts/inbox/sync-grok.js
//   node scripts/inbox/sync-grok.js --file=entrega.json   # una entrega local
//   node scripts/inbox/sync-grok.js --dry-run

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { parseArgs } from '../collect/lib.js';
import { ingestDelivery } from './lib.js';
import {
  INBOX_BRANCH, INBOX_PATH, loadContext, processedDeliveries, resultPath, writeJson
} from './io.js';

const git = (...args) => execFileSync('git', args, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'pipe'] });

function remoteDeliveries() {
  try {
    git('fetch', '--depth=50', 'origin', `${INBOX_BRANCH}:refs/remotes/origin/${INBOX_BRANCH}`);
  } catch (error) {
    throw new Error(`no se pudo traer la rama ${INBOX_BRANCH}: ${error.stderr || error.message}`);
  }
  let listing = '';
  try {
    // --full-tree: la ruta es desde la raíz del repo aunque el script se
    // ejecute desde la subcarpeta (sin esto, ls-tree no encontraba nada).
    listing = git('ls-tree', '--full-tree', '--name-only', `origin/${INBOX_BRANCH}`, `${INBOX_PATH}/`);
  } catch {
    return [];
  }
  return listing.split('\n').map(s => s.trim()).filter(p => p.endsWith('.json'));
}

function readRemote(path) {
  return git('show', `origin/${INBOX_BRANCH}:${path}`);
}

function summarize(result) {
  const { stats } = result;
  console.log(`\n📦 ${result.delivery}: ${stats.received} recibidos · ✅ ${stats.accepted} aceptados · ❌ ${stats.rejected} rechazados`);
  if (!result.valid) {
    for (const problem of result.problems) console.log(`   ⛔ ${problem}`);
    return;
  }
  for (const { item, reasons } of result.rejected.slice(0, 15)) {
    const label = item ? `${item.fuente ?? '?'} · ${item.municipio ?? '?'} · ${item.metrica ?? '?'}` : '?';
    console.log(`   ❌ ${label}: ${reasons.join('; ')}`);
  }
  const silent = result.sources_checked.filter(s => s.estado && s.estado !== 'ok');
  for (const s of silent) console.log(`   · ${s.fuente}: ${s.estado}${s.nota ? ` — ${s.nota}` : ''}`);
  if (result.proposed_sources.length) {
    console.log(`   💡 ${result.proposed_sources.length} fuente(s) nueva(s) propuesta(s)`);
  }
}

async function main() {
  const args = parseArgs();
  const dryRun = Boolean(args['dry-run']);
  const context = await loadContext();
  const done = await processedDeliveries();

  let pending;
  if (args.file) {
    pending = [{ name: basename(args.file).replace(/\.json$/, ''), read: () => readFile(resolve(args.file), 'utf-8') }];
  } else {
    pending = remoteDeliveries()
      .map(path => ({ name: basename(path).replace(/\.json$/, ''), read: async () => readRemote(path) }))
      .filter(d => !done.has(d.name) || args.force);
  }

  if (!pending.length) {
    console.log('📭 No hay entregas nuevas de Grok Bot.');
    return;
  }

  let invalid = 0;
  for (const delivery of pending) {
    let parsed;
    try {
      parsed = JSON.parse(await delivery.read());
    } catch (error) {
      parsed = null;
      console.warn(`⚠️ ${delivery.name}: no es JSON válido (${error.message})`);
    }
    const result = ingestDelivery(parsed, { ...context, deliveryName: delivery.name });
    summarize(result);
    if (!result.valid) invalid++;
    if (!dryRun) await writeJson(resultPath(delivery.name), result);
  }

  console.log(dryRun ? '\n📋 Ensayo: no se ha escrito nada.' : `\n✅ ${pending.length} entrega(s) procesada(s).`);
  if (invalid) process.exitCode = 2;
}

main().catch(error => {
  console.error(`❌ ${error.message}`);
  process.exit(1);
});

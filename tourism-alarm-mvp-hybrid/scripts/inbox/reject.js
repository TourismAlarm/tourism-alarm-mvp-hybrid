#!/usr/bin/env node
// 🚫 Descarta una señal aceptada tras revisarla contra su fuente.
//
// Lo usa la tarea diaria de Opus cuando, al abrir el enlace, el dato no está
// o no coincide. La señal no se borra: pasa a `rejected` con el motivo.
//
//   node scripts/inbox/reject.js --delivery=2026-12-14-0630 --key=<dedup_key> --reason="la web no muestra ese valor"
//   node scripts/inbox/reject.js --delivery=2026-12-14-0630 --all --reason="más del 20% falló la comprobación"

import { parseArgs } from '../collect/lib.js';
import { rejectAccepted } from './lib.js';
import { readJson, resultPath, writeJson } from './io.js';

const args = parseArgs();
if (!args.delivery || !args.reason || (!args.key && !args.all)) {
  console.error('Uso: --delivery=<nombre> --reason="<motivo>" y --key=<dedup_key> o --all');
  process.exit(1);
}

const path = resultPath(args.delivery);
const result = await readJson(path);

if (args.all) {
  const keys = result.accepted.map(s => s.dedup_key);
  for (const key of keys) rejectAccepted(result, key, args.reason);
  result.discarded = { reason: args.reason, at: new Date().toISOString() };
  console.log(`🚫 ${keys.length} señal(es) descartadas en ${args.delivery}`);
} else if (rejectAccepted(result, args.key, args.reason)) {
  console.log(`🚫 Descartada ${args.key} en ${args.delivery}`);
} else {
  console.error(`No hay ninguna señal aceptada con dedup_key ${args.key} en ${args.delivery}`);
  process.exit(1);
}

await writeJson(path, result);

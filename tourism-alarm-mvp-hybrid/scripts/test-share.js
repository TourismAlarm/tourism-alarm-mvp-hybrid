#!/usr/bin/env node
// 🧪 El enlace al compartirlo y las páginas internas.

import { readFile, stat } from 'node:fs/promises';

let passed = 0;
let failed = 0;

function check(name, condition) {
  console.log(`  ${condition ? '✅' : '❌'} ${name}`);
  condition ? passed++ : failed++;
}

const HOST = 'tourism-alarm-mvp-hybrid.vercel.app';
const html = await readFile('index.html', 'utf-8');
const og = name => html.match(new RegExp(`property="og:${name}" content="([^"]+)"`))?.[1];

console.log('\n🧪 Enlace para compartir');
check('hay título y descripción', Boolean(og('title') && og('description')));
check('la imagen lleva la dirección completa', Boolean(og('image')?.startsWith(`https://${HOST}/`)));
const image = `public${new URL(og('image')).pathname}`;
check('la imagen existe y pesa menos de 300 KB', (await stat(image)).size < 300_000);

console.log('\n🧪 Páginas internas');
const { redirects } = JSON.parse(await readFile('vercel.json', 'utf-8'));
const hidden = path => redirects.some(rule =>
  new RegExp(`^${rule.source}$`).test(path) && rule.has.some(has => has.type === 'host' && has.value === HOST));
for (const path of ['/buzon', '/buzon.html', '/buzon/', '/revisar', '/revisar.html', '/data/buzon.json']) {
  check(`${path} no se abre en la web pública`, hidden(path));
}
for (const path of ['/', '/privacidad', '/aviso-legal', '/data/current.json', '/assets/compartir.jpg']) {
  check(`${path} sigue abierta`, !hidden(path));
}

console.log(`\n${failed === 0 ? '✅' : '❌'} ${passed} correctas, ${failed} fallidas\n`);
process.exit(failed === 0 ? 0 : 1);

#!/usr/bin/env node
// 🧪 Que los textos legales digan la verdad sobre lo que hace la web.
//
// Si alguien añade un servicio externo, una cookie o un almacenamiento local sin
// contarlo en privacidad.html, esto falla.

import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { cleanUrl, optedOut } from '../src/lib/visits.js';

let passed = 0;
let failed = 0;

function check(name, condition, detail = '') {
  console.log(`  ${condition ? '✅' : '❌'} ${name}${condition || !detail ? '' : ` — ${detail}`}`);
  condition ? passed++ : failed++;
}

const read = path => readFile(path, 'utf-8');
const [index, privacy, legal] = await Promise.all(['index.html', 'privacidad.html', 'aviso-legal.html'].map(read));

// El código del mapa público. La cola de revisión y el buzón van aparte.
const PRIVATE = ['review.js', 'buzon.js'];
const files = (await readdir('src', { recursive: true }))
  .map(file => file.replaceAll('\\', '/'))
  .filter(file => file.endsWith('.js') && !PRIVATE.includes(file));
const code = (await Promise.all(files.map(file => read(`src/${file}`)))).join('\n');

console.log('\n🧪 Textos legales');
// Servicios a los que se conecta el navegador → cómo se llaman en el texto.
const SERVICES = { 'tile.openstreetmap.org': 'OpenStreetMap', 'api.open-meteo.com': 'Open-Meteo' };
// Direcciones que solo se enlazan: no se conecta nadie si no hace clic.
const LINKS = ['www.openstreetmap.org', 'open-meteo.com', 'movilidad-opendata.mitma.es'];
const hosts = new Set([...code.matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map(match => match[1]));
const unknown = [...hosts].filter(host => !SERVICES[host] && !LINKS.includes(host));
check('no hay servicios externos sin explicar', unknown.length === 0, unknown.join(', '));
for (const [host, name] of Object.entries(SERVICES)) {
  check(`${name} está explicado`, hosts.has(host) && privacy.includes(name));
}
check('la cuenta de visitas está explicada', privacy.includes('Vercel Web Analytics'));
check('«no usamos cookies» es verdad', !/document\.cookie|localStorage|sessionStorage|indexedDB/.test(code));
check('«no pedimos tu ubicación» es verdad', !/geolocation/.test(code));

console.log('\n🧪 Enlaces');
const internal = [...`${index}${privacy}${legal}`.matchAll(/href="(\/[^"#]*)(#[^"]*)?"/g)];
for (const path of new Set(internal.map(match => match[1]).filter(path => !path.startsWith('/assets')))) {
  check(`${path} existe`, path === '/' || existsSync(`.${path}.html`));
}
check('#contacto existe', legal.includes('id="contacto"'));
const mails = text => [...new Set([...text.matchAll(/mailto:([^"]+)/g)].map(match => match[1]))];
check('hay un correo, y es el mismo en las dos páginas', mails(privacy + legal).length === 1 && mails(privacy).length === 1 && mails(legal).length === 1);
check('el mapa enlaza los tres', ['/privacidad', '/aviso-legal', '/aviso-legal#contacto'].every(path => index.includes(`href="${path}"`)));

console.log('\n🧪 Cuenta de visitas');
check('respeta Do Not Track', optedOut({ doNotTrack: '1' }));
check('respeta Global Privacy Control', optedOut({ globalPrivacyControl: true }));
check('si no se pide nada, cuenta', !optedOut({ doNotTrack: null }));
check('no envía lo que va detrás de ? o #', cleanUrl({ url: 'https://x.es/a?b=c#d' }).url === 'https://x.es/a');

console.log(`\n${failed === 0 ? '✅' : '❌'} ${passed} correctas, ${failed} fallidas\n`);
process.exit(failed === 0 ? 0 : 1);

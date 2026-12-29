// 👣 Cuenta de visitas, sin cookies (Vercel Web Analytics).
//
// Lo que se cuenta y lo que no está explicado en privacidad.html: si cambia
// algo aquí, hay que cambiarlo allí.

import { inject } from '@vercel/analytics';

/** Quien pide en su navegador que no le sigan no se cuenta. */
export function optedOut(nav = navigator) {
  return nav.globalPrivacyControl === true || nav.doNotTrack === '1';
}

/** Solo interesa la página: se quita lo que venga detrás de ? o #. */
export function cleanUrl(event) {
  return { ...event, url: event.url.split(/[?#]/)[0] };
}

export function countVisit() {
  // En local no existe el servicio, y contar las pruebas ensuciaría el total.
  if (!import.meta.env.PROD || ['localhost', '127.0.0.1'].includes(location.hostname)) return;
  if (optedOut()) return;
  inject({ mode: 'production', beforeSend: cleanUrl });
}

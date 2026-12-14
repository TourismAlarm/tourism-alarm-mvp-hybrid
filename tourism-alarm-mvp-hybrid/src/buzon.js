// 📥 Buzón de agentes — página interna de solo lectura.
//
// Enseña lo que han traído los agentes y qué ha hecho el sistema con ello.
// Lee /data/buzon.json, que genera scripts/inbox/build-index.js en cada build.
// No tiene login: no hay datos privados (todo sale de webs públicas), y no
// está enlazada desde el mapa ni se indexa.

import './buzon.css';

const el = id => document.getElementById(id);
const TZ = 'Europe/Madrid';

const METRIC = {
  event: 'Evento',
  traffic: 'Tráfico',
  beach_occupancy: 'Playa',
  occupancy: 'Ocupación'
};

const STATE = {
  ok: { label: 'ok', kind: 'good' },
  sin_datos: { label: 'sin datos', kind: 'muted' },
  fuera_de_temporada: { label: 'fuera de temporada', kind: 'muted' },
  error: { label: 'error', kind: 'bad' }
};

function escape(text) {
  return String(text ?? '').replace(/[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function formatTime(iso, withDay = true) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-ES', {
    timeZone: TZ,
    ...(withDay ? { weekday: 'short', day: 'numeric', month: 'short' } : {}),
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(iso));
}

function formatDay(day) {
  const text = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${day}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

function link(url, text) {
  const href = safeUrl(url);
  if (!href) return escape(text);
  return `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(text)}</a>`;
}

function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'enlace';
  }
}

function chip(text, kind = 'muted') {
  return `<span class="bz-chip bz-${kind}">${escape(text)}</span>`;
}

function signalRow(s, { showReasons = false } = {}) {
  const title = s.nombre || s.valor_original || '—';
  const value = s.valor !== null && s.valor !== undefined ? ` · ${Math.round(s.valor * 100)} %` : '';
  const impact = s.impacto
    ? chip(`impacto ${s.impacto}${s.impacto_recortado_de ? ` (pedía ${s.impacto_recortado_de})` : ''}`, s.impacto === 'alto' ? 'warn' : 'muted')
    : '';
  const reasons = showReasons && s.motivos?.length
    ? `<ul class="bz-reasons">${s.motivos.map(r => `<li>${escape(r)}</li>`).join('')}</ul>`
    : '';
  const evidence = s.evidencia
    ? `<details class="bz-evidence"><summary>Texto copiado de la fuente</summary><p>${escape(s.evidencia)}</p></details>`
    : '';

  return `
    <li class="bz-signal">
      <div class="bz-signal-head">
        <strong>${escape(s.municipio ?? '—')}</strong>
        ${chip(METRIC[s.metrica] || s.metrica || '?', 'info')}
        ${s.dia ? chip(s.dia, 'muted') : ''}
        ${impact}
      </div>
      <div class="bz-signal-body">${escape(title)}${escape(value)}${s.lugar ? ` <span class="bz-dim">· ${escape(s.lugar)}</span>` : ''}</div>
      <div class="bz-signal-meta">
        ${s.url ? link(s.url, host(s.url)) : ''}
        ${s.fuente ? `<span class="bz-dim">· ${escape(String(s.fuente).replace(/^grok:/, ''))}</span>` : ''}
      </div>
      ${evidence}
      ${reasons}
    </li>`;
}

function renderCards(data) {
  const last = data.entregas[0];
  const publishedCount = data.publicado.dias.reduce((n, d) => n + d.senales.length, 0);
  const onTime = last?.ejecucion
    ? new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })
      .format(new Date(last.ejecucion)) <= '07:10'
    : null;

  const cards = [
    {
      label: 'Última entrega',
      value: last ? formatTime(last.ejecucion) : 'ninguna',
      note: last ? (onTime ? 'antes de la revisión de las 07:10' : 'después de las 07:10: se revisa al día siguiente') : '',
      kind: last ? (onTime ? 'good' : 'warn') : 'bad'
    },
    {
      label: 'Aceptados / recibidos',
      value: last ? `${last.stats.accepted} / ${last.stats.received}` : '—',
      note: last?.descartada ? 'entrega descartada en la revisión' : (last && !last.valida ? 'formato inválido' : ''),
      kind: last && (last.descartada || !last.valida) ? 'bad' : 'good'
    },
    {
      label: 'En el mapa ahora',
      value: String(publishedCount),
      note: data.publicado.as_of ? `publicado ${formatTime(data.publicado.as_of)}` : 'solo modelo',
      kind: publishedCount ? 'good' : 'muted'
    }
  ];

  el('bz-cards').innerHTML = cards.map(c => `
    <div class="bz-card bz-card-${c.kind}">
      <div class="bz-card-label">${escape(c.label)}</div>
      <div class="bz-card-value">${escape(c.value)}</div>
      <div class="bz-card-note">${escape(c.note)}</div>
    </div>`).join('');
}

function renderPublished(data) {
  const days = data.publicado.dias.filter(d => d.senales.length);
  el('bz-published').innerHTML = days.length
    ? days.map(d => `
        <h3>${escape(formatDay(d.dia))} · ${d.senales.length}</h3>
        <ul class="bz-list">${d.senales.map(s => signalRow(s)).join('')}</ul>`).join('')
    : '<p class="bz-empty">Nada publicado: el mapa enseña solo el modelo.</p>';
}

function renderSources(data) {
  const recent = data.entregas.slice(0, 7);
  const ids = [...new Set([...data.fuentes.map(f => f.id), ...recent.flatMap(e => e.fuentes.map(f => f.fuente))])];
  const header = recent.map(e => `<th>${escape(formatTime(e.ejecucion).replace(/,? \d\d:\d\d$/, ''))}</th>`).join('');
  const rows = ids.map(id => {
    const config = data.fuentes.find(f => f.id === id);
    const cells = recent.map(e => {
      const entry = e.fuentes.find(f => f.fuente === id);
      if (!entry) return '<td><span class="bz-dot bz-none" title="no revisada">·</span></td>';
      const state = STATE[entry.estado] || { label: entry.estado, kind: 'muted' };
      return `<td><span class="bz-dot bz-${state.kind}" title="${escape(`${state.label}${entry.nota ? ` — ${entry.nota}` : ''}`)}">●</span></td>`;
    }).join('');
    const tag = config?.estado === 'por_confirmar' ? ' <span class="bz-dim">(por confirmar)</span>' : '';
    return `<tr><th class="bz-source-name">${escape(id)}${tag}</th>${cells}</tr>`;
  }).join('');

  el('bz-sources').innerHTML = recent.length
    ? `<div class="bz-table-wrap"><table class="bz-table"><thead><tr><th></th>${header}</tr></thead><tbody>${rows}</tbody></table></div>
       <p class="bz-legend">${chip('ok', 'good')} ${chip('sin datos / fuera de temporada', 'muted')} ${chip('error', 'bad')} · el detalle de cada fuente está en su entrega, más abajo</p>`
    : '<p class="bz-empty">Todavía no hay entregas.</p>';
}

function renderDeliveries(data) {
  el('bz-deliveries').innerHTML = data.entregas.length
    ? data.entregas.map((e, index) => {
        const status = !e.valida ? chip('formato inválido', 'bad')
          : e.descartada ? chip('descartada', 'bad')
          : chip(`${e.stats.accepted} aceptados`, 'good');
        const rejected = e.stats.rejected ? chip(`${e.stats.rejected} rechazados`, 'warn') : '';
        const sources = e.fuentes.map(f => {
          const state = STATE[f.estado] || { label: f.estado, kind: 'muted' };
          return `<li>${chip(state.label, state.kind)} <strong>${escape(f.fuente)}</strong>${f.nota ? `<p class="bz-note">${escape(f.nota)}</p>` : ''}</li>`;
        }).join('');

        return `
          <details class="bz-delivery" ${index === 0 ? 'open' : ''}>
            <summary>
              <span class="bz-delivery-time">${escape(formatTime(e.ejecucion))}</span>
              ${status} ${rejected}
            </summary>
            ${e.problemas.length ? `<ul class="bz-reasons">${e.problemas.map(p => `<li>${escape(p)}</li>`).join('')}</ul>` : ''}
            ${e.descartada ? `<p class="bz-alert">Descartada: ${escape(e.descartada.reason)}</p>` : ''}
            ${e.aceptadas.length ? `<h4>Aceptados</h4><ul class="bz-list">${e.aceptadas.map(s => signalRow(s)).join('')}</ul>` : ''}
            ${e.rechazadas.length ? `<h4>Rechazados</h4><ul class="bz-list">${e.rechazadas.map(s => signalRow(s, { showReasons: true })).join('')}</ul>` : ''}
            <h4>Fuentes revisadas</h4>
            <ul class="bz-sources-list">${sources}</ul>
            ${e.propuestas.length ? `<h4>Fuentes nuevas propuestas</h4><ul class="bz-sources-list">${e.propuestas.map(p => `<li>${link(p.url, p.url)}<p class="bz-note">${escape(p.que_publica || '')}${p.por_que ? ` — ${escape(p.por_que)}` : ''}</p></li>`).join('')}</ul>` : ''}
            ${e.notas ? `<h4>Notas del agente</h4><p class="bz-note">${escape(e.notas).replace(/ \| /g, '<br>')}</p>` : ''}
            <p class="bz-dim bz-small">Procesada ${escape(formatTime(e.procesada))} · ${escape(e.nombre)}</p>
          </details>`;
      }).join('')
    : '<p class="bz-empty">Todavía no hay entregas.</p>';
}

async function main() {
  try {
    const response = await fetch(`/data/buzon.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    el('bz-sub').textContent = `Actualizado ${formatTime(data.generado)} · ${data.entregas.length} entregas guardadas`;
    renderCards(data);
    renderPublished(data);
    renderSources(data);
    renderDeliveries(data);
  } catch (error) {
    el('bz-sub').textContent = `No se pudo cargar el buzón (${error.message}).`;
  }
}

main();

# 🚨 Tourism Alarm Catalunya

**¿Cuánta gente hay hoy y mañana en cada municipio de Catalunya, y a qué playa
conviene ir?** Eso es lo único que responde la aplicación. Se abre, se mira, se
decide.

## Qué muestra

- **Hoy / Mañana**: dos pestañas, horizonte de 48 horas. Nada más.
- **Coropleta de los 947 municipios**, coloreada por la afluencia prevista de
  ese día.
- **🏖️ Mejores playas**: los municipios costeros ordenados por buen tiempo y
  poca gente. Es la respuesta directa a "¿a qué playa voy?".
- **Con más afluencia**: dónde no ir ese día.
- **Buscador de municipio**: son 947 y por el mapa solo se llega a los que se
  ven. Es la vía para "¿cómo está mi pueblo hoy?" — se escribe el nombre (sin
  importar acentos) y el mapa se sitúa encima con su ficha abierta.
- **Ficha por municipio**: previsión meteorológica, afluencia prevista y de qué
  se compone.

### En el móvil

La pregunta se hace desde el teléfono, así que el panel es una hoja inferior
con dos posiciones: replegada deja el mapa a la vista y ya muestra el día y el
ranking de playas; el asa la despliega para leerla entera. Al elegir un
municipio —del ranking o del buscador— se repliega sola y el mapa hace zoom
sobre él.

## Arranque rápido

```bash
npm install
npm run dev        # http://localhost:5173
```

Los datos (`public/data/current.json`) están versionados: la aplicación
funciona sin ejecutar ningún script previo. La previsión meteorológica se pide
desde el navegador al abrir la página.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Genera datos → verifica → promueve respaldo → compila |
| `npm run data:build` | Regenera `public/data/current.json` desde los CSV del IDESCAT |
| `npm run data:verify` | Comprueba cobertura, costa y coherencia (`npm run test:data`) |
| `npm run data:mobility -- --cache=RUTA` | Resume las noches de los móviles (baja ~1,5 GB la primera vez; a mano, no en cada build) |
| `npm run data:official` | Descarga ocupación del INE y población del IDESCAT |
| `npm run data:probe` | Sondea las fuentes oficiales y guarda sus respuestas |
| `npm run data:promote` | Copia `current.json` a `last-good.json` |
| `npm test` | Todas las pruebas (INE, señales, publicación, datos) |
| `npm run collect:check` | Comprueba credenciales y permisos de Supabase |
| `npm run collect` | Lanza los recolectores |
| `npm run publish` | Publica en el snapshot lo que hayas aprobado |
| `npm run inbox:sync` / `inbox:apply` | Buzón de Grok Bot (ver más abajo) |

## Qué es dato y qué es estimación

Esto importa: la aplicación mezcla una base estadística sólida con capas
modeladas, y conviene saber cuál es cuál.

| Capa | Origen | Solidez |
| --- | --- | --- |
| **Capacidad turística** por municipio | IDESCAT: plazas hoteleras (t6031), camping (t6036) y turismo rural (t6039) | 🟢 Dato oficial, 947/947 municipios |
| **Ocupación** por municipio | INE, Encuesta de Ocupación: grado de ocupación por puntos turísticos (75198 hoteles, 75196 campings, 75193 apartamentos) | 🟢 Medición oficial, ~30 municipios |
| **Ocupación** por marca turística | INE, las mismas encuestas por zonas turísticas (2013, 2049, 2005, 2022) | 🟢 Medición oficial, 9/9 marcas |
| **Población** por municipio | IDESCAT, padró municipal d'habitants | 🟢 Dato oficial, 947/947 |
| **Visitantes que duermen en la zona** | Ministerio de Transportes, pernoctaciones por telefonía móvil (593 noches, 2022-2025). Basado en datos abiertos MITMA | 🟡 Medición de años anteriores, usada como patrón; 221 zonas, 750 municipios |
| **Viviendas no principales** | IDESCAT, censo de 2021 | 🟢 Dato oficial |
| **Geometría, comarca, superficie** | ICGC/IDESCAT (TopoJSON) | 🟢 Dato oficial |
| **Municipios costeros** | Deducido de la topología (ver abajo) | 🟢 70 municipios, verificado |
| **Meteorología de hoy y mañana** | Open-Meteo, en vivo desde el navegador | 🟢 Previsión real |
| **Día de la semana y festivos** | Modelo propio; festivos de Catalunya con Pascua calculada | 🟡 Modelo documentado |
| **Turismo de día (excursionistas)** | Modelo propio por distancia a núcleos urbanos | 🟠 Estimación |

### La ocupación es una medición, no un proxy

Hasta hace poco la ocupación se **deducía**: se cogían las pernoctaciones
mensuales del IDESCAT, se normalizaban contra el mes punta de cada marca y se
multiplicaban por 0,85. Funcionaba, pero la forma de la curva dependía de que
las pernoctaciones se movieran igual que la ocupación, y ese 0,85 era una
constante puesta a mano.

El INE publica el **grado de ocupación medido** cada mes, y ahora es eso lo que
usa el mapa.

#### Ojo: el grado de ocupación solo cuenta lo abierto

Es la trampa de esta estadística. El INE mide la ocupación **sobre los
establecimientos abiertos ese mes**. En enero, Salou tiene casi toda su planta
hotelera cerrada y el INE dice 24,7%: no significa que Salou esté a un cuarto,
sino que los pocos hoteles que abren lo están. Usar esa cifra tal cual ponía a
Salou al 91% en enero.

La corrección la publica el propio INE, en la misma tabla: *Número de plazas
estimadas* es la capacidad abierta de cada mes.

```
afluencia(mes) = ocupación(mes) × plazas abiertas(mes) / plazas del mes punta
```

Los dos términos son medición del INE; no se añade ninguna constante. En
`data/official/occupancy.json` se guardan también los dos por separado
(`brands_raw`, `municipalities_raw`) para poder revisar la corrección sin
volver a descargar nada.

Cada municipio recibe su curva por este orden:

1. **La suya**, si el INE lo trata como punto turístico. Son los destinos que
   más importan: Salou, Lloret de Mar, Barcelona, Sitges, Cambrils, Blanes,
   Roses, Castell-Platja d'Aro, Sant Pere Pescador, Torroella de Montgrí,
   Malgrat de Mar, Castelldefels, Girona, Tarragona, Vielha e Mijaran…
2. **La de su marca turística**, mezclando hotel, camping y turismo rural
   según las plazas que ese municipio tiene de cada tipo. Un pueblo de
   campings deja de seguir la ocupación de los hoteles.
3. La estacionalidad de las pernoctaciones, solo como respaldo si el fichero
   de datos oficiales no está descargado.

La ficha de cada municipio dice cuál de los tres le ha tocado.

Los datos viven en `data/official/occupancy.json`, versionado, y los refresca
el workflow **Datos oficiales** (`npm run data:official`). El mapa no depende
de que el INE responda en cada despliegue.

### La limitación importante

El IDESCAT solo publica **plazas de alojamiento**, es decir, turismo que
pernocta. Para "¿a qué playa voy hoy?" eso se queda corto: Montgat o
Castelldefels apenas tienen hoteles y un sábado de agosto están llenas de gente
que va y vuelve desde Barcelona en el mismo día.

Si solo mirásemos plazas hoteleras, esas playas saldrían como vacías, que es
justo lo contrario de la realidad. Por eso hay una capa de **turismo de día**
estimada a partir de la distancia a los grandes núcleos urbanos. Es un modelo,
no una medición, y la ficha de cada municipio muestra las dos cifras por
separado para que se vea qué parte es qué:

```
Se quedan a dormir 87% · playa de ida y vuelta 21%
```

### Lo que sigue sin poder medirse

- **Afluencia de playa en tiempo real.** Salou y Lloret de Mar tienen sensores
  y publican la ocupación de sus playas en sus propias webs, pero ninguno
  ofrece una API abierta. El canal de datos abiertos del AMB tiene el campo
  `ocupacio` para 45 playas metropolitanas y lo devuelve
  `SENSE_INFORMACIO` en todas: existe el hueco, no el dato.
- **Turistas por municipio a partir de móviles.** El INE los publica
  (tablas 52048 y 53464), pero la API responde *«No puede mostrarse por
  restricciones de volumen»* y el filtro por municipio no está disponible en
  esas tablas. Es la vía más prometedora para medir el turismo de día; hoy
  requiere descargar el fichero completo a mano.

Mientras tanto el turismo de día sigue siendo un modelo, y se muestra por
separado en la ficha para que se vea qué parte es medición y qué parte no.

La **población** ya no falta: entra del padró municipal del IDESCAT y la ficha
enseña plazas por habitante, el indicador estándar de presión turística. También
sirve para saber cuánto fiarse de la curva de una marca (ver «peso turístico»).

## Cómo se calcula la afluencia

```
afluencia = máx( alojamientos , móviles , turismo de día )
```

**Turismo que pernocta** — cómo de llenos están los alojamientos:

```
ocupación(día) = ocupación del mes (INE)  ×  factor de calendario
afluencia      = ocupación(día)  ×  peso turístico (0-1)
```

El **peso turístico** vale 1 en cualquier destino y solo rebaja donde el turismo
apenas cuenta:

- **Pocas plazas.** Un pueblo con 15 plazas al 60% no está lleno de gente. El
  peso sale de las plazas y de las plazas por km² (`capacityIndex`).
- **Curva prestada de la marca.** Si el INE no publica el municipio, se usa la
  curva de su marca, que describe a los destinos y no a Sabadell. Cuenta entera
  desde 0,10 plazas por habitante o 150 por km², y proporcionalmente por debajo.
- **Interior de una marca de costa.** Esa curva la marcan los hoteles de playa;
  a Vallromanes se le aplica al 60%.

Estos umbrales están **elegidos a mano**, no medidos. Cuando haya datos diarios
reales hay que contrastarlos.

**Móviles** — la gente que duerme allí sin vivir allí, también en segundas
residencias, que no salen en ninguna estadística de alojamiento:

```
llenado(tipo de día) = (visitantes − noche tranquila) / (noche punta − noche tranquila)
afluencia            = llenado  ×  0,85  ×  peso del municipio (0-1)
```

- **No es en directo.** Es lo que pasó otros años ese tipo de día: laborable, fin
  de semana o puente de cada mes, y día a día en Navidad (20 dic - 8 ene) y Semana
  Santa. Ver `src/lib/mobility.js`.
- **Ojo con las fechas:** el fichero de un día trae la noche con la que empieza.
  El del sábado es la noche del viernes.
- **Los pueblos pequeños vienen agrupados.** Los visitantes de la zona se reparten
  según las plazas y las viviendas no principales de cada uno (3 personas por
  vivienda, elegido a mano; incluye viviendas vacías).
- **El peso** es entero desde 0,5 visitantes por vecino y 1.000 visitantes en
  noche punta. También elegido a mano.
- Probablemente no recoge bien a los turistas extranjeros. Por eso no sustituye
  al INE: manda la mayor de las dos cifras.

Contraste con fechas no usadas para aprender, en las zonas más turísticas (error
medio, en puntos sobre la noche punta de cada zona): Navidad 2024-25, 8 frente a
16 con solo el INE; enero-junio de 2025, 6 frente a 19.

El factor del día se frena al acercarse al lleno (`applyDayFactor`), así que una
previsión nunca llega a prometer el 100%.

**Curva estacional**: los valores mensuales de pernoctaciones se anclan a
mediados de mes y se interpolan de forma continua, cerrando el círculo entre
diciembre y enero. Por eso Val d'Aran alcanza su máximo en enero y febrero
(esquí) mientras la Costa Daurada lo hace en agosto.

**Factor de calendario**: pesos por día de la semana normalizados para que la
media semanal sea exactamente 1 (no infla ni desinfla la ocupación anual del
IDESCAT), más los festivos de Catalunya. La Pascua se calcula con el algoritmo
de Meeus en vez de escribirse a mano, así que el calendario no caduca.

**Factor meteorológico**: un día de sol y 28° llena las playas; uno de lluvia y
viento las vacía. Sale de la previsión diaria de Open-Meteo y solo afecta al
**turismo de día**: quien ya tiene hotel no lo anula porque llueva, y el frío no
vacía una estación de esquí.

**Turismo de día**: decae exponencialmente con la distancia a Barcelona
(dominante), Tarragona-Reus y Girona, y se modula con la misma estacionalidad y
el mismo tiempo. En enero nadie va a la playa aunque viva al lado.

### Niveles

| Nivel | Rango | Color |
| --- | --- | --- |
| Crítica | > 80 % | 🔴 `#c0272d` |
| Alta | 60-80 % | 🟠 `#f2874a` |
| Media | 40-60 % | 🟡 `#f7d060` |
| Moderada | 20-40 % | 🟢 `#b9dc9a` |
| Baja | < 20 % | ⚪ `#e6f0e2` |

La mayor parte de Catalunya sale en el nivel más bajo, y es correcto: la
capacidad turística está muy concentrada en el litoral y en el Pirineo.

## Detección de municipios costeros

No hay ningún campo "es costero" en el TopoJSON, así que se deduce en dos pasos
(`scripts/lib/coastline.js`):

1. Un arco que pertenece a **un solo** municipio es frontera exterior de
   Catalunya. Los compartidos por dos son fronteras interiores.
2. De esas fronteras exteriores, la costa es la **envolvente oriental** del
   territorio. La frontera francesa se descarta porque queda al norte de
   Portbou (42,44 N), el punto costero más septentrional.

La distancia se mide **punto a segmento**, no punto a vértice: es lo que hace
que Cambrils cuente como costero, porque su litoral queda retranqueado respecto
al saliente de Salou y el vértice más cercano está a 7 km.

Resultado: **70 municipios costeros**, sin falsos positivos ni ausencias.
`npm run data:verify` lo comprueba en cada build.

## Estructura

```
src/
  main.js                  arranque, panel, pestañas hoy/mañana, buscador
  lib/pressure.js          fórmula de intensidad (la comparten build y navegador)
  lib/calendar.js          festivos de Catalunya y día de la semana
  data/fetchData.js        carga con respaldo y validación de formato
  data/weather.js          cliente de Open-Meteo y derivadas
  map/municipalityLayer.js coropleta Leaflet
  lib/signals.js           cómo un dato real corrige una estimación
  review.js                lógica de la página de revisión
  style.css                estilos
openclaw/tourism-alarm/    skill lista para OpenClaw (SKILL.md + .ps1)
revisar.html               página privada de revisión (login Supabase)
scripts/
  official/fetch.js        descarga ocupación del INE y población del IDESCAT
  official/probe.js        sondeo de fuentes: guarda lo que devuelven de verdad
  lib/ine.js               lectores de la API Tempus3 del INE
  collect/lib.js           marco de recolectores
  collect/run-all.js       orquestador que llama el cron
  collect/check.js         comprobación de conexión
  collect/template.js      plantilla para una fuente nueva
  publish-snapshot.js      aprobadas → snapshot
  build-map-data.js        genera public/data/current.json
  verify-map-data.js       valida cobertura, costa y coherencia
  promote-fallback.js      current.json → last-good.json
  lib/comarques.js         comarcas, provincias y marcas turísticas
  lib/idescat-csv.js       lectores de los CSV del IDESCAT
  lib/coastline.js         detección de municipios costeros
public/
  data/current.json        datos que consume el mapa (versionados)
  data/last-good.json      última versión que pasó la verificación
  geojson/cat-municipis.json  geometría de los 947 municipios
```

### Sobre los códigos de municipio

El TopoJSON guarda el código IDESCAT como número, así que los municipios de la
provincia de Barcelona pierden el cero inicial (`080193` → `80193`). Todo el
código normaliza los identificadores con `normalizeId()` antes de cruzarlos;
saltarse ese paso deja el mapa sin colorear.

## Señales: cómo un dato real corrige una estimación

El mapa parte de una base estimada. Cuando un agente trae una medición de
verdad, esa señal la corrige — pero sin que se pierda de vista qué parte es
medición y qué parte sigue siendo modelo.

**Reglas** (`src/lib/signals.js`, 26 pruebas en `npm run test:signals`):

1. Una ocupación **medida sustituye a la ocupación estimada**, no a la
   intensidad final. Así la fórmula sigue aplicando densidad y volumen igual
   para todos y las cifras siguen siendo comparables.
2. Una medición **envejece**. La de esta mañana manda del todo; a partir de
   6 h se va mezclando con la base, y a las 48 h conserva un peso mínimo. Una
   medición de anteayer sobre hoy no es una medición, es un pronóstico.
3. Los **eventos suman**, no sustituyen, y con tope (+0,35 como mucho entre
   todos). Un concierto se añade a lo que ya hubiera.
4. **Prioridad**: medido > derivado > estimado. A igual método, gana el más
   reciente.
5. Cada resultado dice de qué está hecho: 🟢 Medido, 🟡 Mixto, ⚪ Estimado, con
   enlace a la fuente.

### Lleno frente a "lo normal"

El color del mapa mide **cómo de lleno está**. Si un agente mide que Salou está
al 30% cuando el modelo esperaba 74%, el municipio pasa a pintarse al 30%.

"Está más vacío de lo normal" es una pregunta distinta, y se responde aparte,
en la ficha:

```
Ocupación medida 30% · por debajo de lo normal (el modelo esperaba 74%)
🟢 Medido — ajuntament-salou
```

Los **eventos** se suman después del peso turístico: a una feria se va también
donde no hay hoteles.

### Por qué se cambió la escala

Hasta diciembre de 2026 el número mezclaba cuánta planta turística hay con
cuánta se llena. Con 37.000 plazas, Salou salía al 59% en enero con solo un 4%
de ocupación, y la ficha lo presentaba como dato del IDESCAT. La capacidad
sigue en la ficha, pero ya no infla el porcentaje.

Límites que quedan:

- El INE publica la **media del mes**. Las vacaciones de Navidad dentro de
  diciembre solo se ven donde hay datos de móviles; en Barcelona, por ejemplo,
  la cifra puede quedarse corta.
- Un municipio sin dato propio hereda la curva de su marca, aunque su
  temporada sea otra.

## Páginas internas y enlace para compartir

- `/buzon` y `/revisar` no se abren en la web pública. `vercel.json` manda
  `/revisar` al mapa y `/buzon` a la dirección protegida, que pide la cuenta de
  Vercel: `https://tourism-alarm-mvp-hybrid-git-main-jordis-projects-efb2ace7.vercel.app/buzon`.
  Si la web cambia de dominio, hay que añadirlo a esas reglas (y a las
  etiquetas `og:` de `index.html`).
- Al compartir el enlace sale `public/assets/compartir.jpg` (1200×630). Es un mapa
  de ejemplo fijo, no cambia cada día.

## Privacidad y visitas

- `privacidad.html` y `aviso-legal.html` son los textos públicos; el contacto está
  en `/aviso-legal#contacto`. `npm run test:legal` falla si el mapa se conecta a un
  servicio que no esté explicado ahí, o si empieza a usar cookies.
- Las visitas se cuentan con Vercel Web Analytics, sin cookies
  (`src/lib/visits.js`). **Hay que activarlo en el proyecto de Vercel**; hasta
  entonces no cuenta nada.
- El responsable figura solo con el correo de contacto, sin nombre (decisión del 29-12-2026).

## Base de datos (Supabase)

Los agentes escriben en Supabase; **el mapa público no la lee nunca** — lee el
snapshot estático. Por eso no hay ningún acceso anónimo: todas las tablas son
solo para el usuario autenticado.

| Tabla | Para qué |
| --- | --- |
| `sources` | Fuentes registradas y su solidez (`measured`/`derived`/`estimated`) |
| `signals` | Cola de señales con procedencia y estado `pending`/`approved`/`rejected` |
| `agent_runs` | Ejecuciones de agentes: alimenta el "ver a los agentes trabajar" |
| `run_requests` | Buzón para el botón "Lanzar ahora" de la página privada |

La regla "sin procedencia no hay señal" está impuesta **en el esquema**, no por
convenio:

```sql
constraint signals_need_provenance
  check (method = 'derived' or source_url is not null)
```

La base de datos rechaza una cifra medida sin enlace a su fuente, un valor
fuera de 0..1, un `method` inventado o un duplicado. No depende de que ningún
agente se porte bien.

`signals.baseline_value` guarda lo que predecía el modelo cuando llegó la
señal. Acumulado, es lo que permitirá recalibrar las capas estimadas con datos
reales en vez de con suposiciones.

## Recolección de datos con agentes

Los agentes corren en el ordenador de casa (OpenClaw), no en CI: desde una IP
doméstica los portales bloquean mucho menos, y así hay control manual.

```
agente (PC) → recoge con su fuente → Supabase: estado "pendiente"
                                          ↓
                    página privada /revisar.html: dato + enlace a la fuente
                                          ↓
                                  apruebas / rechazas
                                          ↓
              publish-snapshot.js → current.json → mapa público (estático)
```

### Puesta en marcha

```bash
cp .env.example .env          # y rellena SUPABASE_SERVICE_KEY
npm run collect:check         # comprueba credenciales, tablas y permisos
npm run collect               # lanza los recolectores
npm run publish               # lo aprobado pasa al snapshot
```

Para entrar en `/revisar.html` hace falta un usuario: Supabase → Authentication
→ Add user.

### Escribir un recolector

Copia `scripts/collect/template.js` con otro nombre en el mismo directorio;
`run-all.js` lo encuentra solo. Tiene que exportar `SOURCE_ID` y `collect()`, y
el `SOURCE_ID` debe existir en la tabla `sources`.

**Los recolectores son scripts, no turnos del LLM.** Para APIs y páginas
estáticas sale más barato, rápido y controlable. Si un LLM interviene, es solo
para normalizar texto que ya existe ("Festa Major, 12-15 agost" → fechas
estructuradas), nunca para producir un número que la fuente no diga.

### Disparo manual

La página de revisión y los agentes no pueden hablarse directamente (una está
en Vercel, los otros en casa). El botón "Lanzar ahora" deja una fila en
`run_requests`; el cron la recoge en su siguiente pasada y la marca como
atendida.

### Integración con OpenClaw

En `openclaw/tourism-alarm/` hay una skill lista: `SKILL.md` con las
instrucciones y la entrada de `cron/jobs.json`, más `run-collectors.ps1`.

A diferencia del patrón habitual de este sistema, la credencial **no va dentro
del script**: es la `service_role` de Supabase, que salta todas las políticas
de seguridad, así que vive en `.env` (ignorado por git) y no en un fichero que
pueda acabar publicado.

## Buzón de Grok Bot: agentes que navegan, revisión automática

Hay datos que solo están en webs sin API (los sensores de las playas de
Salou, el semáforo de Barcelona, las agendas municipales) o en X. Para eso
hay un agente que navega como una persona, Grok Bot, y una tarea diaria de
Claude que revisa lo que trae. No hay revisión manual: la sustituyen reglas
en código y una comprobación contra la fuente.

```
Grok Bot (06:30) → fichero en la rama grok-inbox
                          ↓
Claude, tarea programada (07:45)
  1. npm run inbox:sync     valida: fuente declarada, dominio, fechas,
                            y que el valor salga del texto copiado
  2. abre una muestra de enlaces y descarta lo que no cuadre
  3. npm run inbox:apply    señales aceptadas → current.json
  4. npm test → push a main → Vercel publica → correo con el resumen
```

- **El agente no calcula.** Copia el valor tal como sale ("Ocupació alta",
  "82 %") y `scripts/inbox/lib.js` lo convierte siempre igual. Si la
  evidencia copiada no contiene ese valor, se rechaza.
- **Solo fuentes declaradas** en `agents/grok-bot/fuentes.json`, con sus
  dominios. Grok puede proponer fuentes nuevas, pero entran por PR.
- **X nunca da ocupaciones.** Solo eventos o tráfico, con impacto limitado.
- **Las entregas nunca tocan main**: van a la rama `grok-inbox`, que Vercel
  no despliega.

| Fichero | Para qué |
| --- | --- |
| `agents/grok-bot/INSTRUCCIONES.md` | Lo que se le pega a Grok Bot, y cómo prepararle la cuenta |
| `agents/grok-bot/fuentes.json` | Fuentes permitidas, dominios, métricas y temporada |
| `agents/grok-bot/ejemplo-entrega.json` | Una entrega de ejemplo |
| `agents/rutinas/opus-diario.md` | Prompt y configuración de la tarea diaria de Claude |
| `scripts/inbox/` | Validación (`lib.js`), sincronización, descarte y publicación |
| `data/signals/inbox/` | Resultado de cada entrega: aceptadas y rechazadas con motivo |
| `buzon.html` → **/buzon** | Página interna para revisarlo todo cada día: entregas, aceptados, rechazados, fuentes y lo publicado. La genera `npm run inbox:index` en cada build |

| Comando | Qué hace |
| --- | --- |
| `npm run inbox:sync` | Trae las entregas nuevas de `grok-inbox` y las valida |
| `npm run inbox:reject -- --delivery=<n> --key=<k> --reason="…"` | Descarta una señal tras comprobarla |
| `npm run inbox:apply` | Lleva las aceptadas de hoy y mañana al mapa |
| `npm run test:inbox` | Pruebas del buzón |

`build-map-data.js` conserva las señales del `current.json` anterior: antes
las vaciaba, y como Vercel lo ejecuta en cada build, cualquier señal publicada
desaparecía en el siguiente despliegue.

## Por qué los agentes de `agents/` no alimentan el mapa

`agents/daily-occupation-agent.js` le pide a Gemini que **estime** la ocupación
de cada zona. El modelo no tiene datos: se inventa la cifra y le añade una
justificación que suena creíble. En `data/daily-snapshots/latest.json` quedó
así:

```json
"occupation_percentage": 25,
"weather_impact": 0,
"reasoning": "Es noviembre, temporada baja... el clima no tiene impacto significativo."
```

Ese 25% no salió de ninguna parte, y `weather_impact: 0` porque no consultó
ningún parte meteorológico. Es el mismo mecanismo que llenó el mapa de
municipios inventados.

Esos scripts se conservan como referencia histórica, pero no tocan
`public/data/current.json`. La cola de señales existe precisamente para que eso
no pueda repetirse.

## Siguiente paso

Cuando haya semanas de mediciones acumuladas, `signals.baseline_value` permite
comparar lo que predijo el modelo con lo que pasó de verdad, y sustituir las
capas estimadas —el factor de calendario y el turismo de día— por datos.

## Licencia

MIT

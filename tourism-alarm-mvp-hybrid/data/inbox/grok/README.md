# Entregas de Grok Bot

Aquí deja Grok Bot un fichero por ejecución: `AAAA-MM-DD-HHMM.json` (hora de Madrid).

- Esta rama (`grok-inbox`) es solo para entregas. Nunca se fusiona con `main` y Vercel no la despliega.
- Instrucciones y formato: `agents/grok-bot/INSTRUCCIONES.md` en `main`.
- Cada mañana la tarea de Claude lee las entregas nuevas con `npm run inbox:sync`.

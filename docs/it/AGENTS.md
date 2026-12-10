[English](../en/AGENTS.md) · [Italiano](AGENTS.md)

# La pagina del coding agent

Nell'app, in «Agente», scegli cosa mostrare. «Automatico» segue Claude Code o Codex, quello usato più di recente.

| | contesto | limiti 5 ore / settimana | sessioni | avviso «ti aspetta» |
|---|---|---|---|---|
| Claude Code | sì | sì (dall'app desktop di Claude) | sì | sì |
| Codex | sì | sì | sì | no |
| Altro | se fornito | se forniti | se fornite | se il comando segnala `waiting` |

Codex è letto dai suoi file `rollout-*.jsonl`; è provato solo con file di esempio.

## Altro agente

Un comando (programma e argomenti, senza shell) che stampa un oggetto JSON. Viene eseguito al massimo ogni 5 secondi, con 5 secondi di tempo. Tutte le parti sono facoltative.

```json
{
  "state":    { "tokens": 42000, "window": 200000, "title": "nome della chat", "model": "modello" },
  "plan":     { "fiveHour": 12, "weekly": 3, "resetInSec": 5400, "ageSec": 0 },
  "sessions": [ { "name": "refactor", "dir": "api", "status": "busy", "sinceSec": 40 } ]
}
```

`status`: `busy`, `idle` oppure `waiting`. `fiveHour` e `weekly` sono percentuali.

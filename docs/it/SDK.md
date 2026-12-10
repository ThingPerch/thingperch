[English](../en/SDK.md) · [Italiano](SDK.md)

# Estensioni di ThingPerch

Un'estensione aggiunge una pagina al dispositivo e, se serve, la collega a programmi del computer.

## Struttura

```
~/.config/thingperch/extensions/<id>/     id: lettere minuscole, numeri e trattini
  extension.json
  page.html
  ...                                   i tuoi script
```

Per provare l'esempio: `cp -r examples/esempio ~/.config/thingperch/extensions/`, poi ricarica l'app e attiva la pagina.

## extension.json

```json
{
  "name": "Esempio",
  "description": "una riga mostrata nell'app",
  "data":    { "command": ["sh", "data.sh"], "every": 5 },
  "actions": { "files": ["xdg-open", "."] }
}
```

- `data` (facoltativo): comando eseguito al massimo ogni `every` secondi, solo mentre la pagina è visibile. Se stampa JSON la pagina riceve un oggetto, altrimenti il testo. Limiti: 5 secondi, 64 KB.
- `actions` (facoltativo): comandi che la pagina può chiedere di eseguire, per nome. La pagina non può passare argomenti.
- I comandi sono elenchi `["programma", "argomento", ...]`, senza shell, eseguiti nella cartella dell'estensione.

## page.html

Schermo 480×800; gli ultimi 36 px in basso sono dei pallini di navigazione. HTML, CSS e JavaScript nello stesso file, immagini e font come `data:`.

```js
thingperch.onData(data => { /* aggiorna la pagina */ });
thingperch.action('files');
```

La manopola continua a cambiare pagina.

## Sicurezza

- La pagina gira in un riquadro isolato e **non può usare la rete** né le altre funzioni di ThingPerch: parla solo tramite `thingperch`.
- I comandi invece girano sul computer **con il tuo utente**, senza isolamento. Installa solo estensioni di cui ti fidi.
- Un'estensione non fa nulla finché non attivi la sua pagina: l'app mostra i comandi e chiede conferma.
- L'anteprima nell'app non mostra le estensioni.

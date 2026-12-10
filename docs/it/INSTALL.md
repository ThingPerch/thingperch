[English](../en/INSTALL.md) · [Italiano](INSTALL.md)

# Installare ThingPerch

ThingPerch è software alpha. Sostituisce il software dello Spotify Car Thing con uno proprio e mostra pagine servite dal tuo computer. Leggi questa guida una volta prima di flashare qualsiasi cosa.

## Cosa serve

- Uno **Spotify Car Thing** e un cavo USB. Il firmware originale di Spotify viene sostituito con il flash. Questa guida non spiega come tornare indietro: se vuoi questa possibilità, fai prima una copia del firmware originale (vedi [yocto-superbird](https://github.com/JoeyEamigh/yocto-superbird) e i suoi strumenti).
- Un **computer Linux**. Provato solo su Zorin/Ubuntu con GNOME 46 su X11; altri sistemi possono richiedere modifiche.
- Per compilare il firmware: `docker`, [`kas-container`](https://kas.readthedocs.io), [`just`](https://just.systems) e [`flashthing-cli`](https://crates.io/crates/flashthing-cli), più molto spazio su disco (decine di GB) e tempo nella prima compilazione.

## 1. Installare la parte sul computer

```sh
git clone https://github.com/ThingPerch/thingperch.git
cd thingperch
./install.sh
```

Lo script controlla cosa serve: Node.js 18 o più recente, `ssh`, `ssh-keygen`, `ping` e systemd sono indispensabili; `wpctl`, `busctl`, `jq` e `gh` spengono solo una funzione se mancano, e ti dice quale. Installa due servizi utente (senza root), `thingperch-server` e `thingperch-link`, e un lanciatore chiamato **ThingPerch**.

L'app delle impostazioni si apre in una finestra propria dal lanciatore, oppure su `http://localhost:28751/`. L'emulatore, una copia dello schermo del dispositivo che puoi provare senza il dispositivo, è su `http://localhost:28751/emulator`.

## 2. Compilare il firmware

```sh
cd image
YOCTO_LOWMEM=1 just build
scripts/check-units.sh
```

La prima compilazione scarica e costruisce un intero sistema Linux. `check-units.sh` verifica che il servizio SSH possa partire: deve scrivere "no ordering cycle". Per ora non ci sono immagini già pronte.

## 3. Permettere il flash via USB (una volta)

```sh
flashthing-cli --setup
```

Installa le regole USB per lo strumento di flash e può chiedere i diritti di amministratore. Poi stacca e riattacca il dispositivo.

## 4. Primo flash

1. Stacca il dispositivo.
2. Tieni premuti i tasti **1 e 4** e collega il cavo.
3. Controlla che il computer lo veda: `lsusb | grep 1b8e:c003`.
4. Dalla cartella `image` lancia `just flash-burn` (circa 4 minuti, non toccare il cavo).
5. Stacca il cavo e ricollegalo **senza premere nessun tasto**.

Il dispositivo mostra l'interfaccia di ThingPerch, oppure "PC non collegato" finché il computer non apre il tunnel, che di solito richiede meno di un minuto.

## 5. Abbinamento

Il primo computer che si collega si abbina da solo. Da quel momento solo quel computer raggiunge il dispositivo: altre chiavi e password vengono rifiutate. Per abbinare un altro computer, accendi il dispositivo **tenendo premuta la manopola** per qualche secondo: l'abbinamento si azzera e il primo computer che si collega si abbina.

Se il collegamento non parte, guarda cosa dice: `journalctl --user -u thingperch-link --since "-5min"`. Distingue un dispositivo che sta ancora avviandosi, uno abbinato a un altro computer e uno la cui identità è cambiata.

## 6. Uso quotidiano

- **App delle impostazioni:** scegli le pagine e il loro ordine, imposta app rapide, chiavi di Spotify e assistente di programmazione. Le modifiche compaiono subito sul dispositivo.
- **Impostazioni sul dispositivo:** premi **M** per luminosità, lingua, aggiornamento del firmware, abbinamento e informazioni.
- **Comandi:** la manopola cambia pagina; i tasti 1 e 2 sono il volume del computer; 3, 4 e la pressione della manopola fanno le azioni principali della pagina; il tasto indietro chiude ciò che è aperto.
- **La ricerca su Spotify** richiede Spotify Premium e un Client ID e un Client Secret da [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard). Imposta nella tua app Spotify l'indirizzo di reindirizzamento mostrato nell'app (`http://127.0.0.1:28751/spotify/callback`).
- **Claude Code:** nell'app, in Agente, premi **Collega** per registrarne gli eventi. Si salvano solo nomi e numeri, mai il testo delle conversazioni. Vedi [la pagina del coding agent](AGENTS.md).
- **Lingua:** inglese o italiano, dal selettore nell'app delle impostazioni o dalle Impostazioni sul dispositivo.

## 7. Aggiornare il firmware

Dopo aver scaricato una nuova versione e lanciato `just build`, premi **Aggiorna firmware** nell'app delle impostazioni, oppure lancia `just flash` in `image`. Il dispositivo si riavvia nel proprio bootloader, scrive il nuovo sistema e riparte: circa 4 minuti, senza tasti e senza staccare nulla.

## Se qualcosa non va

| Problema | Cosa fare |
|---|---|
| Il dispositivo dice "PC non collegato" | Controlla il cavo e `systemctl --user status thingperch-server thingperch-link`. |
| Il collegamento dice che il dispositivo rifiuta questo computer | È abbinato a un altro computer: accendilo tenendo premuta la manopola, poi ricollega. |
| Il collegamento dice che l'identità è cambiata | Hai azzerato o riflashato il dispositivo: cancella `~/.config/thingperch/known_hosts`. |
| Il dispositivo non parte dopo un flash | Ripeti il punto 4 (tasti 1 e 4, `just flash-burn`). |
| `flashthing-cli` non apre il dispositivo | Ripeti il punto 3 e ricollega il dispositivo. |
| L'app delle impostazioni non si apre | `journalctl --user -u thingperch-server`. |

La guida alle estensioni è [qui](SDK.md).

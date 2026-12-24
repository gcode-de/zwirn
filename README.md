# Zwirn

Digitaler Kleiderschrank für den eigenen Server. Fotos rein, Outfits raus.

- **Aufnehmen:** Fotografieren, Stapel hochladen, Bild einfügen oder Shop-Link einwerfen. Freistellen und Erkennen laufen lokal auf dem Server, ohne Schlüssel und ohne Kosten.
- **Heute:** Vorschläge nach Wetter und Anlass, mit Punktzahl und Begründung. Das Outfit passt fürs Zimmer, die Jacke für draußen kommt dazu. Was gestern getragen wurde, rutscht nach hinten. Jeder Anlass hat Mindestanforderungen an jedes einzelne Teil: „Ausgehen“ heißt Smart Casual, zur „Feier“ gibt es Hemd oder Polo, Sakko und richtige Schuhe, aber kein T-Shirt.
- **Hose der Woche:** Wer eine Hose mehrere Tage trägt, merkt sie vor. Die ersten fünf Vorschläge bauen auf ihr auf, danach kommen andere.
- **Wandern und Sport:** Mit Wanderschuhen, Boots oder jedem Schuh, der „Taugt zum Wandern“ trägt. Sneaker nur, wenn nichts anderes da ist. Merino und Funktionsstoff haben Vorrang vor Baumwolle. Ausgeleierte Teile lassen sich für Sport, Wandern und Zuhause reservieren.
- **Für mehrere Personen:** Einladen per Link, jeder mit eigenem Schrank. Damenmode, Herrenmode oder beides, auch Kleider und Röcke.
- **Vorlieben:** Wärmeempfinden, Bügeln, gern oder ungern getragene Arten. Ein Daumen runter fragt nach dem Grund und merkt ihn sich.
- **Kombinieren:** Teile festhalten, den Rest mischen. Unter jedem Teil steht, wie gut es zu den gewählten passt.
- **Was fehlt:** Welche Anschaffung die meisten neuen Outfits bringt, und für welche Situation der Schrank zu dünn ist.
- **Reisen:** Die kleinste Packliste, die für jeden Tag und jede Aktivität ein gutes Outfit ergibt.
- **Optional mit einem OpenCode-Schlüssel:** genauere Beschreibungen und eine saubere Frontalansicht aus schrägen oder unscharfen Fotos, einzeln oder für alle auf einmal.

## Installieren

Voraussetzungen: Podman ab 5.4 mit systemd, x86_64, 5 GB freier Arbeitsspeicher (nur beim Freistellen, danach unter 200 MB).

Auf dem Podman-Host als root:

```sh
curl -fsSL https://raw.githubusercontent.com/gcode-de/zwirn/main/infrastructure/podman/install.sh -o install.sh
sh install.sh
```

Das Skript nennt am Ende Adresse und Einmalpasswort. Alles Weitere (HTTPS, Updates, Sicherung, KI-Schlüssel, Kurzbefehl, MCP) steht in [docs/betrieb.md](docs/betrieb.md).

## Entwickeln

Node ab 24, pnpm 10.

```sh
pnpm install --ignore-scripts
pnpm models          # lädt die zwei Modelle, 570 MB, mit Prüfsumme
ZWIRN_USER=ich ZWIRN_PASSWORD=ein-testpasswort pnpm dev
pnpm dev:web         # zweites Terminal, http://localhost:5173
pnpm check           # Typen, Tests, Build
pnpm build:demo      # Demo ohne Server, Daten aus demo/
```

| Ordner | Inhalt |
| --- | --- |
| `src/style` | Stil-Logik: Farben, Regeln, Punkte, Outfits, Lücken, Reisen. Reines TypeScript, läuft im Browser und auf dem Server |
| `src/server` | Fastify, SQLite, Bildverarbeitung, Modelle, KI-Anbindung, MCP |
| `src/web` | React-Oberfläche |
| `infrastructure` | Dockerfile, Quadlet, Installationsskript |

Der Server startet TypeScript direkt mit Node, es gibt keinen Build-Schritt dafür.

## Modelle und Daten

- Freistellen: [BiRefNet](https://github.com/ZhengPeng7/BiRefNet) (MIT), 512er Variante
- Erkennen: [Marqo-FashionSigLIP](https://github.com/marqo-ai/marqo-FashionCLIP) (Apache 2.0). Trifft auf 1.722 echten Handyfotos aus dem [Clothing Dataset](https://github.com/alexeygrigorev/clothing-dataset) (CC0) in 91 % die richtige Kleidungsart
- Wetter: [Open-Meteo](https://open-meteo.com), nur Koordinaten und Datum werden übertragen

# Betrieb

## Zugriff über HTTPS

Nach der Installation läuft die App unter `http://<LXC>:4180` im Heimnetz. Für unterwegs gehört sie hinter Caddy und den Cloudflare Tunnel, nach demselben Muster wie der AuftragsKompass ([Routing-Doku](https://github.com/gcode-de/proxmox-automation/blob/main/docs/auftragskompass-routing.md)).

Caddy, in den Wildcard-Block vor die 404-Antwort:

```caddy
@zwirn host zwirn.samuelgesang.de
handle @zwirn {
	header X-Robots-Tag "noindex, nofollow"
	reverse_proxy 192.168.68.194:4180
}
```

Tunnel, auf **beiden** Connectoren vor dem Catch-all:

```yaml
- hostname: zwirn.samuelgesang.de
  service: https://192.168.68.199
  originRequest:
    originServerName: zwirn.samuelgesang.de
    httpHostHeader: zwirn.samuelgesang.de
```

Ist der LXC im Heimnetz erreichbar, darf wie beim AuftragsKompass nur Caddy an den Port. Dafür gibt es auf dem Host den Dienst `zwirn-access` mit `/etc/zwirn/access.nft` und die Ergänzung `/etc/containers/systemd/zwirn.container.d/10-local.conf`, die `install.sh` nicht anfasst:

```ini
[Unit]
Requires=zwirn-access.service
After=zwirn-access.service

[Container]
PublishPort=
PublishPort=192.168.68.194:4180:4180
```

Kein `Cache-Control: no-store` in Caddy setzen: Die Bilder haben eindeutige Namen und dürfen im Browser bleiben. Hinter HTTPS wird das Anmelde-Cookie automatisch als `Secure` gesetzt.

## Updates

Jeder grüne Stand auf `main` veröffentlicht `latest` und den Commit-Hash auf Docker Hub. `podman-auto-update.timer` holt neue Images einmal am Tag. Scheitert der Healthcheck, startet Podman wieder das alte Image.

```sh
podman auto-update --dry-run   # gibt es etwas Neues?
podman auto-update             # jetzt aktualisieren
```

Die Datenbank bringt sich beim Start selbst auf den neuen Stand. Diese Schritte dürfen nur ergänzen, damit ein älteres Image danach weiterläuft.

## Sicherung

Alles liegt im Volume `zwirn-data`: Datenbank und Bilder.

```sh
systemctl stop zwirn
podman volume export zwirn-data -o /pfad/zwirn-$(date +%F).tar
systemctl start zwirn
```

Zurückspielen: Dienst stoppen, `podman volume import zwirn-data datei.tar`, Dienst starten.

## Weitere Personen

Unter „Einstellungen, Personen“ erstellst du Einladungslinks. Ein Link gilt 14 Tage und für ein Konto. Dort vergibst du auch Links für ein neues Passwort und löschst Konten samt Bildern. Verwalten darf nur das zuerst angelegte Konto.

Hast du dessen Passwort vergessen: `podman exec zwirn node src/server/add-user.ts <name>` nennt ein Einmalpasswort.

`ZWIRN_AI_KEY` gilt für alle Konten, auch für eingeladene. Ein in der App eingetragener Schlüssel gilt nur für das eigene Konto.

## Einstellungen

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `ZWIRN_USER` | `admin`, im Quadlet `samuel` | Name des ersten Kontos |
| `ZWIRN_PASSWORD` / `ZWIRN_PASSWORD_FILE` | leer | Startpasswort. Ohne Angabe steht ein Einmalpasswort im Log |
| `ZWIRN_THREADS` | 4 | Rechenkerne für die Modelle |
| `ZWIRN_AI_KEY` / `ZWIRN_AI_KEY_FILE` | leer | KI-Schlüssel für alle Konten. Ein Schlüssel in der App geht vor |
| `ZWIRN_AI_BASE` | OpenCode Console | Für Google direkt: `https://generativelanguage.googleapis.com/v1beta` |
| `ZWIRN_AI_VISION_MODEL` | `gemini-3.8-flash` | Modell für Beschreibungen |
| `ZWIRN_AI_IMAGE_MODEL` | `gemini-nano-banana-3` | Modell für Frontalansichten |
| `ZWIRN_AI_PAUSE` | 12 | Sekunden Pause, wenn der Anbieter zu viele Anfragen meldet |

Weitere Konten lassen sich in der Oberfläche noch nicht anlegen. Die Datenbank trennt sie bereits, und dieser Befehl legt eines an:

```sh
podman exec -it zwirn node src/server/add-user.ts lisa
```

## KI-Schlüssel

In der App unter „Einstellungen“, „KI-Zugang“. Der Schlüssel liegt im Klartext in der Datenbank auf deinem Server und wird nie wieder an den Browser geschickt. In der OpenCode Console lässt sich ein Monatsbudget setzen.

Google bewahrt Anfragen laut OpenCode bis zu 55 Tage zur Missbrauchserkennung auf. Wer das nicht möchte, schaltet „Neue Fotos automatisch beschreiben lassen“ aus. Dann geht nur ein Foto raus, wenn du eine Frontalansicht anforderst.

## iPhone: Fotos direkt aus dem Teilen-Menü

1. In der App unter „Einstellungen“ einen Zugang anlegen und kopieren.
2. In der Kurzbefehle-App einen neuen Kurzbefehl anlegen, im Share-Sheet anzeigen lassen und die Eingabe auf Bilder beschränken.
3. Aktion „Bild konvertieren“ in JPEG.
4. Aktion „Inhalte von URL abrufen“: Adresse `https://<deine-adresse>/api/items`, Methode POST, Header `Authorization` mit `Bearer <Zugang>`, Anfragetext „Formular“, ein Feld vom Typ Datei mit dem konvertierten Bild.

## MCP: Claude Code, Codex und andere

```sh
claude mcp add --transport http zwirn https://<deine-adresse>/mcp --header "Authorization: Bearer <Zugang>"
```

```toml
# ~/.codex/config.toml, Zugang in der Umgebungsvariable ZWIRN_TOKEN
[mcp_servers.zwirn]
url = "https://<deine-adresse>/mcp"
bearer_token_env_var = "ZWIRN_TOKEN"
```

Damit geht auch der Weg über eine andere Bild-KI: dort das Bild erzeugen, dann mit `bild_ersetzen` den Link zum Ergebnis übergeben. Das Originalfoto bleibt erhalten.

## Wenn etwas klemmt

| Anzeichen | Ursache |
| --- | --- |
| „Fürs Freistellen fehlt Arbeitsspeicher“ | Dem LXC mehr RAM geben, bis 5 GB frei sind, dann `install.sh` noch einmal ausführen. Es passt das Limit des Containers an |
| Foto hängt lange bei „Wird freigestellt“ | `podman logs zwirn`. Einige Sekunden pro Foto sind normal, sie laufen nacheinander |
| Shop-Link geht nicht | Viele Shops blocken automatische Abrufe. Bild kopieren und in der App einfügen |
| Passwort vergessen | `podman exec -it zwirn node src/server/add-user.ts samuel` setzt ein neues Einmalpasswort |

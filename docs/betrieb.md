# Betrieb

## Zugriff über HTTPS

Nach der Installation läuft die App unter `http://<LXC>:4180` im Heimnetz. Für unterwegs gehört sie hinter Caddy und den Cloudflare Tunnel, nach demselben Muster wie der AuftragsKompass ([Routing-Doku](https://github.com/gcode-de/proxmox-automation/blob/main/docs/auftragskompass-routing.md)).

Caddy, in den Wildcard-Block vor die 404-Antwort:

```caddy
@stilkompass host stilkompass.samuelgesang.de
handle @stilkompass {
	header X-Robots-Tag "noindex, nofollow"
	reverse_proxy 192.168.68.194:4180
}
```

Tunnel, auf **beiden** Connectoren vor dem Catch-all:

```yaml
- hostname: stilkompass.samuelgesang.de
  service: https://192.168.68.199
  originRequest:
    originServerName: stilkompass.samuelgesang.de
    httpHostHeader: stilkompass.samuelgesang.de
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

Alles liegt im Volume `stilkompass-data`: Datenbank und Bilder.

```sh
systemctl stop stilkompass
podman volume export stilkompass-data -o /pfad/stilkompass-$(date +%F).tar
systemctl start stilkompass
```

Zurückspielen: Dienst stoppen, `podman volume import stilkompass-data datei.tar`, Dienst starten.

## Einstellungen

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `SK_USER` | `admin`, im Quadlet `samuel` | Name des ersten Kontos |
| `SK_PASSWORD` / `SK_PASSWORD_FILE` | leer | Startpasswort. Ohne Angabe steht ein Einmalpasswort im Log |
| `SK_THREADS` | 4 | Rechenkerne für die Modelle |
| `SK_AI_KEY` / `SK_AI_KEY_FILE` | leer | KI-Schlüssel für alle Konten. Ein Schlüssel in der App geht vor |
| `SK_AI_BASE` | OpenCode Console | Für Google direkt: `https://generativelanguage.googleapis.com/v1beta` |
| `SK_AI_VISION_MODEL` | `gemini-3.8-flash` | Modell für Beschreibungen |
| `SK_AI_IMAGE_MODEL` | `gemini-nano-banana-3` | Modell für Frontalansichten |

Weitere Konten lassen sich in der Oberfläche noch nicht anlegen. Die Datenbank trennt sie bereits, und dieser Befehl legt eines an:

```sh
podman exec -it stilkompass node src/server/add-user.ts lisa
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
claude mcp add --transport http stilkompass https://<deine-adresse>/mcp --header "Authorization: Bearer <Zugang>"
```

```toml
# ~/.codex/config.toml, Zugang in der Umgebungsvariable STILKOMPASS_TOKEN
[mcp_servers.stilkompass]
url = "https://<deine-adresse>/mcp"
bearer_token_env_var = "STILKOMPASS_TOKEN"
```

Damit geht auch der Weg über eine andere Bild-KI: dort das Bild erzeugen, dann mit `bild_ersetzen` den Link zum Ergebnis übergeben. Das Originalfoto bleibt erhalten.

## Wenn etwas klemmt

| Anzeichen | Ursache |
| --- | --- |
| „Fürs Freistellen fehlt Arbeitsspeicher“ | Dem LXC mehr RAM geben, 5 GB müssen frei sein |
| Foto hängt lange bei „Wird freigestellt“ | `podman logs stilkompass`. Einige Sekunden pro Foto sind normal, sie laufen nacheinander |
| Shop-Link geht nicht | Viele Shops blocken automatische Abrufe. Bild kopieren und in der App einfügen |
| Passwort vergessen | `podman exec -it stilkompass node src/server/add-user.ts samuel` setzt ein neues Einmalpasswort |

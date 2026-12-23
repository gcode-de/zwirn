#!/bin/sh
# Richtet Zwirn als Quadlet auf einem Podman-Host ein. Als root im Podman-LXC ausführen:
#   sh install.sh [docker-hub-benutzer]
# Bestehende Container bleiben unberührt. Ein zweiter Aufruf aktualisiert nur die Vorlage.
set -eu
user=${1:-sgesang}
case $user in *[!a-z0-9]*) echo "Ungültiger Docker-Hub-Benutzer: $user" >&2; exit 1;; esac
src=https://raw.githubusercontent.com/gcode-de/zwirn/main/infrastructure/podman
dst=/etc/containers/systemd
command -v podman >/dev/null || { echo "Podman fehlt auf diesem Host." >&2; exit 1; }
if ! systemctl is-active -q zwirn && ss -ltn | grep -q ':4180 '; then echo "Port 4180 ist schon belegt." >&2; exit 1; fi

free=$(awk '/MemAvailable/ {print int($2/1048576)}' /proc/meminfo)
# In einem LXC sieht der Container den Speicher des ganzen Hosts. Deshalb wird das Limit hier gesetzt.
limit=5500m
if [ "$free" -lt 5 ]; then
  limit=1536m
  echo "Hinweis: Nur ${free} GB Arbeitsspeicher frei. Freistellen bleibt aus, bis 5 GB frei sind und dieses Skript noch einmal läuft."
fi

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
for f in zwirn.container zwirn-data.volume; do
  curl -fsSL -o "$tmp/$f" "$src/$f"
  sed -i "s/REPLACE_USER/$user/; s/--memory=5500m/--memory=$limit/" "$tmp/$f"
done
mkdir -p "$dst"
for f in zwirn.container zwirn-data.volume; do
  [ -f "$dst/$f" ] && cp "$dst/$f" "$dst/$f.bak"
  install -m 0644 "$tmp/$f" "$dst/$f"
done
echo "Image wird geladen, gut 600 MB."
podman pull -q "docker.io/$user/zwirn:latest" >/dev/null
systemctl daemon-reload
systemctl restart zwirn
systemctl enable --now podman-auto-update.timer
echo
echo "Zwirn läuft auf http://$(hostname -I | awk '{print $1}'):4180"
podman logs zwirn 2>&1 | grep Einmalpasswort || true

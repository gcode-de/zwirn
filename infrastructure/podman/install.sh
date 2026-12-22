#!/bin/sh
# Richtet Stilkompass als Quadlet auf einem Podman-Host ein. Als root im Podman-LXC ausführen:
#   sh install.sh [docker-hub-benutzer]
# Bestehende Container bleiben unberührt. Ein zweiter Aufruf aktualisiert nur die Vorlage.
set -eu
user=${1:-sgesang}
case $user in *[!a-z0-9]*) echo "Ungültiger Docker-Hub-Benutzer: $user" >&2; exit 1;; esac
src=https://raw.githubusercontent.com/gcode-de/stilkompass/main/infrastructure/podman
dst=/etc/containers/systemd
command -v podman >/dev/null || { echo "Podman fehlt auf diesem Host." >&2; exit 1; }
if ! systemctl is-active -q stilkompass && ss -ltn | grep -q ':4180 '; then echo "Port 4180 ist schon belegt." >&2; exit 1; fi

free=$(awk '/MemAvailable/ {print int($2/1048576)}' /proc/meminfo)
[ "$free" -ge 5 ] || echo "Hinweis: Nur ${free} GB Arbeitsspeicher frei. Zum Freistellen braucht es 4,2 GB."

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
for f in stilkompass.container stilkompass-data.volume; do
  curl -fsSL -o "$tmp/$f" "$src/$f"
  sed -i "s/REPLACE_USER/$user/" "$tmp/$f"
done
mkdir -p "$dst"
for f in stilkompass.container stilkompass-data.volume; do
  [ -f "$dst/$f" ] && cp "$dst/$f" "$dst/$f.bak"
  install -m 0644 "$tmp/$f" "$dst/$f"
done
echo "Image wird geladen, gut 600 MB."
podman pull -q "docker.io/$user/stilkompass:latest" >/dev/null
systemctl daemon-reload
systemctl restart stilkompass
systemctl enable --now podman-auto-update.timer
echo
echo "Stilkompass läuft auf http://$(hostname -I | awk '{print $1}'):4180"
podman logs stilkompass 2>&1 | grep Einmalpasswort || true

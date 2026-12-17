#!/bin/sh
# Adds sportLog to an existing ~/server setup (Caddy + other apps), or updates it.
#   cd ~/server && sh setup-sportlog.sh
# Safe to run again. It never deletes data and never touches the other apps:
# it builds and checks sportLog first, only adds what is missing, makes a backup
# before changing a file, and stops with a clear message if anything is off.
#
# Data (password, trainings, pictures) lives only in ./sportlog-data on the server.
# First run: asks for the password (typed hidden, never printed or saved in git).
# New password later:   sh setup-sportlog.sh --new-password
# First entries: if ~/sportlog-import.tar.gz exists and there are no trainings yet,
# they are copied in once (trainings.json + uploads/ only).
set -eu
umask 077
STAMP=$(date +%Y%m%d-%H%M%S)
OVERRIDE=docker-compose.override.yml
NEW_OVERRIDE=.sportlog-override.new.yml
NEW_CADDY=.sportlog-Caddyfile.new
SUB=sporti            # subdomain of the web address (the app and its service are still called sportlog)
DATA=sportlog-data
IMPORT="$HOME/sportlog-import.tar.gz"
NEW_PASSWORD=no
[ "${1:-}" = "--new-password" ] && NEW_PASSWORD=yes

stop() { echo "STOP: $1"; exit 1; }
trap 'rm -f "$NEW_OVERRIDE" "$NEW_CADDY"; stty echo 2>/dev/null || true' EXIT

status() { curl -s -o /dev/null -m 15 -w '%{http_code}' "https://$1/" || true; }
ip() { getent ahostsv4 "$1" | awk 'NR==1 {print $1}'; }

# 1. Is this the right place, and is everything healthy right now?
[ -f docker-compose.yml ] && [ -f Caddyfile ] && [ -f .env ] ||
  stop "docker-compose.yml, Caddyfile or .env is missing here. First run: cd ~/server"
DOMAIN=$(sed -n 's/^DOMAIN=//p' .env | tail -n 1 | tr -d "\"' \r")
[ -n "$DOMAIN" ] || stop "DOMAIN is missing in .env. Nothing changed."
docker compose config --quiet || stop "the current setup has an error (see above). Nothing changed."
docker compose ps --status running --services | grep -qx caddy || stop "Caddy is not running. Nothing changed."
echo "ok   existing setup is valid, Caddy is running"
LIVE_FILES=$(sed -n 's/^COMPOSE_FILE=//p' .env | tail -n 1 | tr -d "\"' \r")
if [ -z "$LIVE_FILES" ]; then
  LIVE_FILES=docker-compose.yml
  [ ! -f "$OVERRIDE" ] || LIVE_FILES="$LIVE_FILES:$OVERRIDE"
fi
case ":$LIVE_FILES:" in
  *":$OVERRIDE:"*) ;;
  *) [ ! -f "$OVERRIDE" ] && [ "$LIVE_FILES" = docker-compose.yml ] ||
       stop "COMPOSE_FILE in .env does not include $OVERRIDE. Please send this output to Claude. Nothing changed." ;;
esac

# 2. DNS: checked early, so Caddy never asks for a certificate in vain
MY_IP=$(ip "$SUB.$DOMAIN")
APP_IP=$(ip "biathlon.$DOMAIN")
[ -n "$MY_IP" ] && [ "$MY_IP" = "$APP_IP" ] ||
  stop "the DNS record for $SUB.$DOMAIN is missing or differs from biathlon.$DOMAIN. Add it (type A), wait a few minutes, run this again."
echo "ok   DNS record is there"

# 3. Enough space and memory to build?
DISK=$(df -Pk / | awk 'NR==2 {print int($4/1024)}')
MEM=$(awk '/^MemAvailable:/ {print int($2/1024)}' /proc/meminfo)
echo "     free disk: $DISK MB, available memory: $MEM MB"
[ "$DISK" -ge 1500 ] || stop "less than 1500 MB of free disk space. Nothing changed."
[ "$MEM" -ge 300 ] || stop "less than 300 MB of available memory. Nothing changed."

# 4. Prepare the new compose file next to the live one and compare
HAVE_APP=no
if docker compose config --services | grep -qx sportlog; then HAVE_APP=yes; fi
if [ "$HAVE_APP" = yes ]; then
  echo "ok   sportlog is already in the setup"
  dc() { docker compose "$@"; }
else
  if [ -f "$OVERRIDE" ]; then
    cat "$OVERRIDE" > "$NEW_OVERRIDE"
    echo >> "$NEW_OVERRIDE"
  else
    echo "services:" > "$NEW_OVERRIDE"
  fi
  cat >> "$NEW_OVERRIDE" <<'EOF'
  # sportlog (https://sporti.<domain>): password, trainings and pictures in ./sportlog-data
  sportlog:
    build: https://github.com/laraAsProjects/sportLog.git#main
    restart: unless-stopped
    mem_limit: 256m
    volumes:
      - ./sportlog-data:/data
EOF
  NEW_FILES=$(echo ":$LIVE_FILES:" | sed "s|:$OVERRIDE:|:$NEW_OVERRIDE:|; s|^:||; s|:$||")
  case ":$NEW_FILES:" in *":$NEW_OVERRIDE:"*) ;; *) NEW_FILES="$NEW_FILES:$NEW_OVERRIDE" ;; esac
  dc() { COMPOSE_FILE="$NEW_FILES" docker compose "$@"; }
  dc config --quiet || stop "the new compose file would be invalid (see above). Nothing changed."
  dc config --services | grep -qx sportlog || stop "sportlog can't simply be added to $OVERRIDE. Nothing changed."
  BEFORE=$(docker compose config --hash '*' | sort)
  AFTER=$(dc config --hash '*' | grep -v '^sportlog ' | sort)
  [ -n "$BEFORE" ] && [ "$BEFORE" = "$AFTER" ] ||
    stop "the settings of another app would change. Nothing changed."
  echo "ok   the other apps' settings stay the same"
fi

# 5. Build (the running apps are not touched)
echo "     building sportlog, this can take a few minutes ..."
dc build sportlog || stop "the build failed (see above). The live setup was not changed."
[ -d "$DATA" ] || { mkdir "$DATA"; chmod 755 "$DATA"; echo "new  $DATA/ created"; }
NODE() { dc run --rm --no-deps -T --entrypoint node sportlog "$@"; }
CANWRITE='require("fs").accessSync("/data", require("fs").constants.W_OK)'
if ! NODE -e "$CANWRITE" < /dev/null 2>/dev/null; then
  chmod 777 "$DATA"   # the app runs as another user than you: let it write here
  NODE -e "$CANWRITE" < /dev/null || stop "sportlog can't write to $DATA/. The live setup was not changed."
fi
echo "ok   sportlog is built and can save its data"

# 6. Password (asked once; again only with --new-password)
if [ ! -f "$DATA/config.json" ] || [ "$NEW_PASSWORD" = yes ]; then
  [ -t 0 ] || stop "to type the password, run the script directly: sh setup-sportlog.sh"
  stty -echo
  printf "New password for sportLog (hidden while typing): "; read -r PW1; echo
  printf "Same password again: "; read -r PW2; echo
  stty echo
  [ "$PW1" = "$PW2" ] || stop "the two passwords differ. Nothing changed."
  [ "${#PW1}" -ge 8 ] || stop "the password needs at least 8 characters. Nothing changed."
  [ ! -f "$DATA/config.json" ] || { cp -p "$DATA/config.json" "$DATA/config.json.backup-$STAMP"; echo "     backup: $DATA/config.json.backup-$STAMP"; }
  printf '%s' "$PW1" | NODE -e '
    const fs = require("fs"), crypto = require("crypto"), f = "/data/config.json";
    const old = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
    const pw = fs.readFileSync(0, "utf8");
    const c = { secret: old.secret || crypto.randomBytes(32).toString("hex"), password: pw };
    fs.writeFileSync(f + ".tmp", JSON.stringify(c, null, 1)); fs.renameSync(f + ".tmp", f);' ||
    stop "the password could not be saved. Nothing else changed."
  PW1=""; PW2=""
  echo "ok   password saved (in $DATA/config.json, only on this server)"
  RESTART=yes
else
  echo "ok   password is already set (new one: sh setup-sportlog.sh --new-password)"
  RESTART=no
fi

# 7. First entries, once: only if there are no trainings yet
if [ -f "$IMPORT" ]; then
  if [ -f "$DATA/trainings.json" ]; then
    echo "     $IMPORT is ignored: there are already trainings on the server"
  else
    BAD=$(tar -tzf "$IMPORT" | grep -vE '^(\./)?(trainings\.json|uploads/?|uploads/[A-Za-z0-9_-]+\.(jpg|png|webp|heic|gif))$' || true)
    [ -z "$BAD" ] || stop "$IMPORT contains unexpected files ($BAD). Nothing imported."
    tar -xzf "$IMPORT" -C "$DATA" || stop "$IMPORT could not be unpacked."
    chmod -R a+rwX "$DATA/uploads" "$DATA/trainings.json" 2>/dev/null || true
    echo "new  first entries imported from $IMPORT"
    RESTART=yes
  fi
fi

# 8. Add sportlog to the live compose file and start only sportlog
if [ "$HAVE_APP" = no ]; then
  if [ -f "$OVERRIDE" ]; then
    cp -p "$OVERRIDE" "$OVERRIDE.backup-$STAMP"
    echo "     backup: $OVERRIDE.backup-$STAMP"
  fi
  cat "$NEW_OVERRIDE" > "$OVERRIDE"
  echo "new  sportlog added to $OVERRIDE"
fi
docker compose up -d --no-deps sportlog || stop "sportlog did not start (see above). The other apps were not touched."
[ "$RESTART" = no ] || docker compose restart sportlog

# 9. The login page must load, and the data must be refused without login (401)
CHECK='
const get = (p) => new Promise((ok) => require("http").get("http://127.0.0.1:3000" + p, (r) => ok(r.statusCode)).on("error", () => ok(0)));
(async () => {
  let s = 0;
  for (let i = 0; i < 30 && s !== 200; i++) { s = await get("/"); if (s !== 200) await new Promise((r) => setTimeout(r, 1000)); }
  if (s !== 200) { console.log("page does not load"); process.exit(1); }
  const a = await get("/api/trainings");
  if (a !== 401) { console.log("data without login: status " + a); process.exit(1); }
})();'
if docker compose exec -T sportlog node -e "$CHECK" < /dev/null; then
  echo "ok   sportlog is running, and the data needs the password"
else
  docker compose logs --tail 20 sportlog
  docker compose stop sportlog
  stop "the check failed, so sportlog was stopped again. The other apps were not touched."
fi

# 10. Caddy: validate the new file first, then back up, add and reload
docker compose exec -T caddy cat /etc/caddy/Caddyfile < /dev/null | cmp -s - Caddyfile ||
  stop "Caddy sees a different Caddyfile than the one here. The Caddyfile was not changed."
OTHERS=$(sed -n 's/^\([a-z0-9-]*\)\.{\$DOMAIN}.*/\1.'"$DOMAIN"'/p' Caddyfile | grep -vx "$SUB.$DOMAIN" || true)
if grep -q '^{\$DOMAIN}' Caddyfile; then OTHERS="$DOMAIN $OTHERS"; fi
OLD=""
for host in $OTHERS; do OLD="$OLD $host=$(status "$host")"; done

cat Caddyfile > "$NEW_CADDY"
HAVE_BLOCK=no
if grep -qF "$SUB.{\$DOMAIN}" Caddyfile; then HAVE_BLOCK=yes; fi
if [ "$HAVE_BLOCK" = no ]; then
  cat >> "$NEW_CADDY" <<'EOF'

# sporti = sportlog (training log, pictures up to 25 MB)
sporti.{$DOMAIN} {
	request_body {
		max_size 30MB
	}
	reverse_proxy sportlog:3000
}
EOF
fi
docker compose exec -T caddy sh -c \
  'cat > /tmp/Caddyfile.check && caddy validate --adapter caddyfile --config /tmp/Caddyfile.check' < "$NEW_CADDY" ||
  stop "the new Caddyfile would be invalid (see above). The Caddyfile was not changed."

reload() { docker compose exec -T caddy caddy reload --adapter caddyfile --config /etc/caddy/Caddyfile < /dev/null; }
if [ "$HAVE_BLOCK" = yes ]; then
  echo "ok   the Caddyfile already has the $SUB block"
else
  cp -p Caddyfile "Caddyfile.backup-$STAMP"
  echo "     backup: Caddyfile.backup-$STAMP"
  cat "$NEW_CADDY" > Caddyfile   # same file, so Caddy keeps seeing it
  if ! reload; then
    cat "Caddyfile.backup-$STAMP" > Caddyfile
    stop "Caddy could not reload, so the Caddyfile was restored. Caddy keeps running with its previous settings."
  fi
  echo "new  sportlog added to the Caddyfile, Caddy reloaded"
fi

# 11. Same result for the other apps as before? Is sportlog online?
for pair in $OLD; do
  host=${pair%%=*}; now=$(status "$host")
  [ "$now" = "${pair#*=}" ] ||
    stop "$host answered ${pair#*=} before and $now now. Please send this whole output to Claude."
  echo "ok   $host answers as before ($now)"
done
tries=0
until [ "$(status "$SUB.$DOMAIN")" = 200 ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 12 ] || stop "sportlog runs, but https://$SUB.$DOMAIN is not reachable yet. Wait 5 minutes, then run this again."
  sleep 5
done
echo "DONE: https://$SUB.$DOMAIN is online."

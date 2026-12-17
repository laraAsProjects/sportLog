# sportLog on the server

Status: Claude-Notizen / Recherche, von Lara ungeprüft (17.12.2026)

Runs in the shared server setup (`~/server/`, see `/workspace/CLAUDE.md` "Server for public apps") as one more
service `sportlog` plus one Caddy block, at `https://sporti.<domain>` (subdomain `sporti`, Lara 17.12.2026). Everything is done by
`setup-sportlog.sh`; it is safe to run again (backups first, stops with a message, never deletes).

1. DNS: an A record `sporti` → the server IP (like `biathlon`).
2. On the server:
   `cd ~/server`, then
   `curl -fsSLO https://raw.githubusercontent.com/laraAsProjects/sportLog/main/deploy/setup-sportlog.sh && sh setup-sportlog.sh`
   The first time it asks for the password (hidden).

- **Update** after a code change: the same command again.
- **New password:** `cd ~/server && sh setup-sportlog.sh --new-password`
- **Data:** only on the server in `~/server/sportlog-data/` (`config.json` = password + secret, `trainings.json`,
  `uploads/` = pictures, `backups/` = one copy of `trainings.json` per day, the last 60).
- **First entries:** put `sportlog-import.tar.gz` (only `trainings.json` + `uploads/`) in the home folder before
  the run; it is copied in once, only while there are no trainings yet.

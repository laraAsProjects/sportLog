# Deploy sketch: NOT YET RUN

Status: Claude-Notizen / Recherche, von Lara ungeprüft (16.12.2026)

Nothing here has been run on the server. It mirrors biathlonBet; before going live, it gets
added to the shared server setup (`_public/2026-11_website/server/`, see `/workspace/CLAUDE.md`
"Server for public apps") as one more service + one Caddy block, with a backup first.

Service for `docker-compose` (sketch):

```yaml
  trainings:
    build: https://github.com/laraAsProjects/<repo>.git#main   # repo not created yet
    restart: unless-stopped
    volumes:
      - trainings_data:/data   # config.json (password), trainings.json, uploads/, backups/

volumes:
  trainings_data:
```

Caddy block (subdomain still open, see the main README):

```
<subdomain>.{$DOMAIN} {
	request_body {
		max_size 30MB
	}
	reverse_proxy trainings:3000
}
```

Password: `data/config.json` in the volume (`{"secret": "<long random>", "password": "..."}`)
or the env vars `PASSWORD` and `SECRET`.

#!/usr/bin/env bash
# The public nginx-proxy (port 3001, the ONE port exe.dev exposes publicly)
# reverse-proxies several backends. `docker run` attaches only the `botnet`
# network. n8n lives on its own network, so attach it here.
# Re-run this ONLY if the nginx-proxy container is ever recreated.
set -u
docker network connect flow-ai-crm_default nginx-proxy 2>/dev/null \
  && echo "connected nginx-proxy -> flow-ai-crm_default" \
  || echo "already connected (or network missing)"
docker exec nginx-proxy nginx -s reload && echo "nginx reloaded"

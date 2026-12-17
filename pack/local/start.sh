#!/bin/sh
# Local n8n (3.x) and Mailpit (a mail catcher) for trying the pack on your own machine. Needs Docker.
# The n8n image is pinned to 3.5.6, the version the pack was built and checked on. A newer n8n may behave differently (SETUP.md section 1).
# Nothing here leaves your machine: the confirmation emails land in Mailpit, not in a real inbox.
# n8n:     http://localhost:5678   (you create the owner login yourself on first visit)
# Mailpit: http://localhost:8025   (web page and API); SMTP is port 1025
# In n8n, the SMTP credential "Mailpit SMTP" uses host lead-pack-mailpit, port 1025, SSL off, no user and no password.
set -e
docker network create lead-pack >/dev/null 2>&1 || true
docker volume create lead-pack-n8n >/dev/null
docker run -d --name lead-pack-mailpit --network lead-pack -p 8025:8025 -p 1025:1025 axllent/mailpit:v1.35.0
docker run -d --name lead-pack-n8n --network lead-pack -p 5678:5678 \
  -v lead-pack-n8n:/home/node/.n8n \
  -e GENERIC_TIMEZONE=UTC -e TZ=UTC \
  -e WEBHOOK_URL=http://localhost:5678/ \
  -e N8N_SECURE_COOKIE=false \
  n8nio/n8n:3.5.6
echo "n8n is starting at http://localhost:5678 (give it a few seconds). Mailpit: http://localhost:8025"

#!/bin/sh
# Stops and removes the two containers. Your n8n data stays in the Docker volume lead-pack-n8n.
# To delete that too (workflows, credentials, runs):  docker volume rm lead-pack-n8n
docker rm -f lead-pack-n8n lead-pack-mailpit

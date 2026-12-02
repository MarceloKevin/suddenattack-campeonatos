#!/usr/bin/env bash
# Atualiza e sobe o Sudden Attack na VPS. Uso: ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

ENV_FILE=suddenattack-backend/.env
if [ ! -f "$ENV_FILE" ]; then
  echo "Falta $ENV_FILE (copie de suddenattack-backend/.env.example e preencha)." >&2
  exit 1
fi

git pull --ff-only
docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" up -d --build --remove-orphans
docker compose -f docker-compose.prod.yml --env-file "$ENV_FILE" ps

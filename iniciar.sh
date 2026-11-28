#!/usr/bin/env bash
# Instala (se precisar), pede a senha na primeira vez e liga o sistema.
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Instale o Node.js LTS em https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm install --no-fund --no-audit
if [ ! -f .env ]; then
  read -rp "Crie uma senha para o painel: " SENHA
  { printf 'ADMIN_SENHA=%s\n' "$SENHA"; grep -v '^ADMIN_SENHA=' .env.example; } > .env
fi
( sleep 4; (xdg-open http://localhost:3000 || open http://localhost:3000) >/dev/null 2>&1 ) &
npm start

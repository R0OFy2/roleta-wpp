#!/usr/bin/env bash
# Instala a Roleta numa VM Ubuntu (ex.: Oracle Cloud Always Free).
# Uso:  bash deploy/instalar.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PASTA="$(pwd)"

if [ ! -f /swapfile ] && [ "$(awk '/MemTotal/ {print $2}' /proc/meminfo)" -lt 2000000 ]; then
  echo "==> Pouca memória: criando 2 GB de swap (necessário na VM.Standard.E2.1.Micro)"
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "==> Instalando Node.js 22 e Caddy"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
  sudo apt-get update && sudo apt-get install -y caddy
fi

echo "==> Instalando dependências"
npm ci --omit=dev

if [ ! -f .env ]; then
  read -rsp "Crie a senha do painel do organizador: " SENHA; echo
  { printf 'ADMIN_SENHA=%s\n' "$SENHA"; grep -v '^ADMIN_SENHA=' .env.example; } > .env
  chmod 600 .env
fi

echo "==> Liberando as portas 80 e 443 no firewall da VM"
for porta in 80 443; do
  sudo iptables -C INPUT -p tcp --dport $porta -j ACCEPT 2>/dev/null || \
    sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport $porta -j ACCEPT
done
sudo apt-get install -y iptables-persistent >/dev/null 2>&1 || true
sudo netfilter-persistent save || true

echo "==> Configurando HTTPS"
IP="$(curl -fsS https://api.ipify.org)"
ENDERECO="roleta.${IP//./-}.sslip.io"
sed "s/SEU_ENDERECO_AQUI/${ENDERECO}/" deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
sudo systemctl reload caddy || sudo systemctl restart caddy

echo "==> Criando o serviço (inicia sozinho ao ligar a VM)"
sed -e "s#/home/ubuntu/roleta-wpp#${PASTA}#" -e "s#User=ubuntu#User=$(whoami)#" deploy/roleta.service | sudo tee /etc/systemd/system/roleta.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now roleta
sudo systemctl restart roleta

echo
echo "✅ Pronto! Acesse: https://${ENDERECO}"
echo "   Logs: journalctl -u roleta -f"

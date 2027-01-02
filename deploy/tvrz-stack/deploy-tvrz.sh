#!/usr/bin/env bash
set -e
DOMAIN="${1:-node.yor-kladno.cz}"
SECRET="$(openssl rand -hex 24 2>/dev/null || head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
echo "================================================================"
echo " Deploying YOR Tvrz Stack (WebRTC Relay + Caddy WSS + Coturn)"
echo " Domain: $DOMAIN"
echo "================================================================"
YOR_DOMAIN="$DOMAIN" YOR_TURN_SECRET="$SECRET" docker compose -f "$(dirname "$0")/docker-compose.tvrz.yml" up -d --build
echo "DONE! WSS Endpoint: wss://$DOMAIN/ws | TURN: turn:$DOMAIN:3478"

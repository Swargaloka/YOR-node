# YOR-node · GitHub WebRTC P2P Uzel & AI Barter Kruhy

Veřejný **WebRTC P2P uzel a bezserverová šifrovaná směnná síť** protokolu **YOR** — bez dočasných tunelů (`ngrok` / `cloudflared`), běžící **24/7 přímo z GitHubu**.

### 🌐 Živý WebRTC P2P uzel na GitHubu (24/7)
👉 **[https://swargaloka.github.io/YOR-node/](https://swargaloka.github.io/YOR-node/)**
- **Přehled a telemetrie uzlu / Self-host generátor:** **[https://swargaloka.github.io/YOR-node/node.html](https://swargaloka.github.io/YOR-node/node.html)**

---

## Jak funguje bezserverový WebRTC uzel přímo na GitHubu?

1. **E2EE AES-256-GCM Signalizační Swarm (`WSS`):**
   - Statická aplikace na GitHub Pages odvodí z názvu tábora (např. `yor-kladno`) a klíče tábora symetrický klíč `AES-256-GCM` (WebCrypto) a anonymní `SHA-256` topic tag.
   - SDP nabídky/odpovědi a ICE kandidáti se podepíší čistým v-prohlížeči běžícím `BIP-340 Schnorr` klíčem a vymění paralelně přes redundantní veřejná `wss://` relé (`wss://nos.lol`, `wss://relay.damus.io`, `wss://relay.primal.net`). Veřejná relé vidí pouze nečitelný šifrovaný blob.
2. **Přímý WebRTC `RTCPeerConnection` + `RTCDataChannel` Mesh:**
   - Jakmile si prohlížeče vymění zašifrované SDP/ICE, navážou **přímý šifrovaný DTLS P2P kanál prohlížeč ↔ prohlížeč** (žádný server uprostřed).
   - Pokud jsou dva účastníci za přísným symetrickým 4G/5G NATem, komunikace automaticky spadne do šifrované `AES-256-GCM` Mixnet obálky.
3. **Vektorový AI Barter Matcher přímo v prohlížeči (`1:1` i kruhy `A → B → C → A`):**
   - Každý připojený uzel synchronizuje efemérní L3 Ministránky (`Nabízím ↔ Poptávám` s dynamickým TTL), počítá sémantickou kosinovou podobnost, dojezdovou ZK masku (1 skutečný region + 4 návnady) a hledá jak přímé shody `A ↔ B`, tak vícečlánkové barterové kruhy `A → B → C → A` s Nashovým férovým oceněním v `T-CZK`.

---

## Samostatný dedikovaný YOR WebRTC Relé Uzel (Docker / GHCR / VPS)

Chceš-li pro svou komunitu provozovat i vlastní dedikovaný `ws://` / `wss://` YOR WebRTC Signaling, 2048B Mixnet & L3 uzel (0 npm závislostí, čistý Node 22):

### Varianta A — Spuštění hotového obrazu z GitHub Container Registry
```bash
docker run -d --name yor_webrtc_node \
  -p 9481:9481 \
  -e YOR_NODE_NAME=yor-kladno-relay-01 \
  -e YOR_NODE_REGION=CZ-Stredocesky \
  ghcr.io/swargaloka/yor-node:latest
```

### Varianta B — Lokální spuštění ze zdrojáků (0 závislostí)
```bash
git clone https://github.com/Swargaloka/YOR-node.git
cd YOR-node
node server/node_server.js
```
Uzel poběží na `http://127.0.0.1:9481` (WebSocket endpoint `ws://127.0.0.1:9481/ws`, diagnostika `/node.html`, REST API `/api/status`). V rozhraní na `https://swargaloka.github.io/YOR-node/` pak můžeš kdykoli přepnout mezi **🌐 GitHub Bezserverovou E2EE Mesh** a **🏠 Vlastním YOR WebRTC Relé Uzlem**.

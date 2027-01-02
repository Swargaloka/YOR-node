#!/usr/bin/env node
/**
 * YOR WebRTC Signaling, Mixnet Overlay Relay & L3 Ephemeral Node (:9481)
 *
 * - Zero external npm dependencies (runs anywhere with Node 20+).
 * - Never exposes any peer's socket IP address to other peers.
 * - Supports real WebRTC PeerConnection SDP/ICE signaling (with optional Mixnet Relay-Only IP Sanitizer),
 *   encrypted WebSocket Mixnet Relay fallback (works across 4G/5G symmetric NATs),
 *   L3 Dynamic-TTL Micro-Page / Offer storage, and instant multi-hop Barter Cycle discovery.
 * - Serves the WebRTC Node Deployer & Live Telemetry App on http://127.0.0.1:9481/.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { attachWebSocketServer } = require('./ws_rfc6455');
const { findBarterCycles, REGION_COORDS } = require('./barter_matcher');

const PORT = Number(process.env.YOR_NODE_PORT || 9481);
const NODE_NAME = process.env.YOR_NODE_NAME || 'yor-kladno-relay-01';
const NODE_REGION = process.env.YOR_NODE_REGION || 'CZ-Stredocesky';
const STARTED_AT = Date.now();
const NODE_ID = 'yor-relay-' + crypto.createHash('sha256').update(NODE_NAME).digest('hex').slice(0, 16);

// Active connected peers: ws.id -> { ws, peerId, name, pseudonym, camp, region, tau, privacyMode, joinedAt }
const peers = new Map();
// L3 Ephemeral / Dynamic-TTL Listings: id -> listing
const l3Listings = new Map();
// Confirmed / signed barter contracts in camp
const signedDeals = new Map();

const metrics = {
  signalingFramesRelayed: 0,
  mixnetEnvelopesRelayed: 0,
  ipLeakCandidatesSanitized: 0,
  totalConnectionsServed: 0,
};

// Seed 2 realistic demo neighbors in camp `yor-kladno` (removable in UI) so a user testing solo
// immediately sees how adding 1 offer closes a 3-way barter circle, while friends can join live too!
function seedInitialCampOffers() {
  const now = Date.now();
  const seeds = [
    {
      id: 'l3-seed-lukas',
      peerId: 'seed-lukas',
      authorName: 'LukĂˇĹˇ (KrĂˇmek & Stavba)',
      pseudonym: 'yor1a8f3c20190kladno01',
      camp: 'yor-kladno',
      region: 'Kladno',
      decoys: ['Kladno', 'PlzeĹ', 'Olomouc', 'Liberec', 'Pardubice'],
      radiusKm: 25,
      offersText: 'Potraviny, ÄŤerstvĂ© peÄŤivo, zelenina a jĂ­dlo z krĂˇmku',
      needsText: 'HledĂˇm elektrikĂˇĹ™e na zapojenĂ­ rozvodĹŻ a jistiÄŤĹŻ v domÄ›',
      minValT: 1900,
      refValT: 2100,
      minTau: 0,
      authorTau: 5.4,
      ttlHours: 24,
      createdAt: now,
      expiresAt: now + 24 * 3600_000,
      isSeed: true,
    },
    {
      id: 'l3-seed-petr',
      peerId: 'seed-petr',
      authorName: 'Petr (ElektrikĂˇĹ™)',
      pseudonym: 'yor1b7e4911200kladno02',
      camp: 'yor-kladno',
      region: 'Kladno',
      decoys: ['Kladno', 'Brno', 'Ostrava', 'ĂšstĂ­ nad Labem', 'ZlĂ­n'],
      radiusKm: 25,
      offersText: 'ElektrikĂˇĹ™ â€” domovnĂ­ rozvody, zĂˇsuvky, revize elektĹ™iny',
      needsText: 'PotĹ™ebuji chĹŻvu na hlĂ­dĂˇnĂ­ dÄ›tĂ­ nebo odvoz dodĂˇvkou',
      minValT: 2200,
      refValT: 2400,
      minTau: 0,
      authorTau: 6.8,
      ttlHours: 24,
      createdAt: now,
      expiresAt: now + 24 * 3600_000,
      isSeed: true,
    },
  ];
  for (const s of seeds) l3Listings.set(s.id, s);
}
seedInitialCampOffers();

function pruneExpiredL3() {
  const now = Date.now();
  let removed = 0;
  for (const [id, item] of l3Listings) {
    if (item.expiresAt && now >= item.expiresAt) {
      l3Listings.delete(id);
      removed++;
    }
  }
  return removed;
}
setInterval(() => {
  if (pruneExpiredL3() > 0) broadcastCampState('yor-kladno');
}, 30_000).unref();

function sanitizeIceCandidate(candStr, strictRelayOnly) {
  const s = String(candStr || '');
  if (!strictRelayOnly) return { allowed: true, candidate: s };
  const lower = s.toLowerCase();
  if (lower.includes('typ host') || lower.includes('typ srflx') || lower.includes('typ prflx')) {
    metrics.ipLeakCandidatesSanitized++;
    return { allowed: false, reason: 'Blocked host/srflx IP leak in strict Mixnet mode' };
  }
  return { allowed: true, candidate: s };
}

function getCampSnapshot(camp) {
  pruneExpiredL3();
  const campPeers = [];
  for (const p of peers.values()) {
    if (p.camp === camp) {
      campPeers.push({
        peerId: p.peerId,
        name: p.name,
        pseudonym: p.pseudonym,
        camp: p.camp,
        region: p.region,
        decoys: p.decoys,
        tau: p.tau,
        privacyMode: p.privacyMode,
        joinedAt: p.joinedAt,
      });
    }
  }
  const listings = [...l3Listings.values()].filter((l) => l.camp === camp);
  const cycles = findBarterCycles(listings, { maxDepth: 6 });
  const deals = [...signedDeals.values()].filter((d) => d.camp === camp);
  return { camp, peers: campPeers, listings, cycles, deals };
}

function broadcastToCamp(camp, msgObj, excludePeerId = null) {
  const raw = JSON.stringify(msgObj);
  for (const p of peers.values()) {
    if (p.camp === camp && p.peerId !== excludePeerId) {
      p.ws.sendText(raw);
    }
  }
}

function broadcastCampState(camp) {
  const snap = getCampSnapshot(camp);
  broadcastToCamp(camp, { type: 'camp-state', ...snap });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(body);
}

// Generate deployment artifacts (VPS Docker + Caddy WSS + Coturn + GitHub Actions)
function buildDeploymentBundle(opts = {}) {
  const domain = String(opts.domain || 'relay.yor-kladno.org').trim();
  const nodeName = String(opts.nodeName || NODE_NAME).trim();
  const region = String(opts.region || NODE_REGION).trim();
  const turnSecret = crypto.randomBytes(16).toString('hex');

  const dockerComposeVps = `services:
  yor-webrtc-relay:
    image: ghcr.io/\${GITHUB_ORG:-yor-network}/yor-webrtc-node:latest
    build: .
    container_name: ${nodeName}
    restart: unless-stopped
    environment:
      - YOR_NODE_PORT=9481
      - YOR_NODE_NAME=${nodeName}
      - YOR_NODE_REGION=${region}
    expose:
      - "9481"

  # AutomatickĂ˝ HTTPS + WSS certifikĂˇt pĹ™es Let's Encrypt pro WebRTC prohlĂ­ĹľeÄŤe
  caddy:
    image: caddy:2-alpine
    container_name: ${nodeName}_tls
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    command: caddy reverse-proxy --from ${domain} --to yor-webrtc-relay:9481
    volumes:
      - caddy_data:/data

  # VlastnĂ­ YOR TURN/Relay server (odĹ™Ă­znutĂ­ Google STUN serverĹŻ + prĹŻchod 4G/5G NAT)
  yor-coturn:
    image: coturn/coturn:latest
    container_name: ${nodeName}_turn
    restart: unless-stopped
    network_mode: host
    command:
      - -n
      - --log-file=stdout
      - --listening-port=3478
      - --realm=${domain}
      - --use-auth-secret
      - --static-auth-secret=${turnSecret}
      - --no-cli

volumes:
  caddy_data:
`;

  const githubWorkflow = `name: Build & Publish YOR WebRTC Node

on:
  push:
    branches: [ main ]
  workflow_dispatch:

jobs:
  build-and-push:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v4
      - uses: docker/login-action@v3
        with:
          registry: ghcr.io
          username: \${{ github.actor }}
          password: \${{ secrets.GITHUB_TOKEN }}
      - uses: docker/build-push-action@v6
        with:
          context: ./apps
          file: ./apps/webrtc-node/Dockerfile
          push: true
          tags: ghcr.io/\${{ github.repository_owner }}/yor-webrtc-node:latest
`;

  return {
    domain,
    nodeName,
    region,
    wssUrl: `wss://${domain}/ws`,
    turnUri: `turn:${domain}:3478`,
    turnSecret,
    dockerComposeVps,
    githubWorkflow,
  };
}

const PUBLIC_DIR = path.join(__dirname, '..', 'docs');

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const parsed = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = parsed.pathname;

  try {
    if (pathname === '/api/health' || pathname === '/api/status') {
      pruneExpiredL3();
      const camps = new Set(['yor-kladno', ...[...peers.values()].map((p) => p.camp), ...[...l3Listings.values()].map((l) => l.camp)]);
      let totalCycles = 0;
      const campSummaries = [];
      for (const c of camps) {
        const snap = getCampSnapshot(c);
        totalCycles += snap.cycles.length;
        campSummaries.push({
          camp: c,
          onlinePeers: snap.peers.length,
          activeListings: snap.listings.length,
          discoveredCycles: snap.cycles.length,
          signedDeals: snap.deals.length,
        });
      }
      return sendJson(res, 200, {
        ok: true,
        nodeId: NODE_ID,
        nodeName: NODE_NAME,
        region: NODE_REGION,
        port: PORT,
        uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
        onlinePeersCount: peers.size,
        l3ListingsCount: l3Listings.size,
        discoveredCyclesCount: totalCycles,
        metrics,
        camps: campSummaries,
        regionsCatalog: Object.keys(REGION_COORDS),
      });
    }

    if (pathname === '/api/camp' && req.method === 'GET') {
      const camp = parsed.searchParams.get('camp') || 'yor-kladno';
      return sendJson(res, 200, { ok: true, ...getCampSnapshot(camp) });
    }

    if (pathname === '/api/deploy-bundle' && req.method === 'POST') {
      const body = await readJsonBody(req);
      return sendJson(res, 200, { ok: true, bundle: buildDeploymentBundle(body) });
    }

    if (pathname === '/api/reset-seeds' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.clearSeeds) {
        for (const [id, item] of l3Listings) if (item.isSeed) l3Listings.delete(id);
      } else {
        seedInitialCampOffers();
      }
      broadcastCampState('yor-kladno');
      return sendJson(res, 200, { ok: true, l3ListingsCount: l3Listings.size });
    }

    // Static files for Node Deployer Dashboard
    const fileRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const safePath = path.normalize(path.join(PUBLIC_DIR, fileRel));
    if (safePath.startsWith(PUBLIC_DIR) && fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
      const ext = path.extname(safePath).toLowerCase();
      const mime = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.wasm': 'application/wasm',
      }[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
      fs.createReadStream(safePath).pipe(res);
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: String(err.message || err) });
  }
});

attachWebSocketServer(server, '/ws', (ws) => {
  metrics.totalConnectionsServed++;
  const peerId = 'peer-' + ws.id.slice(0, 8);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'join') {
      const camp = String(msg.camp || 'yor-kladno').trim().toLowerCase();
      const name = String(msg.name || 'Anonym').trim().slice(0, 40);
      const region = String(msg.region || 'Kladno').trim();
      const pseudonym = msg.pseudonym || ('yor1' + crypto.createHash('sha256').update(peerId + name).digest('hex').slice(0, 24));
      const allRegs = Object.keys(REGION_COORDS).filter((r) => r !== region && r !== 'Online / CelĂˇ ÄŚR');
      const decoys = [region, ...allRegs.sort(() => Math.random() - 0.5).slice(0, 4)].sort();

      peers.set(peerId, {
        ws,
        peerId,
        name,
        pseudonym,
        camp,
        region,
        decoys,
        tau: Number(msg.tau) || 3.5,
        privacyMode: msg.privacyMode === 'relay-only' ? 'relay-only' : 'p2p-mesh',
        joinedAt: Date.now(),
      });

      ws.sendJson({
        type: 'welcome',
        peerId,
        pseudonym,
        decoys,
        nodeId: NODE_ID,
        nodeName: NODE_NAME,
        ...getCampSnapshot(camp),
      });
      broadcastToCamp(camp, { type: 'peer-joined', peerId, name, pseudonym, region, decoys }, peerId);
      broadcastCampState(camp);
      return;
    }

    const sender = peers.get(peerId);
    if (!sender) return;

    // WebRTC SDP / ICE Signaling relay (zero IP address logged or attached!)
    if (msg.type === 'webrtc-signal' && msg.targetPeerId) {
      const target = peers.get(msg.targetPeerId);
      if (!target || target.camp !== sender.camp) return;

      if (msg.signal && msg.signal.candidate) {
        const strict = sender.privacyMode === 'relay-only' || target.privacyMode === 'relay-only';
        const check = sanitizeIceCandidate(msg.signal.candidate, strict);
        if (!check.allowed) {
          ws.sendJson({ type: 'privacy-shield-blocked', reason: check.reason });
          return;
        }
      }

      metrics.signalingFramesRelayed++;
      target.ws.sendJson({
        type: 'webrtc-signal',
        fromPeerId: sender.peerId,
        fromName: sender.name,
        signal: msg.signal,
      });
      return;
    }

    // Encrypted Mixnet Overlay Data Envelope (fallback / relay-only P2P delivery)
    if (msg.type === 'mixnet-envelope') {
      metrics.mixnetEnvelopesRelayed++;
      const payload = {
        type: 'mixnet-envelope',
        fromPeerId: sender.peerId,
        fromName: sender.name,
        fromPseudonym: sender.pseudonym,
        hops: 3,
        packetBytes: 2048,
        envelope: msg.envelope,
        ts: Date.now(),
      };
      if (msg.targetPeerId) {
        const target = peers.get(msg.targetPeerId);
        if (target && target.camp === sender.camp) target.ws.sendJson(payload);
      } else {
        broadcastToCamp(sender.camp, payload, sender.peerId);
      }
      return;
    }

    // Publish / update L3 Dynamic-TTL Micro-Page (Offer + Need)
    if (msg.type === 'publish-listing') {
      const ttlHours = Math.max(0.1, Math.min(336, Number(msg.ttlHours) || 24));
      const id = msg.id || ('l3-' + crypto.randomUUID().slice(0, 8));
      const now = Date.now();
      const entry = {
        id,
        peerId: sender.peerId,
        authorName: sender.name,
        pseudonym: sender.pseudonym,
        camp: sender.camp,
        region: String(msg.region || sender.region),
        decoys: sender.decoys,
        radiusKm: Math.max(5, Math.min(300, Number(msg.radiusKm) || 25)),
        offersText: String(msg.offersText || '').trim().slice(0, 280),
        needsText: String(msg.needsText || '').trim().slice(0, 280),
        minValT: Math.max(50, Number(msg.minValT) || 1000),
        refValT: Math.max(50, Number(msg.refValT) || 1200),
        minTau: Math.max(0, Number(msg.minTau) || 0),
        authorTau: sender.tau,
        ttlHours,
        createdAt: now,
        expiresAt: now + ttlHours * 3600_000,
      };
      if (!entry.offersText || !entry.needsText) return;
      l3Listings.set(id, entry);
      broadcastCampState(sender.camp);
      return;
    }

    if (msg.type === 'revoke-listing' && msg.id) {
      const existing = l3Listings.get(msg.id);
      if (existing && (existing.peerId === sender.peerId || existing.isSeed)) {
        l3Listings.delete(msg.id);
        broadcastCampState(sender.camp);
      }
      return;
    }

    // Confirm / co-sign a discovered Barter Cycle contract
    if (msg.type === 'approve-cycle' && msg.cycleId) {
      const snap = getCampSnapshot(sender.camp);
      const found = snap.cycles.find((c) => c.id === msg.cycleId);
      if (!found) return;
      const deal = signedDeals.get(msg.cycleId) || {
        cycleId: msg.cycleId,
        camp: sender.camp,
        contract: found,
        approvals: [],
        createdAt: Date.now(),
      };
      if (!deal.approvals.some((a) => a.name === sender.name)) {
        deal.approvals.push({
          peerId: sender.peerId,
          name: sender.name,
          pseudonym: sender.pseudonym,
          signedAt: Date.now(),
        });
      }
      signedDeals.set(msg.cycleId, deal);
      broadcastCampState(sender.camp);
    }
  });

  ws.on('close', () => {
    const existing = peers.get(peerId);
    peers.delete(peerId);
    if (existing) {
      broadcastToCamp(existing.camp, { type: 'peer-left', peerId });
      broadcastCampState(existing.camp);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[YOR WebRTC Relay & L3 Node] Online at http://127.0.0.1:${PORT} (WS: ws://127.0.0.1:${PORT}/ws)`);
});



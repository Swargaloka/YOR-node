// Shared YOR Semantic Barter Cycle & Direct Supply/Demand Matcher (JS mirror of `crates/yor-ai`).
// Discovers 2-way direct matches (A <-> B) AND 3..6-way circular barter chains (A -> B -> C -> A)
// with Nash fair T-CZK valuation, residual top-up calculation, and progressive 4-step chunks.

const crypto = require('crypto');

const CONCEPT_CLUSTERS = [
  ['CONCEPT_ELECTRICIAN', ['elektrik', 'rozvod', 'zasuvk', 'jistic', 'kabel', 'elektro', 'svetl', 'lamp', 'wiring']],
  ['CONCEPT_CHILDCARE', ['chuva', 'hlidan', 'deti', 'pohlidat', 'skolk', 'doucovan', ' hlidat', 'babysit']],
  ['CONCEPT_GROCERIES', ['jidlo', 'potravin', 'kramek', 'pecivo', 'chleb', 'zelenin', 'ovoce', 'vejce', 'med', 'maso', 'nakup', 'food']],
  ['CONCEPT_CONSTRUCTION', ['stavb', 'zednik', 'omitk', 'obklad', 'beton', 'strech', 'drevo', 'truhl', 'tesar', 'malir', 'sadrokarton']],
  ['CONCEPT_TRANSPORT', ['odvoz', 'dodavk', 'stehovan', 'doprav', 'auto', 'prives', 'ridic', 'kurir']],
  ['CONCEPT_MECHANIC', ['automechanik', 'oprav', 'servis', 'pneu', 'brzd', 'motor', 'kolo', 'seka']],
  ['CONCEPT_SOFTWARE_IT', ['programator', 'vyvoj', 'web', 'rust', 'aplikac', 'pocitac', 'server', 'sit', 'ai', 'grafik', 'design']],
  ['CONCEPT_ENERGY', ['solar', 'fotovoltaik', 'elektrarn', 'bateri', 'kwh', 'energie', 'paliv', 'briket']],
  ['CONCEPT_GARDEN', ['zahrad', 'sekan', 'strom', 'kompost', 'sazen', 'orat', 'traktor']],
];

function normalizeCs(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function embedText(text, dim = 96) {
  const norm = normalizeCs(text);
  const vec = new Float64Array(dim);

  const project = (token, weight) => {
    const h = crypto.createHash('sha256').update(token).digest();
    for (let s = 0; s < 6; s++) {
      const idx = ((h[s * 2] | (h[s * 2 + 1] << 8)) >>> 0) % dim;
      const sign = (h[16 + s] & 1) === 0 ? 1 : -1;
      vec[idx] += sign * weight;
    }
  };

  for (const [cid, stems] of CONCEPT_CLUSTERS) {
    if (stems.some((st) => norm.includes(st))) {
      project(cid, 6.0);
    }
  }

  const words = norm.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  for (const w of words) {
    project('w:' + w, 1.4);
    project('p:' + w.slice(0, Math.min(5, w.length)), 1.8);
    for (let i = 0; i <= w.length - 3; i++) {
      project('c:' + w.slice(i, i + 3), 0.5);
    }
  }

  let mag = 0;
  for (let i = 0; i < dim; i++) mag += vec[i] * vec[i];
  mag = Math.sqrt(mag) || 1;
  for (let i = 0; i < dim; i++) vec[i] /= mag;
  return vec;
}

function cosineSim(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

// Coarse Czech regional distance matrix (km) for ZK proximity simulation without exact GPS leaks
const REGION_COORDS = {
  'Kladno': [50.147, 14.103],
  'Praha': [50.075, 14.438],
  'Slaný': [50.230, 14.087],
  'Beroun': [49.964, 14.072],
  'Rakovník': [50.104, 13.733],
  'Mělník': [50.351, 14.474],
  'Plzeň': [49.738, 13.374],
  'Brno': [49.195, 16.607],
  'Ostrava': [49.821, 18.263],
  'Liberec': [50.766, 15.054],
  'Olomouc': [49.594, 17.251],
  'Online / Celá ČR': null,
};

function regionsWithinReach(regA, radiusA, regB, radiusB) {
  if (!regA || !regB) return true;
  if (regA === 'Online / Celá ČR' || regB === 'Online / Celá ČR') return true;
  const ca = REGION_COORDS[regA];
  const cb = REGION_COORDS[regB];
  if (!ca || !cb) return true;
  const dy = (ca[0] - cb[0]) * 111.32;
  const dx = (ca[1] - cb[1]) * 71.5;
  const distKm = Math.hypot(dx, dy);
  const maxReach = Math.max(Number(radiusA) || 25, Number(radiusB) || 25);
  return distKm <= maxReach;
}

/**
 * Discover all 2-way direct matches and 3..maxDepth multi-hop circular barter chains.
 * @param {Array} listings - [{ id, peerId, authorName, pseudonym, region, radiusKm, offersText, needsText, minValT, refValT, minTau, authorTau }]
 */
function findBarterCycles(listings, { maxDepth = 5, minCosine = 0.52 } = {}) {
  if (!Array.isArray(listings) || listings.length < 2) return [];

  const enriched = listings.map((item) => ({
    ...item,
    offerVec: embedText(item.offersText),
    needVec: embedText(item.needsText),
    minVal: Math.max(0, Number(item.minValT) || Number(item.refValT) || 500),
    refVal: Math.max(0, Number(item.refValT) || Number(item.minValT) || 500),
    authorTau: Number(item.authorTau) || 1.0,
    minTau: Number(item.minTau) || 0.0,
  }));

  const n = enriched.length;
  // Edge u -> v means listing u OFFERS what listing v NEEDS (and satisfies ZK region + tau gates)
  const adj = Array.from({ length: n }, () => []);
  for (let u = 0; u < n; u++) {
    const A = enriched[u];
    for (let v = 0; v < n; v++) {
      if (u === v) continue;
      const B = enriched[v];
      // Prevent self-loops on the exact same user unless testing multi-persona explicitly
      if (A.peerId && B.peerId && A.peerId === B.peerId && A.authorName === B.authorName) continue;
      if (B.authorTau < A.minTau) continue;
      if (!regionsWithinReach(A.region, A.radiusKm, B.region, B.radiusKm)) continue;

      const sim = cosineSim(A.offerVec, B.needVec);
      if (sim >= minCosine) {
        adj[u].push({ to: v, sim });
      }
    }
    adj[u].sort((a, b) => b.sim - a.sim);
    adj[u] = adj[u].slice(0, 4); // Top-4 beam cap
  }

  const seenCycles = new Set();
  const results = [];

  for (let start = 0; start < n; start++) {
    const stack = [{ path: [start], sims: [] }];
    while (stack.length > 0) {
      const { path, sims } = stack.pop();
      const last = path[path.length - 1];

      for (const edge of adj[last]) {
        if (edge.to === start && path.length >= 2) {
          // Canonicalize cycle key by rotating smallest listing id to front
          const ids = path.map((idx) => enriched[idx].id);
          let minPos = 0;
          for (let i = 1; i < ids.length; i++) if (ids[i] < ids[minPos]) minPos = i;
          const canonKey = [...ids.slice(minPos), ...ids.slice(0, minPos)].join('->');
          if (!seenCycles.has(canonKey)) {
            seenCycles.add(canonKey);
            results.push(buildCycleContract(canonKey, path, [...sims, edge.sim], enriched));
          }
        } else if (path.length < maxDepth && !path.includes(edge.to)) {
          // Also ensure no duplicate human persona inside the same loop
          const candAuthor = enriched[edge.to].authorName;
          if (!path.some((idx) => enriched[idx].authorName === candAuthor)) {
            stack.push({ path: [...path, edge.to], sims: [...sims, edge.sim] });
          }
        }
      }
    }
  }

  results.sort((a, b) => {
    // Prefer higher confidence, with slight synergy boost for 3+ person loops unlocking stuck markets
    const scoreA = a.avgConfidence * (1 + 0.08 * Math.log(a.hopCount));
    const scoreB = b.avgConfidence * (1 + 0.08 * Math.log(b.hopCount));
    return scoreB - scoreA;
  });
  return results;
}

function buildCycleContract(cycleKey, path, sims, enriched) {
  const k = path.length;
  const legs = [];
  const net = new Array(k).fill(0);

  for (let i = 0; i < k; i++) {
    const provider = enriched[path[i]];
    const receiver = enriched[path[(i + 1) % k]];
    const fairVal = Math.round(((provider.minVal + provider.refVal) / 2) * 100) / 100;
    net[i] += fairVal;
    net[(i + 1) % k] -= fairVal;

    legs.push({
      fromListingId: provider.id,
      toListingId: receiver.id,
      providerPeerId: provider.peerId,
      receiverPeerId: receiver.peerId,
      providerName: provider.authorName,
      receiverName: receiver.authorName,
      providerRegion: provider.region,
      serviceOffered: provider.offersText,
      needSatisfied: receiver.needsText,
      agreedValueTCzk: fairVal,
      similarity: Math.round(sims[i] * 1000) / 1000,
    });
  }

  const debtors = [];
  const creditors = [];
  for (let i = 0; i < k; i++) {
    if (net[i] < -0.5) debtors.push({ idx: i, amt: -net[i] });
    else if (net[i] > 0.5) creditors.push({ idx: i, amt: net[i] });
  }

  const topups = [];
  let di = 0, ci = 0;
  while (di < debtors.length && ci < creditors.length) {
    const pay = Math.min(debtors[di].amt, creditors[ci].amt);
    if (pay > 0.5) {
      topups.push({
        payerName: enriched[path[debtors[di].idx]].authorName,
        payeeName: enriched[path[creditors[ci].idx]].authorName,
        amountTCzk: Math.round(pay),
        currency: 'T-CZK',
      });
    }
    debtors[di].amt -= pay;
    creditors[ci].amt -= pay;
    if (debtors[di].amt <= 0.5) di++;
    if (creditors[ci].amt <= 0.5) ci++;
  }

  const stepsCount = k >= 3 ? 4 : 2;
  const totalTopup = topups.reduce((s, t) => s + t.amountTCzk, 0);
  const avgConfidence = Math.round((sims.reduce((a, b) => a + b, 0) / sims.length) * 1000) / 1000;

  return {
    id: 'loop-' + crypto.createHash('sha1').update(cycleKey).digest('hex').slice(0, 10),
    hopCount: k,
    kind: k === 2 ? 'Přímá směna 1:1' : `Kruhový barter (${k} účastníci)`,
    participants: path.map((idx) => ({
      peerId: enriched[idx].peerId,
      name: enriched[idx].authorName,
      pseudonym: enriched[idx].pseudonym,
      region: enriched[idx].region,
    })),
    legs,
    topups,
    progressiveChunks: stepsCount,
    topupPerChunkTCzk: Math.round(totalTopup / stepsCount),
    avgConfidence,
    createdAt: Date.now(),
  };
}

module.exports = { findBarterCycles, embedText, cosineSim, REGION_COORDS, regionsWithinReach };

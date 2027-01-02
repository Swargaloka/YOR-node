# YOR-node · Veřejný WebRTC P2P Uzel, Občanská Aplikace & AI Miner Studio

Veřejná klientská a těžební část ekosystému **YOR** — bez dočasných tunelů, bez Google Firebase a bez jakýchkoli privátních klíčů.

### 🌐 Živé aplikace přímo na GitHubu (24/7)
- **📱 YOR Občanská Aplikace (Ministránky, Inzeráty, AI JSON, Kialo Aréna, Peněženka):** **https://swargaloka.github.io/YOR-node/**
- **⛏️ YOR Miner Studio Portál (Stažení Node.js těžební appky):** **https://swargaloka.github.io/YOR-node/miner.html**
- **📡 Diagnostika WebRTC Uzlu & Self-Host Docker generátor:** **https://swargaloka.github.io/YOR-node/node.html**

### ⬇️ Ke stažení (GitHub Releases `latest`)
- **Android APK (`YOR Node`, Capacitor 7 + Rust PQ Wasm + In-App Updater):** **[yor-node-android.apk](https://github.com/Swargaloka/YOR-node/releases/latest/download/yor-node-android.apk)**
- **Node.js AI Těžební Aplikace (`YOR Miner Studio`, Win/Linux/macOS, 0 npm závislostí):** **[yor-miner-studio.zip](https://github.com/Swargaloka/YOR-node/releases/latest/download/yor-miner-studio.zip)**

---

## Struktura repozitáře `YOR-node`
- [`docs/`](./docs/) — Webová a PWA aplikace + zkompilované Rust Post-Quantum jádro (`yor_wasm.wasm`) + `miner.html` + `node.html`.
- [`miner-studio/`](./miner-studio/) — **Samostatná veřejná Node.js AI těžební aplikace** (`node yor-miner.js` na portu `:9483`, napojení na lokální `Ollama` / `llama.cpp` a živý P2P těžební pool `yor-mining-pool-v1`).
- [`android-app/`](./android-app/) — Zdrojový kód Capacitor 7 Android aplikace s Google-free probouzením (`YorWakePlugin` = `OkHttp` Foreground Service + 15m `WorkManager`) a 1-klik In-App aktualizací.
- [`server/`](./server/) — Samostatný komunitní WebRTC Signaling, 2048B Mixnet & L3 relé server v čistém Node.js (`node server/node_server.js` na `:9481`).

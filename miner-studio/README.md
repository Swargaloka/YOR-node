# YOR Miner Studio · Veřejná DePIN AI Těžební Aplikace (Node.js)

Samostatná těžební aplikace pro komunitní a nezávislé AI těžaře v síti **YOR**.
- **0 externích npm závislostí** — stačí čistý **Node.js 20/22+** na Windows, Linuxu nebo macOS.
- **Žádné privátní klíče třetích stran** — tvůj podpisový klíč a výplatní adresa `yor1miner...` se vygenerují lokálně do `.yor-miner-config.json`.
- Automaticky rozpozná připojený lokální model v **Ollama (`127.0.0.1:11434`)** nebo **`llama.cpp` `llama-server` (`127.0.0.1:8080`)** (a obsahuje i vestavěný Tier-0 sémantický verifikátor pro okamžitý test těžby bez GPU).

## Rychlé spuštění (za 10 vteřin)

### Windows
Dvakrát klikni na **`START-MINER.cmd`** (nebo v terminálu spusť `node yor-miner.js`).

### Linux / macOS
```bash
chmod +x start-miner.sh
./start-miner.sh
```

Otevři v prohlížeči **http://127.0.0.1:9483**.

## Připojení vlastního AI modelu pro plnou Tier 1–3 odměnu
1. **Přes Ollama (nejjednodušší):**
   ```bash
   ollama run qwen2.5:7b
   ```
2. **Přes `llama.cpp` (`llama-server`):**
   ```bash
   llama-server -m Qwen2.5-14B-Instruct-Q4_K_M.gguf --port 8080 -ngl 999 -fa on
   ```
Miner Studio běžící engine automaticky rozpozná a začne na něm počítat živé úlohy z P2P sítě YOR (`yor-mining-pool-v1`).

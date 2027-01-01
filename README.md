# YOR-node · GitHub WebRTC P2P Uzel, Ministránky & Android App

Veřejný **WebRTC P2P uzel, publikátor osobních/podnikatelských ministránek, inzerátů i AI JSON profilů** a **Android APK aplikace** protokolu **YOR** — bez dočasných tunelů a bez Google Firebase.

### 🌐 Živá webová aplikace (24/7 přímo z GitHubu)
- **Webová aplikace (Ministránky, Inzeráty, Osobní JSON, Barter Kruhy):** **https://swargaloka.github.io/YOR-node/**
- **Diagnostika uzlu & Docker/VPS generátor:** **https://swargaloka.github.io/YOR-node/node.html**

### 📱 Stáhnout Android aplikaci (.apk)
- **Přímé stažení poslední podepsané verze:** **[yor-node-android.apk](https://github.com/Swargaloka/YOR-node/releases/latest/download/yor-node-android.apk)**
- **Všechna vydání (GitHub Releases):** https://github.com/Swargaloka/YOR-node/releases

---

## Co umí YOR App (Web i Android APK)

1. **🏪 Ministránka (Co dělám / V čem podnikám):** Název činnosti, popis, tagy, orientační sazba v `T-CZK`, region a **1–3 mini obrázky** (automatická WebP komprese `≤ 320 px`, celkem pod `65 KB`, takže projdou okamžitě přes P2P).
2. **📢 Inzerát (Nabídka ↔ Poptávka):** Krátký barterový/obchodní inzerát s TTL expirací (24 h / 7 dní / 14 dní) napojený na lokální **AI Barter Kruhy** (`A ↔ B` i `A → B → C → A`).
3. **🧬 Osobní JSON na zhodnocení (AI Profil):** Strukturovaný JSON (`skills`, `assets`, `availability`, `looking_for`) s lokálním validátorem a výpočtem AI shody v prohlížeči/mobilu.
4. **☑️ Checkbox „Přijímám nabídky“ (+ volitelná specifikace):** Bez zaškrtnutí slouží stránka jen jako pasivní vizitka; se zaškrtnutím lze upřesnit přijímané kategorie, způsob vypořádání (`Barter + T-CZK`) a klíčová slova.
5. **🔒 Šifrovaný tábor vs. 🌍 Veřejná vizitka:** Katalog tábora je šifrovaný `AES-256-GCM` klíčem tábora; volitelně lze publikovat veřejnou vizitku viditelnou všem v regionu.

---

## Jak funguje probouzení Androidu bez Google Firebase (FCM)?

Zdrojový kód nativního Capacitor 7 projektu je ve složce [`android-app/`](./android-app/):
- **`YorWakeForegroundService.java` (⚡ Živý uzel):** Nativní `OkHttp` WebSocket mimo WebView (`pingInterval 45 s`), dešifruje příchozí `AES-256-GCM` události lokálně v telefonu a vyhodí systémovou Android notifikaci do 1–3 s.
- **`YorWakeWorker.java` (🔋 Úsporný sběrač):** AndroidX `WorkManager` se probudí každých 15 min v Doze okně, stáhne zmeškané šifrované události a bez trvalé ikony v liště upozorní na nové nabídky nebo zprávy.
- **1-klik výjimka baterie:** Přímo v aplikaci v menu `🔔 Probouzení` lze povolit výjimku pro Xiaomi/Samsung/Huawei.

---

## Samostatný dedikovaný YOR WebRTC Relé Uzel (Docker / Node 22)
```bash
git clone https://github.com/Swargaloka/YOR-node.git
cd YOR-node
node server/node_server.js
```
Uzel běží na `http://127.0.0.1:9481` (`ws://127.0.0.1:9481/ws`, diagnostika `/node.html`, REST API `/api/status`).

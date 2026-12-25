# FARM AI

**Simple, trustworthy season planning from Soil Health Card to Mandi.**  
Built as a production-ready **React + TypeScript + Vite + Tailwind + Framer Motion** web app wrapped with **Capacitor** so GitHub Actions builds a ready-to-install **Android APK** automatically, powered by a **FastAPI + SQLAlchemy 2.0** backend with a **deterministic verified-rules agronomy engine**.

> Reference Excel used for workflow inspiration (Supabase pooler limits, rules-never-from-AI, sample data labels, organic-first treatments, WhatsApp previews, Gujarat demo context) — adapted cleanly to a single **Capacitor web → APK** stack.

---

## Key Modules Implemented

1. **Farm Mapping (`MapFarmPage` + `FarmMap`)**
   - Free **Esri World Imagery** satellite tiles + OpenStreetMap toggle
   - Village search via free **OpenStreetMap Nominatim**
   - **Manual corner tapping** + Undo + **Strava-style GPS Walking** boundary recorder
   - Upload land-plan image/sketch as a semi-transparent map overlay
   - Split **Plots** (each with farming method: Drip, Organic, Natural, Sprinkler, Flood, Polyhouse)
   - Drop **Landmarks**: Well, Borewell, Tank, Shed, Pump, Gate
   - Automatic Bigha (Gujarat) / Acre / Hectare conversion + perimeter
2. **Soil & Water Info (`SoilWaterPage`)**
   - **Soil Health Card** camera scan/OCR (structured AI with mandatory human review) + manual entry with range checks
   - Live free **Open-Meteo** weather, 5-day forecast, elevation & FAO ET₀ with **source & timestamp** (clearly labelled `LIVE` or `SIMULATED` when offline)
3. **Top 3 Crop Recommendations (`CropChoicePage`)**
   - Ranked by soil texture, pH, water availability, and farming method (drip water saving!)
   - Shows **Est. Profit Range** (labelled as estimate), **Water Needed**, **Risk**, and simple **EN / ગુજરાતી / हिन्दी** explanation of *why*
4. **Season Plan & Dynamic Daily Tasks (`SeasonPlanPage`)**
   - Dated schedule: Land Preparation → Seed Quantity → Nursery (Tomato) → Basal/Top-Dress Fertilizer → Sowing → Watering → Preventive Organic Spraying
   - **ALL quantities come strictly from verified ICAR/AAU/JAU/NAU/IIHR JSON rules (`backend/app/rules/*.json`), NEVER from AI**
   - Converts NPK deficits from Soil Health Card into real **45 kg Urea / 50 kg DAP / 50 kg MOP bags**
   - **Weather Pivot Engine**: Auto weather check, Rain Pivot, Heat Pivot — shifts tasks and logs `"Moved because..."`
   - **Complete with Photo Capture** proof
   - **Share with Family / Worker**: Public no-login read-only checklist page, served by the backend (`/share/{token}`) so it opens in any browser
5. **Crop Health — Leaf Doctor (`CropHealthPage`)**
   - Snap leaf photo -> screens disease/pest
   - **Organic-First Treatment Table** strictly prioritized (Neem Oil, Trichoderma, Sticky Traps, Buttermilk/NSKE) with verified citations
   - **Inorganic / Chemical Fallback** clearly separated as last resort with safety/PHI warnings
   - One-tap **Add Organic Treatment to Today's Plan**
6. **Harvest, Mandi Prices & Monitoring (`HarvestPage`)**
   - Yield & net income **ranges** (always marked as **Estimate Only**, never guarantees)
   - Nearby mandis sorted by **Best Net Price** (`modal price − transport cost`) with sample/live badge
   - Plot NDVI & 12h Polyhouse sensor preview (clearly labelled `SIMULATED`)
7. **Local-Language Voice Assistant (`VoiceDrawer`)**
   - Tap floating **Speak** button in **English, ગુજરાતી, or हिन्दी**
   - Web Speech API speech-to-text + read-aloud TTS + text fallback
   - Grounded strictly in the farmer's active farm, soil, weather, and verified plan quantities
8. **Alerts & Settings (`AlertsPage`)**
   - Weather/pivot/disease alerts with **WhatsApp/SMS preview text**
   - Switch Language, Area Unit (Bigha/Acre/Ha), or point the Android APK to your deployed HTTPS Backend API URL

---

## Architecture

```text
TP/
├── .github/workflows/
│   ├── build-android.yml   # Builds web -> Capacitor sync -> Android Debug APK artifact
│   └── backend-ci.yml      # Runs pytest rules engine + API suite
├── backend/                # FastAPI + SQLAlchemy 2.0 (SQLite dev / Supabase Postgres prod)
│   ├── app/rules/          # Verified wheat, groundnut, cotton, tomato & organic treatments JSON
│   ├── app/services/       # geometry, rules_engine, pivot_engine, weather_service, market_service, ai_service
│   ├── app/routers/        # auth, farms, soil, crops, plans, health, harvest, assistant, alerts
│   └── tests/test_api.py
├── web/                    # React + TypeScript + Vite + Tailwind + Framer Motion + Leaflet + Capacitor
│   ├── capacitor.config.ts
│   └── src/
└── docker-compose.yml      # Postgres + Redis + FastAPI + Vite dev server
```

---

## Quick Start (Local)

### Option A: Docker Compose (Recommended)
```bash
cp .env.example .env
docker compose up --build
```
- Web App: `http://localhost:5173`
- FastAPI Swagger Docs: `http://localhost:8000/docs`
- Tap **Try Demo Farmer (Rameshbhai)** for an instant pre-loaded Gujarat farm (each visitor gets a private copy)

### Option B: Manual Local Run
```bash
# Backend (zero-setup SQLite)
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Frontend
cd ../web
npm install
npm run dev
```

---

## Build the Android APK via GitHub Actions

1. Push this repo to GitHub (`main` branch).
2. Add a Repository Variable `VITE_API_BASE_URL` pointing to your deployed **HTTPS** backend (the APK cannot connect to `http://` addresses) (e.g., `https://api.farmai.app/api/v1`).
3. Open **GitHub → Actions → Build FARM AI Android APK (Capacitor)** (also supports manual **Run workflow** with a custom API URL).
4. Download the **`farm-ai-debug-apk`** artifact and install `app-debug.apk` on any Android phone!
5. Even after installing, you can change the Backend API URL inside **Alerts → App Settings → Backend API URL**.

---

## Settings and Keys

| Env Var | Free Fallback When Empty |
|---|---|
| `DATABASE_URL` | SQLite (`./data/farmai.db`), for local use only. **Required on Render** (Supabase Session Pooler URL), because Render's free disk is wiped on every restart. |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Photos are kept in the database online, and on the local disk in development. Set these to use a public Supabase bucket named `farm-photos` instead. |
| `GEMINI_API_KEY` | Photos are not read. The farmer types soil values, and leaf problems are matched only from the farmer's description. The assistant answers from saved farm data. |
| `DATA_GOV_IN_API_KEY` | Not connected yet. Mandi prices are labelled samples with or without this key. |

---

## Important Planning Improvements Applied

- **Single Capacitor Web Codebase** instead of maintaining separate React Native + Next.js apps (faster delivery & seamless GitHub Actions APK builds).
- **Budget-Friendly Free APIs First**: Esri World Imagery + Leaflet + OpenStreetMap Nominatim + Open-Meteo FAO ET₀ keep monthly cost at **\$0** until you need premium NDVI (Planet/Sentinel Hub) or paid field boundary ML APIs.
- **Farmer-Native Units**: Converts metric backend units (ha, kg/ha) into **Bigha / Acre** and **45 kg Urea / 50 kg DAP / 50 kg MOP bags**.
- **Offline Rural Caching**: Caches active farm & season plan locally so farmers can check tasks even with weak field signal.
- **Safety & Trust**: Every quantity is cited from verified ICAR/SAU rules; prices/profits are marked as estimates; chemical sprays are secondary with PPE & pre-harvest interval warnings.
- **Read-Only Share Links**: Random tokens with no personal phone numbers or login required for family/workers.

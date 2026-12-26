# FARM AI

**Simple, trustworthy season planning from Soil Health Card to Mandi.**  
Built as a production-ready **React + TypeScript + Vite + Tailwind + Framer Motion** web app wrapped with **Capacitor** so GitHub Actions builds a ready-to-install **Android APK** automatically, powered by a **FastAPI + SQLAlchemy 2.0** backend with a **deterministic verified-rules agronomy engine**.

> Reference Excel used for workflow inspiration (Supabase pooler limits, rules-never-from-AI, sample data labels, organic-first treatments, WhatsApp previews, Gujarat demo context) — adapted cleanly to a single **Capacitor web → APK** stack.

---

## What the App Does

A new farmer is taken through six steps, one question at a time. The menu appears only after the last step.

1. **Where is the farm?** Walk around it with GPS, or tap its corners on the satellite photo. Corners can be dragged afterwards.
2. **Whose farm is it?** Own or rented. Rent is added to the costs.
3. **Water** and 4. **Soil test**: from the Soil Health Card, typed or photographed. It can be skipped.
5. **Plots** (optional): tap the corners and give each plot a name.
6. **What to grow?** Cost, profit, water in litres, risk and the reasons, with the first possible sowing date.

After that:

- **Home**: today's work (do it, take a photo, tap Done) and the weather in four parts of the day.
- **Weather alerts**: the forecast is checked every 6 hours for each farm, also while the app is closed (Android decides the exact time and needs internet). The app warns about storms, heavy rain, rain on a ripe crop, frost, strong wind and heat, and says what to do. Rain is called likely only when two of three separate forecasts agree. A small table shows good days for spraying, watering and cutting, and jobs can be moved with one tap. The danger rules are in `web/src/dangers.ts`; the background check is `web/src/background.ts`.
- **Season**: five stages, what to buy, all jobs, and a no-login link for family or workers.
- **Leaf**: natural steps first. A chemical or fertilizer is the last choice, with the days to wait and the officer to ask.
- **18 crops with a full season plan** (`backend/app/rules/*.json`, each with its sources): wheat, groundnut, cotton, tomato, castor, bajra, maize, rice, soybean, sesame, moong, tur, cumin, chickpea, mustard, onion, potato and garlic. Bajra, sesame and moong have their own summer plan. Yields are Gujarat averages where the state publishes them. Some doses, days and costs come from other states or older studies: have a KVK officer check them.
- **Prices for 48 crops**, with the usual price in each month. In a test on 60 months of Gujarat prices, today's price was the best guess for field crops 3 to 5 months ahead (about 12% off). For vegetables, fruit, onion, potato and garlic the app mixes it with that month's usual price (about 30% off instead of 51%).
- **3D farm**: the farmer's own land stands above the real satellite photo, with a dark border around the farm and each plot. Sun, moon and light are worked out from the farm's position and the time (`web/src/sun.ts`); rain, cloud, fog and wind come from Open-Meteo every 15 minutes. Weak phones get a simple picture.
- **Sell**: income range and nearby markets after transport cost, in kg, quintal or ton. Prices come from data.gov.in when its key is set; otherwise they are labelled samples. Market positions come from [GeoNames](https://www.geonames.org) (CC BY 4.0) and are approximate.
- **Voice**: ask in Gujarati, Hindi or English and hear the answer. It uses the phone's own speech service, so it needs no key, but it needs the Google app and usually internet.
- **Many farms** for one person. English, ગુજરાતી and हिन्दी. Indian numbers (lakh, crore).

Amounts of seed, fertilizer and water come from `backend/app/rules/*.json`, never from AI. **An agronomist should check these files, and native speakers the translations, before real farmers rely on them.**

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
| `GEMINI_API_KEY` | Free key from Google AI Studio. Without it, photos are not read. With it, the app reads Soil Health Card photos, answers questions, and suggests what a leaf problem may be. On 91 field photos of tomato, cotton, groundnut and wheat it named about half correctly, so a leaf result is always a "maybe". Tomato photos also get a second check (see below). |
| `DATA_GOV_IN_API_KEY` | Free key from data.gov.in. Without it, market prices are samples and are labelled so. With it, the app shows the government's daily prices for markets within about 200 km, updated every 3 hours. |

---

## Open Data

- `web/public/places-gujarat.json`: names and centre points of Gujarat's villages and towns, made from [Indian Village Boundaries by DataMeet](https://github.com/datameet/indian_village_boundaries), under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). The file is shared under the same licence.
- `web/public/water-gujarat.json`: rivers, streams, canals and ponds of Gujarat (December 2026), made from [OpenStreetMap](https://www.openstreetmap.org/copyright) data (Geofabrik download), under the ODbL. The file is shared under the same licence. Outside Gujarat the app asks the Overpass service instead.
- Water seen from space: [Global Surface Water](https://global-surface-water.appspot.com), source EC JRC/Google.
- `web/src/land.ts`: the most common soil and water source of each district, from the [ICAR-CRIDA district agriculture contingency plans](https://www.icar-crida.res.in) (2011 to 2016). The app only uses them as a first guess, which the farmer confirms or changes.
- Place search outside Gujarat uses [Photon](https://photon.komoot.io) with OpenStreetMap data.

## Important Planning Improvements Applied

- **Single Capacitor Web Codebase** instead of maintaining separate React Native + Next.js apps (faster delivery & seamless GitHub Actions APK builds).
- **Second check for tomato leaves**: a free, already trained model runs on our own server, next to Gemini. On 66 tomato field photos the two agreed 28 times and were right 24 times; when they differ, the app shows both names, one harmless first step and no chemical. Model: [ixrbhii/tomato-disease-convnext](https://huggingface.co/ixrbhii/tomato-disease-convnext), "Multi-crop disease models, IXR (agritechixr)", trained on [LeafNet](https://huggingface.co/datasets/enalis/LeafNet), both CC BY 4.0; converted to ONNX and made smaller. The Docker build downloads it from this repository's `leaf-model-1` release. For local use, save it as `backend/models/tomato-leaf.onnx`.
- **Leaf advice** is in `backend/app/rules/leaf_advice.json`, in three languages. Chemicals are only uses registered for that crop and problem in the government's [Major Uses of Pesticides](https://ppqs.gov.in/divisions/cib-rc/major-uses-of-pesticides) list (30/09/2026). If nothing is registered, the app names no chemical. Check the file against each new list. Natural steps are from TNAU, ICAR-CICR and common farm practice; each one names its source.
- **Budget-Friendly Free APIs First**: Esri World Imagery + Leaflet + OpenStreetMap Nominatim + Open-Meteo FAO ET₀ keep monthly cost at **\$0** until you need premium NDVI (Planet/Sentinel Hub) or paid field boundary ML APIs.
- **Farmer-Native Units**: Converts metric backend units (ha, kg/ha) into **Bigha / Acre** and **45 kg Urea / 50 kg DAP / 50 kg MOP bags**.
- **Offline Rural Caching**: Caches active farm & season plan locally so farmers can check tasks even with weak field signal.
- **Safety & Trust**: Quantities come from ICAR, university and state guides named in each crop file, some from outside Gujarat; prices/profits are marked as estimates; chemical sprays are secondary with PPE & pre-harvest interval warnings.
- **Read-Only Share Links**: Random tokens with no personal phone numbers or login required for family/workers.

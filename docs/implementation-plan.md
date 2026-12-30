# Implementation Plan — Île-de-France Second-Hand Shops PWA

> **Status:** Architecture & Task Breakdown ready for execution  
> **Scope:** Online-first, mobile-first static PWA covering all 8 Île-de-France departments (`75, 77, 78, 91, 92, 93, 94, 95`)  
> **Architecture Goal:** Zero backend, zero cloud database, static GitHub Pages hosting, reproducible local Python catalogue build.

---

## 1. Repository Assessment

Inspected `/Users/pierreguezennec/dev/websites/thrift_shops_finder`:

- **Repository state:** Empty directory (no source files, no `package.json`, no `.git` initialized yet, no mockups committed yet).
- **UI design assets:** Not yet in workspace — user has an external folder with design tokens and examples to supply before UI implementation begins.
- **Local developer toolchain (verified):**
  - `node`: `v22.16.0`
  - `npm`: `10.9.2`
  - `python3`: `3.14.0`
  - `uv`: installed (`/Users/pierreguezennec/.local/bin/uv`)
  - `pip3`: installed (`/opt/homebrew/bin/pip3`)
  - `gh` CLI: not installed (GitHub remote setup & push will use standard `git`)
- **GitHub Pages configuration:** Repository name & remote URL not yet configured; Vite `base` will be driven via `VITE_BASE_PATH` (defaulting to `/thrift_shops_finder/` for GitHub Pages builds and `/` for local dev, or configured to match the exact GitHub repository name).

---

## 2. Recommended Minimal Architecture

A purely static, two-stage architecture: **offline/local catalogue generation** on the developer's laptop + **online-first static PWA** served from GitHub Pages.

### Component Diagram

```mermaid
flowchart TB
    subgraph Laptop["Developer Laptop (Build Time)"]
        PY["Python Data Pipeline<br/>(python -m data_pipeline.build)"]
        OVR["Manual Overrides & Curated Images<br/>(data_pipeline/overrides/shops_overrides.yaml)"]
        RPT["Validation Report<br/>(data_pipeline/reports/validation-report.json)"]
        JSON["Static Catalogue<br/>(public/data/shops.json)"]
        PY --> JSON
        PY --> RPT
        OVR --> PY
    end

    subgraph Sources["Public Open Data Sources"]
        OSM["OSM Overpass API<br/>(ODbL)"]
        PARIS["Paris Open Data ArcGIS<br/>(Licence Ouverte 2.0)"]
        REFER["REFER Gogocarto API<br/>(ODbL)"]
        ADEME["ADEME Data Fair API<br/>(Licence Ouverte 2.0)"]
    end

    OSM --> PY
    PARIS --> PY
    REFER --> PY
    ADEME --> PY

    subgraph GHPages["GitHub Pages (Static Hosting)"]
        APP["React + TypeScript + Vite PWA<br/>(HTML / JS / CSS / Manifest / SW)"]
        CAT["public/data/shops.json"]
    end

    JSON -->|git push -> GitHub Actions| GHPages

    subgraph Browser["Mobile / Desktop Browser (Runtime)"]
        UI["Map View (Leaflet) & List View<br/>Filters, Search, Shop Detail Sheet"]
        GPS["Geolocation API<br/>(On-device GPS & Distance)"]
        LS["LocalStorage<br/>(Favorites, Visited, Notes)"]
        SW["Service Worker (Workbox)<br/>Shell Cache + Network-First Catalogue"]
        TILES["Online Map Tiles<br/>(OSM Standard / OSM France)"]
    end

    APP --> SW
    CAT -->|Network-First| SW
    SW --> UI
    GPS --> UI
    UI <--> LS
    TILES -->|Online HTTPS| UI
```

### Data Flow Diagram

```mermaid
flowchart LR
    A["1. Fetch Raw JSON<br/>(OSM, Paris, REFER, ADEME)"] --> B["2. Filter Retail Only<br/>(Exclude repair/collect/lend-only & closed SIRET)"]
    B --> C["3. Normalize Schema<br/>(Coords, Dept 75-95, Categories, ShopType)"]
    C --> D["4. Deduplicate & Merge<br/>(SIRET / Source ID / Normalized Name + Address + <=75m)"]
    D --> E["5. Apply Manual Overrides<br/>(Curated fields, images, IG links, exclusions)"]
    E --> F["6. Validate & Score<br/>(IDF bbox, required fields, confidence score)"]
    F --> G["7. Emit public/data/shops.json<br/>+ validation-report.json"]
    G --> H["8. Browser Fetches shops.json<br/>(Client-side filter, sort by GPS distance, render markers)"]
```

---

## 3. Technology Choices & Justification

| Layer | Choice | Justification |
|---|---|---|
| **Frontend** | React 19 + TypeScript + Vite | Fast builds, strict typing for the shop catalogue schema, minimal boilerplate, native `import.meta.env.BASE_URL` support. |
| **Styling** | CSS custom properties / user-supplied design tokens (zero heavy UI framework unless tokens require it) | Cleanly integrates the user's existing tokens & examples folder without fighting a framework. |
| **Map** | `leaflet` + `react-leaflet` + `leaflet.markercluster` (or lightweight wrapper) | Lightweight, battle-tested for markers, clustering, and popups/sheets; simpler than MapLibre for 2D raster tiles. |
| **Map Tiles** | **Primary:** OpenStreetMap France (`https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png`, maxZoom 20) or **OSM Standard** (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, maxZoom 19) | **Live-verified finding:** CARTO Voyager/Positron now returns a watermark / requires an API key (verified via HTTP response size 2049 bytes). OSM Standard and OSM France require **no API key**, render French street names cleanly, and are permitted for personal / moderate-traffic public apps with visible attribution and no bulk downloading. |
| **Catalogue Data** | Single static `public/data/shops.json` (gzipped by GitHub Pages) | ~1,000–1,500 IDF shops is ~500–900 KB raw (~120–200 KB gzipped) — instant load & in-memory filtering with zero server cost. |
| **User State** | `localStorage` (`thrift-finder:user-state:v1`) | Favorites, visited flags, and short personal notes are tiny (<50 KB). No need for IndexedDB; versioned JSON payload allows safe future migrations. |
| **PWA** | `vite-plugin-pwa` (Workbox `generateSW`) | Automatic manifest injection, precaching of app shell + icons, and `NetworkFirst` runtime caching rule for `data/shops.json` only (explicitly excluding map tiles and remote images). |
| **Data Pipeline** | Python 3.14 + `httpx` (or `requests`) + `pyyaml` + `pydantic` (managed via `uv` / `pyproject.toml`) | Fast, reproducible local ETL with schema validation and clean CLI (`python -m data_pipeline.build`). |
| **Hosting & CI** | GitHub Pages + GitHub Actions (`actions/deploy-pages`) | Free HTTPS hosting (required for Geolocation & Service Worker), zero server maintenance, automatic deploy on `main`. |

---

## 4. Data Source Feasibility Assessment (Live-Verified)

All four target sources were probed live during repository inspection:

| Source | Endpoint / Access | Verified IDF Volume | License & Attribution | Retail Filtering & Feasibility |
|---|---|---|---|---|
| **A. OpenStreetMap (Overpass API)** | `https://overpass-api.de/api/interpreter` (POST query on `area["ISO3166-2"="FR-IDF"]`) | **1,062** raw elements (`shop=second_hand\|charity\|antiques` or `second_hand=only\|yes`) | **ODbL 1.0** — Required: `© OpenStreetMap contributors` | **High — Primary source.** Overpass returns IDF results in ~2s (far simpler than downloading/parsing a 400 MB+ Geofabrik `.pbf`). Supports `shop=clothes/furniture/books/antiques` with `second_hand=only\|yes` plus `opening_hours`, `website`, `contact:instagram`, `phone`. |
| **B. Paris Open Data** | `https://capgeo2.paris.fr/opendata/rest/services/DAE/DAE_Recycleries_ressourceries/MapServer/0/query?f=json&outSR=4326` | **58** total features; **29** with `type_service` containing `Acheter responsable` | **Licence Ouverte / Open Licence v2.0** — Required: `Ville de Paris — DAE` | **High — Easy & rich.** Direct ArcGIS REST JSON API, no key needed. Explicit `type_service = 'Acheter responsable'` cleanly filters out repair-only and drop-off-only sites. Has 17 boolean product columns + `horaires_ouvertures` + `siret`. |
| **C. REFER** | `https://reemploi-idf.gogocarto.fr/api/elements.json` (official Gogocarto JSON API backing `reemploi-idf.org`) | **329** total IDF elements; **~303** shop/ressourcerie/boutique-like | **ODbL** (explicitly declared in API payload `"licence": "https://opendatacommons.org/licenses/odbl/summary/"`) — Required: `REFER — Réseau francilien du réemploi` | **High — Programmatic API available.** No scraping needed! Includes structured `categories` (`Boutique solidaire`, `Friperie`, `Emmaüs`, `Ressourcerie (généraliste)`, `Recyclerie (spécialisée)`, `Textile`, `Mobilier`, `Livres / Culture`, `Jouets`, etc.). Exclude pure `Collecte`, `Repair Café`, `Bricothèque`, `Prêt d'objets` unless also tagged as retail (`Boutique solidaire`, `Friperie`, `Emmaüs`, `Ressourcerie`, `Recyclerie`). |
| **D. ADEME (Que faire de mes objets et déchets)** | `https://data.ademe.fr/data-fair/api/v1/datasets/wvw1zecq4f4gyvonve5j0hr7/lines` (Data Fair REST API) | **1,166** IDF records matching `acheter` (out of 400,346 national) | **Licence Ouverte v2.0** — Required: **must preserve & display each record's `paternite` column** (per official ADEME schema docs) | **High — With strict filtering.** Rich regional coverage across all 8 IDF departments, includes SIRET and `_siret_infos.etatAdministratifEtablissement` (`A`=Active, `F`=Closed). **Must filter:** keep only active SIRET (or missing SIRET), exclude `type_dacteur` in `{acteur_digital, decheterie, pav_prive}`, require `propositions_de_services` with `action == "acheter"`, and filter out non-second-hand-shop chains (e.g., La Poste bike partners) via allowlist/blocklist rules. Note: overlaps heavily with Ville de Paris and REFER (`paternite` identifies contributor IDs), which aids deduplication. |

**License compatibility note:** Combining ODbL sources (OSM, REFER) with Licence Ouverte v2.0 sources (Paris Open Data, ADEME) in a single merged catalogue means the derived `shops.json` catalogue will be attributed to all contributing sources (including per-record `paternite` from ADEME) and released under ODbL-compatible attribution notices in the app's About / Attribution dialog and `shops.json` metadata.

---

## 5. Data Model

### 5.1 Static Catalogue (`public/data/shops.json`)

```ts
export type ProductCategory =
  | 'clothing'           // Clothing / Friperies
  | 'furniture'          // Furniture
  | 'home_decor'         // Home and decoration
  | 'books_media'        // Books and media
  | 'electronics'        // Electronics
  | 'toys_children'      // Toys and children
  | 'sports_outdoor'     // Sports and outdoor
  | 'antiques_vintage'   // Antiques and vintage
  | 'general';           // General second-hand

export type ShopType =
  | 'friperie'
  | 'ressourcerie'
  | 'recyclerie'
  | 'emmaus'
  | 'depot_vente'
  | 'vintage_shop'
  | 'charity_shop'
  | 'general_second_hand';

export interface ShopImage {
  url: string;                  // Authorized HTTPS URL or relative path resolved via BASE_URL
  source: string;               // e.g. 'curated_local', 'official_website', 'wikimedia_commons'
  publishedAt?: string | null;  // ISO-8601 date if known (never imply current stock)
  imageType: 'exterior' | 'interior' | 'products' | 'logo' | 'other';
  attribution?: string | null;
}

export interface DataSourceRef {
  source: 'osm' | 'paris_open_data' | 'refer' | 'ademe' | 'manual_override';
  sourceId: string;
  paternite?: string | null;    // Required by ADEME Licence Ouverte 2.0
  sourceUrl?: string | null;
  fetchedAt: string;            // ISO-8601 timestamp
}

export interface Shop {
  id: string;                   // Stable deterministic slug/hash (e.g. 'idf-75011-emmaus-alternatives-a1b2')
  name: string;
  description: string | null;
  latitude: number;
  longitude: number;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  department: '75' | '77' | '78' | '91' | '92' | '93' | '94' | '95';
  categories: ProductCategory[];
  shopType: ShopType;
  openingHours: string | null;  // Raw or OSM opening_hours format
  phone: string | null;
  website: string | null;
  instagramUrl: string | null;
  googleMapsUrl: string;        // Generated from name + address or lat/lng for external navigation
  images: ShopImage[];
  dataSources: DataSourceRef[];
  lastVerified: string | null;  // ISO-8601 date
  lastUpdated: string;          // ISO-8601 date
  dataConfidence: 'high' | 'medium' | 'low';
  conflicts?: Record<string, unknown>[]; // Non-silently-discarded field conflicts for audit/review
}

export interface ShopCatalogue {
  schemaVersion: '1.0.0';
  catalogueVersion: string;     // e.g. '2026.12.30-1'
  generatedAt: string;          // ISO-8601 UTC timestamp
  totalShops: number;
  sources: {
    id: string;
    name: string;
    license: string;
    attribution: string;
    recordCount: number;
    fetchedAt: string;
  }[];
  shops: Shop[];
}
```

### 5.2 Local User Data (`localStorage`)

Stored under key `thrift_finder_user_data_v1`:

```ts
export interface UserShopState {
  isFavorite: boolean;
  isVisited: boolean;
  visitedAt?: string;
  note?: string;
  updatedAt: string;
}

export interface LocalUserStore {
  version: 1;
  shops: Record<string, UserShopState>; // Keyed by Shop.id
}
```

### 5.3 Manual Overrides (`data_pipeline/overrides/shops_overrides.yaml`)

Allows correcting fields, adding verified images/Instagram URLs, adding missing shops, or excluding false positives without touching extractor code:

```yaml
exclude_ids: []       # source keys like "ademe:866o9N89ANMqBTLZ4nQZC5"
overrides:
  - match:
      source: osm
      source_id: "node/123456"
    set:
      instagramUrl: "https://www.instagram.com/example/"
      images:
        - url: "images/shops/example-exterior.jpg"
          source: "curated_local"
          imageType: "exterior"
          publishedAt: "2026-12-01"
manual_shops: []      # Fully curated additions
```

---

## 6. Proposed Folder Structure

```text
thrift_shops_finder/
├── .github/
│   └── workflows/
│       └── deploy.yml                  # Build & deploy to GitHub Pages on push to main
├── docs/
│   └── implementation-plan.md          # This document
├── data_pipeline/
│   ├── pyproject.toml                  # Python dependencies & project config
│   ├── __init__.py
│   ├── build.py                        # CLI entrypoint: python -m data_pipeline.build
│   ├── models.py                       # Normalized shop & catalogue dataclasses/Pydantic models
│   ├── fetchers/
│   │   ├── osm.py                      # Overpass API fetcher
│   │   ├── paris_open_data.py          # Paris CapGEO ArcGIS REST fetcher
│   │   ├── refer.py                    # REFER Gogocarto JSON fetcher
│   │   └── ademe.py                    # ADEME Data Fair paginated fetcher
│   ├── transform/
│   │   ├── categories.py               # Source tags/columns -> ProductCategory[] & ShopType
│   │   ├── normalize.py                # Address, phone, URL, department (75-95), Instagram extraction
│   │   ├── deduplicate.py              # SIRET, source-ID, normalized name+address, <=75m proximity merge
│   │   └── validate.py                 # IDF bbox, schema, confidence scoring, conflict report
│   ├── overrides/
│   │   └── shops_overrides.yaml        # Manual corrections, curated images, exclusions
│   ├── cache/                          # Git-ignored raw downloaded JSON snapshots for fast re-runs
│   ├── reports/
│   │   └── validation-report.json      # Generated build & conflict audit report
│   └── tests/
│       └── test_pipeline.py            # Unit tests for normalization, mapping, deduplication
├── public/
│   ├── data/
│   │   └── shops.json                  # Generated static catalogue (starts with realistic mock sample)
│   ├── icons/                          # PWA icons (192x192, 512x512, maskable, apple-touch-icon 180x180)
│   └── images/
│       └── shops/                      # Optional locally curated shop photos
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── types/
│   │   └── shop.ts                     # Shared TypeScript interfaces + category/type metadata
│   ├── styles/                         # Design tokens & stylesheets (aligned with user's UI folder)
│   ├── hooks/
│   │   ├── useShops.ts                 # Fetch `${BASE_URL}data/shops.json`, loading/error/offline status
│   │   ├── useGeolocation.ts           # Browser GPS permission, live position, errors, distance calc
│   │   ├── useUserShopState.ts         # LocalStorage favorites, visited, personal notes
│   │   ├── useOnlineStatus.ts          # Online/offline connectivity indicator
│   │   └── useShopFilters.ts           # Multi-category, shopType, favorites/visited, search, open-now
│   ├── utils/
│   │   ├── distance.ts                 # Haversine distance & formatting (m / km)
│   │   ├── openingHours.ts             # Conservative OSM opening_hours "open now" evaluator
│   │   └── urls.ts                     # BASE_URL asset resolution, Google Maps / Apple Maps nav links
│   └── components/
│       ├── MapView/                    # Leaflet map, TileLayer, MarkerCluster, GPS dot, recenter button
│       ├── ListView/                   # Distance-sorted responsive shop cards
│       ├── FilterBar/                  # Categories, shop types, favorites/visited, open-now, clear-all, count
│       ├── ShopDetail/                 # Responsive bottom sheet (mobile) / side drawer (desktop) + gallery
│       ├── StatusBanner/               # Offline banner, GPS error toast, catalogue attribution modal
│       └── Layout/                     # Header, Map/List toggle, install prompt hint
├── index.html                          # Apple PWA meta tags, viewport-fit=cover, title
├── package.json
├── tsconfig.json
├── vite.config.ts                      # Dynamic base path + vite-plugin-pwa config
└── .gitignore
```

---

## 7. Implementation Roadmap (Incremental MVP-First)

1. **Stage 0 — Project Foundation (Main Agent):** Initialize `git`, React + TypeScript + Vite scaffold, shared `src/types/shop.ts`, realistic 25-shop IDF sample `public/data/shops.json`, and import user's UI design tokens/examples.
2. **Stage 1 — Parallel Build (Agents A, B, C simultaneously):**
   - **Agent A (Data Engineering):** Build & verify the complete Python ETL pipeline (`data_pipeline/`), run against live APIs, inspect `validation-report.json`, and generate the real `public/data/shops.json`.
   - **Agent B (Frontend & Map):** Build core hooks, Leaflet interactive map + clustering + GPS, multi-criteria filters, responsive shop detail bottom sheet / drawer, list view, favorites/visited/notes, and offline banner using the user's UI design system.
   - **Agent C (PWA & Deployment):** Configure `vite-plugin-pwa`, Web App Manifest, iOS/Android icons & meta tags, `BASE_URL`-safe routing/assets, and `.github/workflows/deploy.yml` for GitHub Pages.
3. **Stage 2 — Integration & Real Data Swap (Main Agent):** Merge Agent A's real `public/data/shops.json` with Agent B's frontend and Agent C's PWA/deploy config; verify TypeScript, Vite production build under `/<repo-name>/` base path, and Python tests.
4. **Stage 3 — Verification & Deployment Testing:** Verify in real browser (desktop & mobile viewport via Chrome DevTools / preview server under sub-path `/<repo-name>/`), check GPS denial/error states, filter logic, favorites persistence, offline fallback, PWA manifest/SW registration, and then verify the live GitHub Pages deployment once pushed.

---

## 8. Sub-Agent Task Assignments & File Ownership

Strict non-overlapping ownership prevents merge conflicts during parallel execution:

| Agent | Responsibility | Owned Directories / Files |
|---|---|---|
| **Main Agent (Coordinator)** | Repo scaffold, shared `src/types/shop.ts` contract, user UI token onboarding, code review, integration, browser & deployment verification | `package.json`, `tsconfig.json`, `src/types/shop.ts`, `docs/implementation-plan.md`, `.gitignore`, final integration |
| **Agent A — Data Engineering** | Source fetchers (OSM, Paris, REFER, ADEME), normalization, category/shopType mapping, deduplication + conflict preservation, overrides, validation report, real `shops.json` | `data_pipeline/**` (outputs `public/data/shops.json` & `data_pipeline/reports/validation-report.json`) |
| **Agent B — Frontend & Map** | React UI components, design token styling, Leaflet map + clustering, GPS geolocation, filters, list view, shop detail sheet & photo gallery/placeholders, favorites/visited/notes, offline UI banner | `src/components/**`, `src/hooks/**`, `src/utils/**`, `src/styles/**`, `src/App.tsx`, `src/main.tsx` |
| **Agent C — PWA & Deployment** | `vite-plugin-pwa` config, Workbox caching rules, Web App Manifest, PWA & Apple touch icons, `index.html` PWA meta tags, GitHub Pages base-path config, GitHub Actions workflow | `vite.config.ts`, `index.html`, `public/icons/**`, `.github/workflows/deploy.yml` |

---

## 9. Detailed Task Breakdown

> **Parallelization Map:**
> - **T0** runs first (Main Agent — creates repo scaffold, types contract, and mock `shops.json`).
> - **T1–T4 (Agent A)**, **T5–T9 (Agent B)**, and **T10–T11 (Agent C)** run **in parallel** immediately after T0.
> - **T12–T13 (Main Agent)** run after parallel tracks finish.

### T0 — Repository Scaffold & Shared Contract *(Main Agent)*
- **Objective:** Initialize git, Vite React-TS project, shared TypeScript schema, and a representative 20–25 shop IDF sample catalogue so frontend and PWA work can start immediately.
- **Deliverables:** `package.json`, `tsconfig.json`, `.gitignore`, `src/types/shop.ts`, sample `public/data/shops.json`.
- **Dependencies:** User confirmation of UI tokens folder path and target GitHub repository name.
- **Acceptance Criteria:** `npm install` succeeds; `npm run dev` boots cleanly; `public/data/shops.json` validates against `ShopCatalogue`.

### T1 — Python Pipeline Setup & Source Fetchers *(Agent A — Parallel)*
- **Objective:** Build reproducible HTTP fetchers with local raw-cache support for OSM Overpass, Paris Open Data MapServer, REFER Gogocarto API, and ADEME Data Fair API.
- **Deliverables:** `data_pipeline/pyproject.toml`, `data_pipeline/models.py`, `data_pipeline/fetchers/{osm,paris_open_data,refer,ademe}.py`.
- **Dependencies:** T0 (schema contract).
- **Acceptance Criteria:** Each fetcher runs cleanly via `python -m data_pipeline.build`, caches raw responses in `data_pipeline/cache/`, respects API headers/pagination, and filters out non-purchasing / closed records.

### T2 — Normalization & Category / Shop-Type Mapping *(Agent A — Parallel after T1)*
- **Objective:** Map all 4 source schemas into the unified `Shop` model, supporting multiple `ProductCategory` values per shop, `ShopType` inference, department extraction (`75–95`), website/Instagram normalization, and Google Maps link generation.
- **Deliverables:** `data_pipeline/transform/categories.py`, `data_pipeline/transform/normalize.py`.
- **Dependencies:** T1.
- **Acceptance Criteria:** Every normalized shop has valid IDF department (`75–95`), at least one `ProductCategory`, valid `ShopType`, and preserved `paternite` / source attribution.

### T3 — Deduplication, Manual Overrides & Validation Report *(Agent A — Parallel after T2)*
- **Objective:** Merge cross-source duplicates (matching by SIRET, cross-reference contributor ID, normalized name + address, and ≤75m geographical proximity + fuzzy name), preserve field conflicts without silently discarding them, apply `shops_overrides.yaml`, and emit `public/data/shops.json` + `data_pipeline/reports/validation-report.json`.
- **Deliverables:** `data_pipeline/transform/deduplicate.py`, `data_pipeline/transform/validate.py`, `data_pipeline/overrides/shops_overrides.yaml`, `data_pipeline/build.py`, `data_pipeline/tests/test_pipeline.py`.
- **Dependencies:** T2.
- **Acceptance Criteria:** `python -m data_pipeline.build` generates valid `public/data/shops.json` and `validation-report.json`; `pytest` unit tests pass; duplicate pairs are merged with `dataSources[]` combined and conflicts logged; all coordinates fall inside Île-de-France bounding box.

### T4 — Data Quality Review & Tuning *(Agent A — After T3)*
- **Objective:** Inspect `validation-report.json` to eliminate false positives (e.g., La Poste branches, pure repair cafés, collection bins) and verify counts across all 8 IDF departments.
- **Deliverables:** Refined filter rules & `shops_overrides.yaml`; final generated `public/data/shops.json`.
- **Dependencies:** T3.
- **Acceptance Criteria:** Zero collection-only / repair-only / lending-only / closed-SIRET records in spot checks; all 8 departments represented; JSON size reasonable (<2 MB raw).

### T5 — Core Hooks & State Layer *(Agent B — Parallel after T0)*
- **Objective:** Implement catalogue loading (`import.meta.env.BASE_URL`), browser Geolocation with permission/error handling, Haversine distance, LocalStorage favorites/visited/notes persistence, online/offline status detection, and conservative OSM `opening_hours` parsing.
- **Deliverables:** `src/hooks/{useShops,useGeolocation,useUserShopState,useOnlineStatus,useShopFilters}.ts`, `src/utils/{distance,openingHours,urls}.ts`.
- **Dependencies:** T0.
- **Acceptance Criteria:** All hooks handle loading, empty, error, and denied-GPS states gracefully; LocalStorage persists across reloads without throwing in private-browsing edge cases.

### T6 — Interactive Leaflet Map & Clustering *(Agent B — Parallel after T5)*
- **Objective:** Render Paris & Île-de-France on a Leaflet map with online OSM tiles + required attribution, clustered shop markers, live GPS blue-dot indicator, recenter button, and marker selection.
- **Deliverables:** `src/components/MapView/*`.
- **Dependencies:** T5.
- **Acceptance Criteria:** Smooth pan/zoom on mobile touch and desktop; markers cluster cleanly when zoomed out; clicking a marker highlights it and opens shop details; recenter button triggers GPS or centers on current position; attribution always visible.

### T7 — Filters, Search & List View *(Agent B — Parallel after T5)*
- **Objective:** Build multi-select category filters (all 9 categories), shop-type filters (all 8 types), favorites/visited quick filters, optional "Open now" filter (only matching shops with parseable hours), clear-all button, live results counter, and a responsive Map / List view switch.
- **Deliverables:** `src/components/FilterBar/*`, `src/components/ListView/*`, `src/components/Layout/*`.
- **Dependencies:** T5.
- **Acceptance Criteria:** Combining multiple filters updates both map markers and list cards in real time; results counter matches visible items; List view sorts by GPS distance when available (or alphabetically otherwise).

### T8 — Shop Detail Sheet, Images & User Actions *(Agent B — Parallel after T5)*
- **Objective:** Build mobile bottom sheet / desktop side panel displaying shop name, address, categories, shop type, description, opening hours, distance, authorized photo gallery (with image type/date caption & clean placeholder when none exist), website, Instagram link, Google/Apple Maps external navigation, and Favorite / Visited / Personal Note controls.
- **Deliverables:** `src/components/ShopDetail/*`, `src/components/StatusBanner/*`.
- **Dependencies:** T5.
- **Acceptance Criteria:** Photos never imply live stock; broken image URLs fall back cleanly to placeholder; external links open safely (`rel="noopener noreferrer"`); favorites, visited toggle, and notes save immediately to LocalStorage; offline banner clearly states tiles/images may be unavailable when offline.

### T9 — Design System Integration & Mobile Polish *(Agent B — After T6–T8)*
- **Objective:** Apply the user's design tokens and visual examples consistently across all views, ensuring touch targets ≥44px, `100dvh` mobile viewport handling, safe-area insets for iOS notch/home bar, and zero layout overflow.
- **Deliverables:** `src/styles/*`, polished components.
- **Dependencies:** T6, T7, T8 + user's UI design folder.
- **Acceptance Criteria:** Visually matches supplied design tokens; passes mobile (390×844) and desktop (1440×900) layout checks with zero console errors.

### T10 — PWA Manifest, Icons & Online-First Service Worker *(Agent C — Parallel after T0)*
- **Objective:** Configure `vite-plugin-pwa` with proper `base`-relative `start_url` and `scope`, generate crisp SVG/PNG app icons (`192`, `512`, `maskable`, `apple-touch-icon-180`), add iOS Safari PWA meta tags in `index.html`, and configure Workbox to precache app shell + `NetworkFirst` cache for `data/shops.json` (and explicitly NOT cache map tiles or remote photos).
- **Deliverables:** `vite.config.ts`, `index.html`, `public/icons/*`.
- **Dependencies:** T0.
- **Acceptance Criteria:** Production build outputs valid `manifest.webmanifest` and `sw.js` honoring `VITE_BASE_PATH`; Chrome DevTools Application tab reports installable PWA with zero manifest/SW errors; offline reload serves app shell + cached `shops.json`.

### T11 — GitHub Actions CI & GitHub Pages Deployment *(Agent C — Parallel after T10)*
- **Objective:** Create automated build & deploy workflow for GitHub Pages using `actions/configure-pages`, `actions/upload-pages-artifact`, and `actions/deploy-pages`, setting `VITE_BASE_PATH` from the repository name.
- **Deliverables:** `.github/workflows/deploy.yml`.
- **Dependencies:** T10.
- **Acceptance Criteria:** Workflow runs `npm ci`, TypeScript typecheck, `npm run build` with `/<repo-name>/` base path, and deploys `dist/` cleanly with zero broken asset paths.

### T12 — Full Integration & Sub-Path Production Verification *(Main Agent)*
- **Objective:** Integrate real `public/data/shops.json` from Agent A, frontend from Agent B, and PWA/CI from Agent C; verify `vite preview` under `/<repo-name>/` sub-path in a real browser (map, clustering, filters, GPS denied/granted, shop detail, favorites persistence, offline mode, PWA manifest & SW).
- **Deliverables:** Verified production build & test checklist results.
- **Dependencies:** T4, T9, T11.
- **Acceptance Criteria:** Zero TypeScript/build/console errors; all asset, icon, manifest, SW, and `shops.json` URLs resolve with HTTP 200 under `/<repo-name>/`.

### T13 — Live GitHub Pages & Mobile Device Verification *(Main Agent + User)*
- **Objective:** Push to GitHub, verify GitHub Actions deployment, and validate live HTTPS URL on desktop, iOS Safari (Add to Home Screen + GPS), and Android Chrome (Install App + GPS).
- **Deliverables:** Live working PWA URL + final verification summary.
- **Dependencies:** T12 + GitHub remote configured.
- **Acceptance Criteria:** Live site loads under `https://<user>.github.io/<repo-name>/`, installs on iOS/Android home screens, locates user via GPS over HTTPS, and functions seamlessly.

---

## 10. Testing Strategy

1. **Python Pipeline Tests (`pytest`):**
   - Unit tests for category/shopType mapping across all 4 sources.
   - Deduplication tests (same SIRET, same address + fuzzy name within 75m, distinct shops at adjacent addresses not falsely merged, conflict logging).
   - Coordinate & department validation tests (rejecting out-of-IDF coordinates).
2. **Frontend Static & Unit Checks:**
   - `tsc --noEmit` strict type-checking.
   - Unit tests (Vitest) for `distance.ts`, `openingHours.ts`, and `useShopFilters` filter logic.
3. **Browser & Production Sub-Path Testing (Chrome DevTools / Local Preview):**
   - Serve built `dist/` under `/<repo-name>/` (mirroring GitHub Pages exactly) and verify:
     - Zero 404s on JS/CSS, icons, `manifest.webmanifest`, `sw.js`, `data/shops.json`.
     - Map rendering, zoom/pan, marker clustering, marker click -> detail sheet.
     - GPS granted, GPS denied, and GPS unavailable fallbacks.
     - Multi-category + shop-type + open-now + clear-all + results counter.
     - Image fallback placeholder on broken/missing URLs.
     - Favorites, visited, and personal notes persist across full page reloads.
     - Offline toggle shows offline banner and still renders cached `shops.json` in list/detail views.
4. **Live Deployed Mobile Verification:**
   - Test deployed GitHub Pages HTTPS URL on iOS Safari and Android Chrome for home-screen installability, standalone display mode, safe-area layout, and live device GPS.

---

## 11. Identified Risks & Mitigations

| Risk | Severity | Mitigation |
|---|---|---|
| **GitHub Pages sub-path (`/repo-name/`) breaks icons, manifest, SW, or `shops.json`** | High | Drive Vite `base`, PWA `scope`/`start_url`, and all `fetch()`/image paths strictly from `VITE_BASE_PATH` / `import.meta.env.BASE_URL`; test production build under `/<repo-name>/` before pushing. |
| **Public tile server rate-limiting or blocking** | Medium | Never bulk-download or SW-cache map tiles; use standard browser HTTP caching; provide clean attribution; keep tile URL configurable in a single constant so switching providers later is a 1-line change. |
| **ADEME dataset contains noisy commercial / non-thrift entries (e.g., La Poste, pure repair shops, closed SIRETs)** | High | Filter strictly on `action == "acheter"`, active SIRET (`!= "F"`), exclude `acteur_digital`/`decheterie`/`pav_prive`, apply blocklist rules in pipeline + `shops_overrides.yaml`, and review `validation-report.json`. |
| **Cross-source duplicates across OSM, Paris, REFER, and ADEME** | High | Multi-stage deterministic deduplication (SIRET → contributor source ID → normalized name + address → ≤75m proximity + token similarity) while preserving all `dataSources[]` and logging field conflicts rather than discarding them. |
| **Sparse/inconsistent `opening_hours` strings causing inaccurate "Open now" results** | Medium | Parse strictly with a conservative OSM `opening_hours` parser; if hours are missing or unparseable, mark status as `"unknown"` rather than guessing, and clearly label the "Open now" filter as matching shops with confirmed open hours. |
| **iOS Safari PWA & Geolocation quirks** | Medium | Include `apple-touch-icon`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`, `viewport-fit=cover`, and `100dvh` layouts; require HTTPS (provided automatically by GitHub Pages) for Geolocation; trigger GPS cleanly on user interaction as well as initial prompt fallback. |
| **Missing shop photos for most open-data records** | Low–Medium | Design the Shop Detail UI so it looks clean and informative without photos (category badges, shop type visual placeholder, prominent direct buttons to official Website, Instagram profile, and Google Maps). |
| **ODbL & Licence Ouverte 2.0 attribution compliance** | Medium | Preserve per-record `paternite` from ADEME and list OSM, REFER, Ville de Paris, and ADEME attributions both in `shops.json` metadata and in an accessible "Sources & Licences" info panel in the app. |

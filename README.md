# TROUVÉ — Seconde main & Friperies (France, Genève, Lausanne)

A mobile-first, online-first static Progressive Web App (PWA) for discovering second-hand shops (friperies, ressourceries, recycleries, Emmaüs, brocantes, dépôts-ventes, boutiques solidaires) across **13 major French metro areas** (Paris & Île-de-France, Lyon, Marseille–Aix, Bordeaux, Toulouse, Lille, Nantes, Strasbourg, Montpellier, Nice, Rennes, Grenoble, Rouen), **Genève**, and **Lausanne**.

Zero backend, zero database, zero API keys — static React/Vite frontend + reproducible local Python catalogue pipeline, deployed on GitHub Pages.

## Quick Start (Frontend)

```bash
npm install
npm run dev
```

Build for GitHub Pages (under `/thrift_shops_finder/`):

```bash
VITE_BASE_PATH=/thrift_shops_finder/ npm run build
VITE_BASE_PATH=/thrift_shops_finder/ npm run preview
```

Run checks & unit tests:

```bash
npm run typecheck
npm test
```

## Refresh the Shop Catalogue (Python Pipeline)

The static catalogue at `public/data/shops.json` is built locally from four open-data sources (OpenStreetMap Overpass API, Paris Open Data, REFER Gogocarto API, and ADEME Data Fair API):

```bash
# First time: create virtual environment & install pipeline deps
uv venv .venv
uv pip install --python .venv/bin/python -e ./data_pipeline

# Build one region or all regions defined in data_pipeline/regions.yaml
.venv/bin/python -m data_pipeline.build --region all --drop-guard
.venv/bin/python -m data_pipeline.build --region lyon --refresh

# Run pipeline unit tests
.venv/bin/pytest data_pipeline/tests/test_pipeline.py
```

Outputs:
- `public/data/regions.json` — Dynamic city index loaded at startup
- `public/data/shops-paris.json` — Paris & Île-de-France static catalogue
- `public/data/shops-<city>.json` — Per-city static catalogues (`lyon`, `marseille`, `bordeaux`, `toulouse`, `lille`, `nantes`, `strasbourg`, `montpellier`, `nice`, `rennes`, `grenoble`, `rouen`, `geneva`, `lausanne`)
- `data_pipeline/reports/validation-report*.json` — Per-region source counts, deduplication summary, and preserved field conflicts

To manually correct fields, add curated local images/Instagram links, or exclude false positives without modifying extraction code, edit `data_pipeline/overrides/shops_overrides.yaml` and re-run `.venv/bin/python -m data_pipeline.build`.

## GitHub Pages Deployment

1. Create a GitHub repository named `thrift_shops_finder` and push `main`:
   ```bash
   git add .
   git commit -m "Initial TROUVÉ PWA & IDF second-hand catalogue"
   git remote add origin https://github.com/<your-username>/thrift_shops_finder.git
   git push -u origin main
   ```
2. In GitHub repository **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
3. `.github/workflows/deploy.yml` automatically typechecks, tests, builds with `VITE_BASE_PATH=/thrift_shops_finder/`, and publishes to `https://<your-username>.github.io/thrift_shops_finder/`.

## Data Sources & Attribution

- **OpenStreetMap** — ODbL 1.0 (`© OpenStreetMap contributors`, map tiles by OSM France)
- **REFER (Réseau francilien du réemploi)** — ODbL 1.0
- **Ville de Paris Open Data (DAE)** — Licence Ouverte / Open Licence v2.0
- **ADEME — Que faire de mes objets et déchets** — Licence Ouverte / Open Licence v2.0 (per-record `paternite` preserved)

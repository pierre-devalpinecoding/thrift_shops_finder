import { useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  ChevronRight,
  Compass,
  Crosshair,
  Download,
  MapPin,
  Monitor,
  Moon,
  Sun,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { GeolocationStatus } from '../../hooks/useGeolocation';
import type { ThemePreference } from '../../hooks/useTheme';
import { validateLocalUserStore, type ImportMode } from '../../hooks/useUserShopState';
import type { RegionConfig, RegionId, RegionSelectionMode } from '../../types/region';
import type { ShopCatalogue } from '../../types/shop';
import { ModalDialog } from '../ModalDialog';

const COUNT_FORMATTER = new Intl.NumberFormat('fr-FR');

interface SettingsViewProps {
  region: RegionConfig;
  regions: readonly RegionConfig[];
  regionMode: RegionSelectionMode;
  outOfSupportedAreas: boolean;
  onSelectManualRegion: (regionId: RegionId) => void;
  onEnableAutoRegion: () => void;
  onOpenRegionPicker: () => void;
  catalogue: ShopCatalogue | null;
  isOnline: boolean;
  themePreference: ThemePreference;
  systemPrefersDark: boolean;
  onChangeTheme: (next: ThemePreference) => void;
  gpsStatus: GeolocationStatus;
  gpsError: string | null;
  onRequestLocation: () => void;
  userStats: { favoritesCount: number; visitedCount: number; notesCount: number };
  storageWarning: string | null;
  onExportData: () => string;
  onImportData: (jsonText: string, mode: ImportMode) => { ok: boolean; error?: string; count?: number };
}

const GPS_STATUS_LABEL: Record<GeolocationStatus, string> = {
  idle: 'Non demandée',
  prompt: 'En attente d’autorisation',
  requesting: 'Recherche de position…',
  granted: 'Active',
  denied: 'Refusée dans le navigateur',
  unavailable: 'Indisponible sur cet appareil',
  error: 'Erreur temporaire de localisation',
};

export function SettingsView({
  region,
  regions,
  regionMode,
  outOfSupportedAreas,
  onSelectManualRegion,
  onEnableAutoRegion,
  onOpenRegionPicker,
  catalogue,
  isOnline,
  themePreference,
  systemPrefersDark,
  onChangeTheme,
  gpsStatus,
  gpsError,
  onRequestLocation,
  userStats,
  storageWarning,
  onExportData,
  onImportData,
}: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importFeedback, setImportFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{ json: string; count: number } | null>(null);
  const importTitleId = useId();
  const autoRegionDescId = useId();

  const paternites = useMemo(() => {
    if (!catalogue) return [];
    const set = new Set<string>();
    for (const shop of catalogue.shops) {
      for (const src of shop.dataSources) {
        if (src.paternite && src.paternite.trim()) {
          set.add(src.paternite.trim());
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [catalogue]);

  const handleDownloadExport = () => {
    const json = onExportData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `trouve-mes-boutiques-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleFilePicked = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const validated = validateLocalUserStore(parsed);
      if (!validated) {
        setImportFeedback({
          type: 'err',
          text: 'Fichier invalide : la structure attendue (version 1) n’est pas respectée.',
        });
        return;
      }
      setImportFeedback(null);
      setPendingImport({
        json: text,
        count: Object.keys(validated.shops).length,
      });
    } catch {
      setImportFeedback({
        type: 'err',
        text: 'Impossible de lire ce fichier JSON.',
      });
    }
  };

  const confirmImport = (mode: ImportMode) => {
    if (!pendingImport) return;
    const res = onImportData(pendingImport.json, mode);
    setPendingImport(null);
    if (res.ok) {
      setImportFeedback({
        type: 'ok',
        text:
          mode === 'replace'
            ? `Import terminé (${res.count ?? 0} fiches remplacées).`
            : `Import terminé (${res.count ?? 0} fiches fusionnées).`,
      });
    } else {
      setImportFeedback({ type: 'err', text: res.error ?? 'Échec de l’import.' });
    }
  };

  const isAutoMode = regionMode === 'auto';

  const regionSummary = useMemo(() => {
    const frCount = regions.filter((r) => r.country === 'FR').length;
    const chCount = regions.filter((r) => r.country === 'CH').length;
    const otherCount = regions.length - frCount - chCount;
    const parts: string[] = [];
    if (frCount > 0) parts.push(`${frCount} en France`);
    if (chCount > 0) parts.push(`${chCount} en Suisse`);
    if (otherCount > 0) parts.push(`${otherCount} autre${otherCount > 1 ? 's' : ''}`);
    return parts.join(' · ');
  }, [regions]);

  const activeShopCount = catalogue?.totalShops ?? region.shopCount;

  return (
    <div className="scroll-panel">
      <div className="settings-container">
        <header className="settings-page-header">
          <h2 className="settings-page-title">Réglages</h2>
        </header>

        <section>
          <h3 className="settings-section__title">Zone géographique &amp; catalogue</h3>
          <div className="settings-card">
            <div className="settings-row">
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <Compass size={17} style={{ color: 'var(--color-accent)', marginTop: 2, flexShrink: 0 }} aria-hidden="true" />
                <div>
                  <div className="settings-row__label">Automatique (GPS)</div>
                  <div id={autoRegionDescId} className="settings-row__value">
                    Sélectionne automatiquement votre ville (France ou Suisse) selon votre position GPS lorsqu&apos;elle est active.
                  </div>
                  {outOfSupportedAreas && isAutoMode && (
                    <div className="settings-row__value" style={{ color: 'var(--color-accent)', marginTop: 4 }}>
                      Position actuelle hors des zones couvertes — sélectionnez une ville ci-dessous.
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={isAutoMode}
                aria-label="Automatique (GPS)"
                aria-describedby={autoRegionDescId}
                className={`trouve-switch ${isAutoMode ? 'trouve-switch--on' : ''}`}
                onClick={() => {
                  if (isAutoMode) {
                    onSelectManualRegion(region.id);
                  } else {
                    onEnableAutoRegion();
                    if (gpsStatus !== 'granted') {
                      onRequestLocation();
                    }
                  }
                }}
              >
                <span className="trouve-switch__thumb" />
              </button>
            </div>

            <div className="settings-row" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <MapPin
                  size={17}
                  style={{ color: 'var(--color-accent)', flexShrink: 0 }}
                  aria-hidden="true"
                />
                <div style={{ minWidth: 0 }}>
                  <div className="settings-row__label">{region.name}</div>
                  <div className="settings-row__value">
                    {region.countryLabel}
                    {typeof activeShopCount === 'number'
                      ? ` · ${COUNT_FORMATTER.format(activeShopCount)} boutiques`
                      : ''}
                    {catalogue ? ` · v${catalogue.catalogueVersion}` : ''}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn-secondary"
                onClick={onOpenRegionPicker}
              >
                <span>Changer de ville</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="settings-row">
              <div>
                <div className="settings-row__label">Zones disponibles</div>
                <div className="settings-row__value">
                  {regionSummary || `${regions.length} villes couvertes`}
                </div>
              </div>
              <span className="eyebrow-tag">{regions.length} villes</span>
            </div>
          </div>
        </section>

        <section>
          <h3 className="settings-section__title">Apparence</h3>
          <div className="settings-card">
            <div className="settings-row" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="settings-row__label">Thème de l&apos;interface</div>
                <div className="settings-row__value">
                  Suit le système par défaut ({systemPrefersDark ? 'Sombre' : 'Clair'} actuellement).
                </div>
              </div>

              <div className="theme-pills" role="radiogroup" aria-label="Thème de l'interface">
                <button
                  type="button"
                  role="radio"
                  aria-checked={themePreference === 'system'}
                  className={`theme-pill ${themePreference === 'system' ? 'theme-pill--active' : ''}`}
                  onClick={() => onChangeTheme('system')}
                >
                  <Monitor size={14} aria-hidden="true" />
                  <span>Système ({systemPrefersDark ? 'Sombre' : 'Clair'})</span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={themePreference === 'light'}
                  className={`theme-pill ${themePreference === 'light' ? 'theme-pill--active' : ''}`}
                  onClick={() => onChangeTheme('light')}
                >
                  <Sun size={14} aria-hidden="true" />
                  <span>Clair</span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={themePreference === 'dark'}
                  className={`theme-pill ${themePreference === 'dark' ? 'theme-pill--active' : ''}`}
                  onClick={() => onChangeTheme('dark')}
                >
                  <Moon size={14} aria-hidden="true" />
                  <span>Sombre</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        <section>
          <h3 className="settings-section__title">Localisation GPS</h3>
          <div className="settings-card">
            <div className="settings-row" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="settings-row__label">Statut : {GPS_STATUS_LABEL[gpsStatus]}</div>
                <div className="settings-row__value">
                  {gpsError ??
                    'Utilisée uniquement sur votre appareil pour calculer les distances. Aucune donnée envoyée.'}
                </div>
              </div>

              <button type="button" className="btn-secondary" onClick={onRequestLocation}>
                <Crosshair size={15} aria-hidden="true" />
                <span>{gpsStatus === 'granted' ? 'Actualiser GPS' : 'Activer la localisation'}</span>
              </button>
            </div>
          </div>
        </section>

        <section>
          <h3 className="settings-section__title">Catalogue &amp; Connectivité</h3>
          <div className="settings-card">
            <div className="settings-row">
              <div>
                <div className="settings-row__label">État du réseau</div>
                <div className="settings-row__value">
                  {isOnline
                    ? 'En ligne — tuiles de carte et liens externes disponibles.'
                    : 'Hors ligne — catalogue consultable en local uniquement.'}
                </div>
              </div>
              <span className={`status-badge ${isOnline ? 'status-badge--open' : 'status-badge--unknown'}`}>
                {isOnline ? <Wifi size={12} aria-hidden="true" /> : <WifiOff size={12} aria-hidden="true" />}
                <span>{isOnline ? 'En ligne' : 'Hors ligne'}</span>
              </span>
            </div>

            <div className="settings-row">
              <div>
                <div className="settings-row__label">Version du catalogue</div>
                <div className="settings-row__value">
                  {catalogue?.catalogueVersion ?? 'Chargement…'} · Généré le{' '}
                  {catalogue ? catalogue.generatedAt.slice(0, 10) : '—'}
                </div>
              </div>
              <span className="eyebrow-tag">{catalogue?.totalShops ?? 0} boutiques</span>
            </div>
          </div>
        </section>

        <section>
          <h3 className="settings-section__title">Données locales (Favoris, Visités, Notes)</h3>
          <div className="settings-card">
            <div className="settings-row">
              <div>
                <div className="settings-row__label">Enregistrées sur cet appareil</div>
                <div className="settings-row__value">
                  {userStats.favoritesCount} favoris · {userStats.visitedCount} visitées · {userStats.notesCount} notes
                </div>
                {storageWarning && (
                  <div style={{ fontSize: 11, color: 'var(--color-closed-text)', marginTop: 4 }}>
                    {storageWarning}
                  </div>
                )}
              </div>
            </div>

            <div className="settings-row" style={{ flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary" onClick={handleDownloadExport}>
                  <Download size={15} aria-hidden="true" />
                  <span>Exporter JSON</span>
                </button>

                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={15} aria-hidden="true" />
                  <span>Importer JSON</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="visually-hidden"
                  onChange={handleFilePicked}
                  aria-label="Choisir un fichier JSON de sauvegarde à importer"
                />
              </div>

              {importFeedback && (
                <div
                  role="status"
                  style={{
                    fontSize: 12,
                    color:
                      importFeedback.type === 'ok'
                        ? 'var(--color-open-text)'
                        : 'var(--color-closed-text)',
                  }}
                >
                  {importFeedback.text}
                </div>
              )}
            </div>
          </div>
        </section>

        <section>
          <h3 className="settings-section__title">Sources &amp; Licences</h3>
          <div className="settings-card">
            <div className="settings-row" style={{ display: 'block' }}>
              <div className="settings-row__label" style={{ marginBottom: 6 }}>
                Jeux de données ouverts utilisés
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--color-muted)', lineHeight: 1.6 }}>
                <li>
                  <strong>OpenStreetMap</strong> — © OpenStreetMap contributors (ODbL 1.0) · Fond de carte OSM France
                </li>
                <li>
                  <strong>REFER</strong> — Réseau francilien du réemploi (ODbL 1.0, Île-de-France)
                </li>
                <li>
                  <strong>Ville de Paris — DAE</strong> — Recycleries et ressourceries (Licence Ouverte v2.0, Paris)
                </li>
                <li>
                  <strong>ADEME</strong> — Que faire de mes objets et déchets (Licence Ouverte v2.0, France)
                </li>
              </ul>

              {catalogue && catalogue.sources.length > 0 && (
                <div style={{ marginTop: 10, fontSize: 11, color: 'var(--color-muted)' }}>
                  Détail du build actif :{' '}
                  {catalogue.sources
                    .map((s) => `${s.name} (${s.recordCount})`)
                    .join(' · ')}
                </div>
              )}

              {paternites.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div className="settings-row__label" style={{ fontSize: 12, marginBottom: 4 }}>
                    Mentions de paternité (ADEME / contributeurs)
                  </div>
                  <p style={{ margin: 0, fontSize: 11, color: 'var(--color-muted)', lineHeight: 1.5 }}>
                    {paternites.join(' · ')}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      <ModalDialog
        open={Boolean(pendingImport)}
        onClose={() => setPendingImport(null)}
        ariaLabelledBy={importTitleId}
      >
        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 id={importTitleId} style={{ fontFamily: 'var(--font-display)', fontSize: 24, lineHeight: '30px', fontWeight: 600, margin: 0 }}>
            Importer {pendingImport?.count ?? 0} fiches ?
          </h2>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--color-muted)' }}>
            Choisissez comment appliquer le fichier importé par rapport à vos favoris, visites et notes actuels :
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button type="button" className="btn-primary" onClick={() => confirmImport('merge')}>
              Fusionner avec mes données actuelles
            </button>
            <button
              type="button"
              className="btn-accent"
              onClick={() => confirmImport('replace')}
            >
              Remplacer toutes mes données locales
            </button>
            <button
              type="button"
              className="btn-secondary"
              style={{ minHeight: 44 }}
              onClick={() => setPendingImport(null)}
            >
              Annuler
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}

import { useEffect, useId, useMemo, useState } from 'react';
import { Check, Compass, Search, X } from 'lucide-react';
import type { RegionConfig, RegionId, RegionSelectionMode } from '../../types/region';
import { ModalDialog } from '../ModalDialog';

const COUNT_FORMATTER = new Intl.NumberFormat('fr-FR');

export function normalizeRegionQuery(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/['’\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterRegionsByQuery(
  regions: readonly RegionConfig[],
  query: string
): RegionConfig[] {
  const normalized = normalizeRegionQuery(query);
  if (!normalized) return [...regions];
  return regions.filter((region) => {
    const haystack = normalizeRegionQuery(
      `${region.name} ${region.shortName} ${region.countryLabel}`
    );
    return haystack.includes(normalized);
  });
}

export interface RegionGroup {
  key: string;
  label: string;
  regions: RegionConfig[];
}

export function groupRegionsByCountry(regions: readonly RegionConfig[]): RegionGroup[] {
  const france: RegionConfig[] = [];
  const suisse: RegionConfig[] = [];
  const others = new Map<string, { label: string; regions: RegionConfig[] }>();

  for (const region of regions) {
    if (region.country === 'FR') {
      france.push(region);
    } else if (region.country === 'CH') {
      suisse.push(region);
    } else {
      const key = region.country || region.countryLabel || 'other';
      const existing = others.get(key);
      if (existing) {
        existing.regions.push(region);
      } else {
        others.set(key, {
          label: region.countryLabel || key,
          regions: [region],
        });
      }
    }
  }

  const groups: RegionGroup[] = [];
  if (france.length > 0) {
    groups.push({ key: 'FR', label: 'France', regions: france });
  }
  if (suisse.length > 0) {
    groups.push({ key: 'CH', label: 'Suisse', regions: suisse });
  }
  for (const [key, group] of others.entries()) {
    groups.push({ key, label: group.label, regions: group.regions });
  }
  return groups;
}

interface RegionPickerDialogProps {
  open: boolean;
  onClose: () => void;
  regions: readonly RegionConfig[];
  selectedRegionId: RegionId;
  mode: RegionSelectionMode;
  onSelectRegion: (regionId: RegionId) => void;
  onEnableAutoRegion: () => void;
}

export function RegionPickerDialog({
  open,
  onClose,
  regions,
  selectedRegionId,
  mode,
  onSelectRegion,
  onEnableAutoRegion,
}: RegionPickerDialogProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const titleId = useId();
  const searchInputId = useId();

  useEffect(() => {
    if (open) {
      setSearchQuery('');
    }
  }, [open]);

  const filteredRegions = useMemo(
    () => filterRegionsByQuery(regions, searchQuery),
    [regions, searchQuery]
  );

  const groups = useMemo(
    () => groupRegionsByCountry(filteredRegions),
    [filteredRegions]
  );

  const handleSelectCity = (regionId: RegionId) => {
    onSelectRegion(regionId);
    onClose();
  };

  const handleSelectAuto = () => {
    onEnableAutoRegion();
    onClose();
  };

  const isAutoMode = mode === 'auto';

  return (
    <ModalDialog open={open} onClose={onClose} variant="sheet" ariaLabelledBy={titleId}>
      <div className="region-picker__header">
        <h2 id={titleId} className="region-picker__title">
          Choisir une ville
        </h2>
        <button
          type="button"
          className="icon-btn region-picker__close"
          onClick={onClose}
          aria-label="Fermer la sélection de ville"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="region-picker__body">
        <div className="region-picker__search-wrap">
          <label htmlFor={searchInputId} className="visually-hidden">
            Rechercher une ville
          </label>
          <span className="region-picker__search-icon" aria-hidden="true">
            <Search size={16} />
          </span>
          <input
            id={searchInputId}
            type="search"
            className="region-picker__search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher une ville…"
            autoComplete="off"
          />
          {searchQuery && (
            <button
              type="button"
              className="region-picker__search-clear"
              onClick={() => setSearchQuery('')}
              aria-label="Effacer la recherche de ville"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          className={`region-picker__auto-btn ${isAutoMode ? 'region-picker__auto-btn--active' : ''}`}
          aria-pressed={isAutoMode}
          onClick={handleSelectAuto}
        >
          <span className="region-picker__auto-main">
            <Compass
              size={18}
              className="region-picker__auto-icon"
              aria-hidden="true"
            />
            <span>
              <span className="region-picker__auto-label">
                Détection automatique (GPS)
              </span>
              <span className="region-picker__auto-desc">
                Basculer vers la ville la plus proche selon votre position
              </span>
            </span>
          </span>
          {isAutoMode && (
            <span className="region-picker__auto-status">
              <span>Actif</span>
              <Check size={16} aria-hidden="true" />
            </span>
          )}
        </button>

        {groups.length === 0 ? (
          <div className="region-picker__empty" role="status">
            <p className="region-picker__empty-text">
              Aucune ville ne correspond à « {searchQuery.trim()} ».
            </p>
            <button
              type="button"
              className="btn-secondary"
              style={{ minHeight: 44 }}
              onClick={() => setSearchQuery('')}
            >
              Afficher toutes les villes
            </button>
          </div>
        ) : (
          <div className="region-picker__groups">
            {groups.map((group) => {
              const headingId = `${titleId}-group-${group.key}`;
              return (
                <section key={group.key} className="region-picker__group">
                  <h3 id={headingId} className="region-picker__group-title">
                    {group.label}
                  </h3>
                  <ul
                    role="list"
                    className="region-picker__list"
                    aria-labelledby={headingId}
                  >
                    {group.regions.map((region) => {
                      const isSelected = region.id === selectedRegionId;
                      return (
                        <li key={region.id} className="region-picker__list-item">
                          <button
                            type="button"
                            className={`region-picker__item ${isSelected ? 'region-picker__item--active' : ''}`}
                            aria-pressed={isSelected}
                            onClick={() => handleSelectCity(region.id)}
                          >
                            <span className="region-picker__item-name">
                              {region.name}
                            </span>
                            <span className="region-picker__item-meta">
                              {typeof region.shopCount === 'number' && (
                                <span className="region-picker__item-count">
                                  {COUNT_FORMATTER.format(region.shopCount)}
                                </span>
                              )}
                              {isSelected && (
                                <Check
                                  size={16}
                                  className="region-picker__item-check"
                                  aria-hidden="true"
                                />
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </ModalDialog>
  );
}

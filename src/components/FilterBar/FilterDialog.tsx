import { useId } from 'react';
import { Check, X } from 'lucide-react';
import { getSubregionLabel } from '../../types/region';
import {
  PRODUCT_CATEGORIES,
  SHOP_TYPES,
  type ProductCategory,
  type ShopDepartment,
  type ShopType,
} from '../../types/shop';
import type { ShopFilterCriteria } from '../../utils/filterShops';
import { ModalDialog } from '../ModalDialog';

interface FilterDialogProps {
  open: boolean;
  onClose: () => void;
  criteria: ShopFilterCriteria;
  hasGps: boolean;
  aroundMeActive: boolean;
  aroundMePending: boolean;
  resultCount: number;
  availableSubregions: string[];
  subregionLabel: string;
  onToggleCategory: (cat: ProductCategory) => void;
  onToggleShopType: (type: ShopType) => void;
  onToggleDepartment: (dept: ShopDepartment) => void;
  onToggleOpenNow: (next: boolean) => void;
  onToggleOnlyFavorites: (next: boolean) => void;
  onToggleOnlyVisited: (next: boolean) => void;
  onToggleAroundMe: () => void;
  onSelectMaxDistanceKm: (km: number | null) => void;
  onClearAll: () => void;
}

const RADIUS_CHOICES: readonly (number | null)[] = [1, 2, 5, 10, null];
const COUNT_FORMATTER = new Intl.NumberFormat('fr-FR');

export function FilterDialog({
  open,
  onClose,
  criteria,
  hasGps,
  aroundMeActive,
  aroundMePending,
  resultCount,
  availableSubregions,
  subregionLabel,
  onToggleCategory,
  onToggleShopType,
  onToggleDepartment,
  onToggleOpenNow,
  onToggleOnlyFavorites,
  onToggleOnlyVisited,
  onToggleAroundMe,
  onSelectMaxDistanceKm,
  onClearAll,
}: FilterDialogProps) {
  const titleId = useId();
  const openNowDescId = useId();
  const aroundMeDescId = useId();

  return (
    <ModalDialog open={open} onClose={onClose} variant="sheet" ariaLabelledBy={titleId}>
      <div className="filter-dialog__header">
        <h2 id={titleId} className="filter-dialog__title">
          Filtres
        </h2>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 44, height: 44, border: 'none', background: 'transparent' }}
          onClick={onClose}
          aria-label="Fermer les filtres"
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="filter-dialog__body">
        <section>
          <h3 className="filter-section__heading">Horaires &amp; sélection personnelle</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="switch-row">
              <div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>Ouvert maintenant</div>
                <div id={openNowDescId} style={{ fontSize: 12, color: 'var(--color-muted)' }}>
                  Affiche uniquement les boutiques aux horaires confirmés et lisibles.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={criteria.openNow}
                aria-label="Ouvert maintenant"
                aria-describedby={openNowDescId}
                className={`trouve-switch ${criteria.openNow ? 'trouve-switch--on' : ''}`}
                onClick={() => onToggleOpenNow(!criteria.openNow)}
              >
                <span className="trouve-switch__thumb" />
              </button>
            </div>

            <div className="filter-grid-2">
              <button
                type="button"
                className={`filter-option-btn ${criteria.onlyFavorites ? 'filter-option-btn--selected' : ''}`}
                aria-pressed={criteria.onlyFavorites}
                onClick={() => onToggleOnlyFavorites(!criteria.onlyFavorites)}
              >
                {criteria.onlyFavorites && <Check size={14} aria-hidden="true" />}
                <span>Favoris uniquement</span>
              </button>

              <button
                type="button"
                className={`filter-option-btn ${criteria.onlyVisited ? 'filter-option-btn--selected' : ''}`}
                aria-pressed={criteria.onlyVisited}
                onClick={() => onToggleOnlyVisited(!criteria.onlyVisited)}
              >
                {criteria.onlyVisited && <Check size={14} aria-hidden="true" />}
                <span>Déjà visitées</span>
              </button>
            </div>
          </div>
        </section>

        <section>
          <h3 className="filter-section__heading">Autour de moi (GPS)</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="switch-row">
              <div>
                <div style={{ fontSize: 14, fontWeight: 500 }}>
                  {aroundMePending ? 'Localisation en cours…' : 'Filtrer autour de moi'}
                </div>
                <div id={aroundMeDescId} style={{ fontSize: 12, color: 'var(--color-muted)' }}>
                  Limite les résultats à un rayon autour de votre position GPS.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={aroundMeActive}
                aria-label="Filtrer autour de moi"
                aria-describedby={aroundMeDescId}
                className={`trouve-switch ${aroundMeActive ? 'trouve-switch--on' : ''}`}
                onClick={onToggleAroundMe}
              >
                <span className="trouve-switch__thumb" />
              </button>
            </div>

            <div className="dept-chips">
              {RADIUS_CHOICES.map((km) => {
                const selected = criteria.maxDistanceKm === km;
                const label = km === null ? 'Toute la zone' : `${km} km`;
                return (
                  <button
                    key={km ?? 'all'}
                    type="button"
                    className={`dept-chip ${selected ? 'dept-chip--selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => onSelectMaxDistanceKm(km)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          {!hasGps && (
            <p style={{ fontSize: 12, color: 'var(--color-muted)', margin: '8px 0 0' }}>
              Sélectionner un rayon demandera l&apos;accès à votre position GPS.
            </p>
          )}
        </section>

        <section>
          <h3 className="filter-section__heading">Catégories</h3>
          <div className="filter-grid-2">
            {PRODUCT_CATEGORIES.map((cat) => {
              const selected = criteria.categories.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  className={`filter-option-btn ${selected ? 'filter-option-btn--selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => onToggleCategory(cat.id)}
                >
                  {selected && <Check size={14} aria-hidden="true" />}
                  <span>{cat.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="filter-section__heading">Types de boutiques</h3>
          <div className="filter-grid-2">
            {SHOP_TYPES.map((type) => {
              const selected = criteria.shopTypes.includes(type.id);
              return (
                <button
                  key={type.id}
                  type="button"
                  className={`filter-option-btn ${selected ? 'filter-option-btn--selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => onToggleShopType(type.id)}
                >
                  {selected && <Check size={14} aria-hidden="true" />}
                  <span>{type.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {availableSubregions.length > 1 && (
          <section>
            <h3 className="filter-section__heading">{subregionLabel}</h3>
            <div className="dept-chips">
              {availableSubregions.map((code) => {
                const selected = criteria.departments.includes(code);
                const label = getSubregionLabel(code);
                return (
                  <button
                    key={code}
                    type="button"
                    className={`dept-chip ${selected ? 'dept-chip--selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => onToggleDepartment(code)}
                  >
                    <span>{code}</span>
                    {label !== code && <span style={{ opacity: 0.78 }}>{label}</span>}
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <div className="filter-dialog__footer">
        <button
          type="button"
          className="btn-secondary"
          style={{ minHeight: 48 }}
          onClick={onClearAll}
        >
          Tout effacer
        </button>

        <button
          type="button"
          className="btn-accent"
          style={{ flex: 1 }}
          onClick={onClose}
        >
          Voir {COUNT_FORMATTER.format(resultCount)} {resultCount <= 1 ? 'boutique' : 'boutiques'}
        </button>
      </div>
    </ModalDialog>
  );
}

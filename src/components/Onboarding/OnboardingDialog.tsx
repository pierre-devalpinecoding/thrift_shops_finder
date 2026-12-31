import { useId } from 'react';
import { MapPin } from 'lucide-react';
import { ModalDialog } from '../ModalDialog';

interface OnboardingDialogProps {
  open: boolean;
  onEnableLocation: () => void;
  onContinueWithoutLocation: () => void;
}

export function OnboardingDialog({
  open,
  onEnableLocation,
  onContinueWithoutLocation,
}: OnboardingDialogProps) {
  const titleId = useId();

  return (
    <ModalDialog
      open={open}
      onClose={onContinueWithoutLocation}
      ariaLabelledBy={titleId}
    >
      <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="eyebrow-tag">TROUVÉ · Paris · Genève · Lausanne</div>

        <h2
          id={titleId}
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 26,
            lineHeight: 1.18,
            fontWeight: 600,
            margin: 0,
          }}
        >
          Chinez autour de vous
        </h2>

        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--color-muted)' }}>
          Découvrez les friperies, ressourceries, Emmaüs et boutiques vintage de Paris &amp; Île-de-France, Genève et Lausanne.
        </p>

        <div
          style={{
            display: 'flex',
            gap: 10,
            padding: 12,
            borderRadius: 'var(--radius-control)',
            background: 'var(--color-surface-muted)',
            border: '1px solid var(--color-border)',
            fontSize: 13,
            lineHeight: 1.45,
          }}
        >
          <MapPin
            size={18}
            color="var(--color-accent)"
            style={{ flexShrink: 0, marginTop: 2 }}
            aria-hidden="true"
          />
          <span>
            Activez votre localisation pour sélectionner automatiquement votre zone, afficher les boutiques les plus proches et calculer les distances. Vous pouvez aussi changer de zone manuellement à tout moment en haut de l&apos;écran.
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
          <button type="button" className="btn-accent" onClick={onEnableLocation}>
            <MapPin size={16} aria-hidden="true" />
            <span>Activer ma localisation</span>
          </button>

          <button
            type="button"
            className="btn-secondary"
            style={{ minHeight: 48 }}
            onClick={onContinueWithoutLocation}
          >
            Continuer sans localisation
          </button>
        </div>
      </div>
    </ModalDialog>
  );
}

import { useId } from 'react';
import { MapPin, Sparkles } from 'lucide-react';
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sparkles size={18} color="var(--color-accent)" aria-hidden="true" />
          <span className="eyebrow-tag">TROUVÉ · Paris · Genève · Lausanne</span>
        </div>

        <h2
          id={titleId}
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 28,
            lineHeight: 1.12,
            fontWeight: 400,
            margin: 0,
          }}
        >
          Chinez autour de vous
        </h2>

        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: 'var(--color-muted)' }}>
          Découvrez les friperies, ressourceries, Emmaüs et boutiques vintage de Paris &amp; Île-de-France, Genève et Lausanne.
        </p>

        <div
          style={{
            display: 'flex',
            gap: 10,
            padding: 12,
            borderRadius: 'var(--radius-md)',
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            fontSize: 12,
            lineHeight: 1.45,
          }}
        >
          <MapPin size={18} color="var(--color-accent)" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
          <span>
            Activez votre localisation pour sélectionner automatiquement votre zone, afficher les boutiques les plus proches et calculer les distances. Vous pouvez aussi changer de zone manuellement à tout moment en haut de l&apos;écran, même sans GPS.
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

import { LOGO, MONOGRAM } from './paths';

/** Logo oficial "BROWTIQUE", em vetor. A cor vem do texto (className="text-bordo"). */
export function Logo({ className = '', title = 'Browtique' }: { className?: string; title?: string }) {
  return (
    <svg viewBox={LOGO.viewBox} className={className} role="img" aria-label={title} fill="currentColor">
      <path d={LOGO.d} fillRule="evenodd" />
    </svg>
  );
}

/** Monograma "B" do logo. */
export function Monogram({ className = '' }: { className?: string }) {
  return (
    <svg viewBox={MONOGRAM.viewBox} className={className} aria-hidden="true" fill="currentColor">
      <path d={MONOGRAM.d} fillRule="evenodd" />
    </svg>
  );
}

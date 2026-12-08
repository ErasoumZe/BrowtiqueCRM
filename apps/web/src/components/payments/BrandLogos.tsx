import { CARD_BRAND_LABELS, CARD_PROVIDER_LABELS, type CardBrand, type CardProvider } from '@browtique/shared';
import { useId, type ReactNode } from 'react';

/**
 * Selos das empresas de maquininha e das bandeiras, desenhados nas cores de cada marca
 * (formato de "selo de pagamento", como nos sites de checkout).
 */

const FONT = "'Helvetica Neue', Arial, sans-serif";

function Badge({ bg, border, title, className, children }: { bg: string; border?: boolean; title: string; className?: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 64 40" role="img" aria-label={title} className={className ?? 'h-8 w-[51px]'}>
      <title>{title}</title>
      <rect x="0.5" y="0.5" width="63" height="39" rx="7" fill={bg} stroke={border ? '#E6E1DC' : 'none'} />
      {children}
    </svg>
  );
}

function Word({
  children,
  color,
  size = 15,
  weight = 800,
  italic,
  y = 25.5,
  spacing = -0.4,
}: {
  children: ReactNode;
  color: string;
  size?: number;
  weight?: number;
  italic?: boolean;
  y?: number;
  spacing?: number;
}) {
  return (
    <text
      x="32"
      y={y}
      textAnchor="middle"
      fill={color}
      fontFamily={FONT}
      fontSize={size}
      fontWeight={weight}
      fontStyle={italic ? 'italic' : undefined}
      letterSpacing={spacing}
    >
      {children}
    </text>
  );
}

function MastercardMark() {
  const clip = useId();
  return (
    <>
      <defs>
        <clipPath id={clip}>
          <circle cx="26" cy="20" r="11" />
        </clipPath>
      </defs>
      <circle cx="26" cy="20" r="11" fill="#EB001B" />
      <circle cx="38" cy="20" r="11" fill="#F79E1B" />
      <circle cx="38" cy="20" r="11" fill="#FF5F00" clipPath={`url(#${clip})`} />
    </>
  );
}

export function CardBrandLogo({ brand, className }: { brand: CardBrand; className?: string }) {
  const title = CARD_BRAND_LABELS[brand];
  switch (brand) {
    case 'visa':
      return (
        <Badge bg="#FFFFFF" border title={title} className={className}>
          <Word color="#1A1F71" size={17} weight={900} italic spacing={0.2} y={26.5}>
            VISA
          </Word>
        </Badge>
      );
    case 'mastercard':
      return (
        <Badge bg="#FFFFFF" border title={title} className={className}>
          <MastercardMark />
        </Badge>
      );
    case 'elo':
      return (
        <Badge bg="#111111" title={title} className={className}>
          <circle cx="17" cy="14" r="3" fill="#FFCB05" />
          <circle cx="13.5" cy="20" r="3" fill="#00A4E0" />
          <circle cx="17" cy="26" r="3" fill="#EF4123" />
          <Word color="#FFFFFF" size={18} weight={800} y={26.5}>
            <tspan dx="6">elo</tspan>
          </Word>
        </Badge>
      );
    case 'hipercard':
      return (
        <Badge bg="#B3131B" title={title} className={className}>
          <Word color="#FFFFFF" size={10.5} weight={800} italic y={24}>
            Hipercard
          </Word>
        </Badge>
      );
    case 'amex':
      return (
        <Badge bg="#2E77BC" title={title} className={className}>
          <Word color="#FFFFFF" size={14} weight={900} spacing={0.6} y={25}>
            AMEX
          </Word>
        </Badge>
      );
  }
}

export function PixLogo({ className }: { className?: string }) {
  return (
    <Badge bg="#FFFFFF" border title="Pix" className={className}>
      <g transform="translate(19 20) rotate(45)">
        <rect x="-6.5" y="-6.5" width="13" height="13" rx="3.2" fill="none" stroke="#32BCAD" strokeWidth="3" />
      </g>
      <text x="29" y="25" fill="#3D3D3D" fontFamily={FONT} fontSize="14" fontWeight="700">
        pix
      </text>
    </Badge>
  );
}

const PROVIDERS: Record<CardProvider, { bg: string; color: string; border?: boolean; render?: () => ReactNode; size?: number }> = {
  stone: { bg: '#00A868', color: '#FFFFFF', size: 15 },
  pagbank: { bg: '#FFD400', color: '#111111', size: 12.5 },
  cielo: { bg: '#FFFFFF', color: '#0094D9', border: true, size: 16 },
  getnet: { bg: '#EC0000', color: '#FFFFFF', size: 14 },
  rede: { bg: '#FF7800', color: '#FFFFFF', size: 16 },
  mercadopago: {
    bg: '#00B1EA',
    color: '#FFFFFF',
    render: () => (
      <>
        <Word color="#FFFFFF" size={10} weight={800} y={18.5} spacing={0}>
          mercado
        </Word>
        <Word color="#FFFFFF" size={10} weight={800} y={29} spacing={0}>
          pago
        </Word>
      </>
    ),
  },
  infinitepay: {
    bg: '#111111',
    color: '#FFFFFF',
    render: () => (
      <Word color="#FFFFFF" size={9.5} weight={800} y={24} spacing={-0.2}>
        infinite<tspan fill="#1FE08C">pay</tspan>
      </Word>
    ),
  },
  ton: { bg: '#00DE7A', color: '#0B0B0B', size: 18 },
  sumup: { bg: '#111111', color: '#FFFFFF', size: 14 },
  safrapay: {
    bg: '#0B2A5B',
    color: '#FFFFFF',
    render: () => (
      <Word color="#FFFFFF" size={11} weight={800} y={24.5} spacing={0}>
        safra<tspan fill="#D2B15C">pay</tspan>
      </Word>
    ),
  },
  outra: {
    bg: '#F2EEEA',
    color: '#6B5F57',
    render: () => (
      <g fill="none" stroke="#8A7D74" strokeWidth="2" strokeLinejoin="round">
        <rect x="20" y="11" width="24" height="18" rx="3" />
        <path d="M20 17h24" />
        <path d="M24 24h6" strokeLinecap="round" />
      </g>
    ),
  },
};

const WORDS: Partial<Record<CardProvider, string>> = {
  stone: 'stone',
  pagbank: 'PagBank',
  cielo: 'cielo',
  getnet: 'getnet',
  rede: 'rede',
  ton: 'ton',
  sumup: 'sumup',
};

export function ProviderLogo({ provider, className }: { provider: CardProvider; className?: string }) {
  const p = PROVIDERS[provider];
  return (
    <Badge bg={p.bg} border={p.border} title={CARD_PROVIDER_LABELS[provider]} className={className}>
      {p.render ? (
        p.render()
      ) : (
        <Word color={p.color} size={p.size}>
          {WORDS[provider]}
        </Word>
      )}
    </Badge>
  );
}

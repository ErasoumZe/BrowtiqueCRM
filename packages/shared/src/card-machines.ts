import { z } from 'zod';

/** Empresas de maquininha mais usadas no Brasil (a logo aparece na tela de Pagamentos). */
export const CARD_PROVIDERS = [
  'stone',
  'pagbank',
  'cielo',
  'getnet',
  'rede',
  'mercadopago',
  'infinitepay',
  'ton',
  'sumup',
  'safrapay',
  'outra',
] as const;
export type CardProvider = (typeof CARD_PROVIDERS)[number];
export const CARD_PROVIDER_LABELS: Record<CardProvider, string> = {
  stone: 'Stone',
  pagbank: 'PagBank',
  cielo: 'Cielo',
  getnet: 'Getnet',
  rede: 'Rede',
  mercadopago: 'Mercado Pago',
  infinitepay: 'InfinitePay',
  ton: 'Ton',
  sumup: 'SumUp',
  safrapay: 'SafraPay',
  outra: 'Outra',
};

/** Bandeiras de cartão. */
export const CARD_BRANDS = ['visa', 'mastercard', 'elo', 'hipercard', 'amex'] as const;
export type CardBrand = (typeof CARD_BRANDS)[number];
export const CARD_BRAND_LABELS: Record<CardBrand, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  elo: 'Elo',
  hipercard: 'Hipercard',
  amex: 'American Express',
};

export const MAX_INSTALLMENTS = 12;

/**
 * Taxas em pontos-base: 199 = 1,99%. `null` = não cadastrada (a maquininha não aceita ou ainda não foi preenchida).
 * Crédito: posição 0 = à vista, 1 = 2x … 11 = 12x.
 */
export interface CardRates {
  pix: number | null;
  debito: Record<CardBrand, number | null>;
  credito: Record<CardBrand, (number | null)[]>;
}

export interface CardMachine {
  id: string;
  name: string;
  provider: CardProvider;
  active: boolean;
  isDefault: boolean;
  /** Até quantas vezes a maquininha parcela. */
  maxInstallments: number;
  /** Mesma taxa em todas as bandeiras (a tela mostra uma coluna só). */
  sameForAllBrands: boolean;
  rates: CardRates;
}

const rate = z.number().int('Taxa inválida.').min(0, 'Taxa inválida.').max(3000, 'Taxa acima de 30%.').nullable();
const brandRecord = <T extends z.ZodType>(item: T) =>
  z.object(Object.fromEntries(CARD_BRANDS.map((b) => [b, item])) as Record<CardBrand, T>);

export const cardRatesSchema = z.object({
  pix: rate,
  debito: brandRecord(rate),
  credito: brandRecord(z.array(rate).length(MAX_INSTALLMENTS)),
});

export const cardMachineSchema = z.object({
  name: z.string().trim().min(2, 'Dê um nome à maquininha.').max(60),
  provider: z.enum(CARD_PROVIDERS, 'Escolha a empresa.'),
  active: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  maxInstallments: z.number().int().min(1).max(MAX_INSTALLMENTS).default(MAX_INSTALLMENTS),
  sameForAllBrands: z.boolean().default(true),
  rates: cardRatesSchema,
});
export type CardMachineInput = z.infer<typeof cardMachineSchema>;

export function emptyRates(): CardRates {
  const debito = {} as CardRates['debito'];
  const credito = {} as CardRates['credito'];
  for (const b of CARD_BRANDS) {
    debito[b] = null;
    credito[b] = Array.from({ length: MAX_INSTALLMENTS }, () => null);
  }
  return { pix: null, debito, credito };
}

/** Forma de pagamento que passa na maquininha. */
export type MachineMethod = 'pix' | 'debito' | 'credito';

/** Taxa da maquininha para uma forma/bandeira/parcelas. `null` = não cadastrada. */
export function rateFor(
  machine: Pick<CardMachine, 'rates' | 'sameForAllBrands' | 'maxInstallments'>,
  method: MachineMethod,
  brand: CardBrand = 'visa',
  installments = 1,
): number | null {
  const b = machine.sameForAllBrands ? 'visa' : brand;
  if (method === 'pix') return machine.rates.pix;
  if (method === 'debito') return machine.rates.debito[b];
  if (installments < 1 || installments > machine.maxInstallments) return null;
  return machine.rates.credito[b][installments - 1] ?? null;
}

/** Quanto a maquininha fica, em centavos. */
export const feeOf = (amountCents: number, rateBp: number): number => Math.round((amountCents * rateBp) / 10_000);

/** Quanto cobrar para cair `netCents` na conta depois da taxa (repassar a taxa à cliente). */
export function grossFor(netCents: number, rateBp: number): number {
  if (rateBp >= 10_000) return netCents;
  let gross = Math.ceil((netCents * 10_000) / (10_000 - rateBp));
  // Ajuste de arredondamento: o líquido nunca fica abaixo do desejado.
  while (gross - feeOf(gross, rateBp) < netCents) gross += 1;
  return gross;
}

/** "1,99%" a partir de pontos-base. */
export const formatRate = (bp: number): string =>
  `${(bp / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

/** "1,99" → 199. Vazio → null. Inválido → undefined. */
export function parseRate(raw: string): number | null | undefined {
  const s = raw.replace('%', '').replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return undefined;
  return Math.round(Number(s) * 100);
}

/** Nome da linha de taxa: "Débito", "Crédito à vista", "3x". */
export function installmentLabel(installments: number): string {
  return installments === 1 ? 'Crédito à vista' : `Crédito ${installments}x`;
}

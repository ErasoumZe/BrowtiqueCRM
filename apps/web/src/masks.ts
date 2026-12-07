const digits = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max);

/** (32) 98525-5306 ou (32) 3215-4000, formatando enquanto digita. Número com "+" fica como está. */
export function maskPhone(value: string): string {
  if (value.trim().startsWith('+')) return value;
  const d = digits(value, 11);
  if (d.length === 0) return '';
  if (d.length <= 2) return `(${d}`;
  const ddd = d.slice(0, 2);
  const rest = d.slice(2);
  if (rest.length <= 4) return `(${ddd}) ${rest}`;
  const split = rest.length === 9 ? 5 : 4;
  return `(${ddd}) ${rest.slice(0, split)}-${rest.slice(split)}`;
}

/** Valor em reais digitado da direita para a esquerda, como em app de banco: "125050" → "R$ 1.250,50". */
export function maskMoney(value: string): string {
  const d = value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 9);
  if (!d) return '';
  return centsToMoney(Number(d));
}

export function centsToMoney(cents: number): string {
  const reais = Math.floor(cents / 100).toLocaleString('pt-BR');
  return `R$ ${reais},${String(cents % 100).padStart(2, '0')}`;
}

export const moneyToCents = (value: string): number => Number(value.replace(/\D/g, '') || 0);

/** 529.982.247-25 */
export function maskCpf(value: string): string {
  const d = digits(value, 11);
  return d
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
}

/** 10/05/1990 */
export function maskBrDate(value: string): string {
  const d = digits(value, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** "10/05/1990" → "1990-05-10"; incompleta → "" (a API responde pedindo a data). */
export function brDateToIso(value: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

export function isoToBrDate(value: string | null): string {
  const m = value ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

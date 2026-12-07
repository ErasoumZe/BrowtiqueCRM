import { searchKey, type ImportRows } from '@browtique/shared';
import Papa from 'papaparse';

export type Cell = string | number | boolean | Date | null | undefined;

export interface ColumnMap {
  name: number;
  phone: number;
  cpf: number;
}

export function parseCsv(text: string): string[][] {
  const result = Papa.parse<string[]>(text.trim(), { skipEmptyLines: true });
  return result.data;
}

/** Lê .xlsx ou .csv e devolve as linhas, com a primeira sendo o cabeçalho. */
export async function readSpreadsheet(file: File): Promise<Cell[][]> {
  if (file.name.toLowerCase().endsWith('.csv')) return parseCsv(await file.text());
  const { readSheet } = await import('read-excel-file/browser');
  return (await readSheet(file)) as Cell[][];
}

const NAME_HINTS = ['nome', 'nomes', 'name', 'cliente', 'contato'];
const PHONE_HINTS = ['telefone', 'numero', 'numeros', 'celular', 'whatsapp', 'phone', 'fone'];

export function guessColumns(header: Cell[]): ColumnMap {
  const keys = header.map((h) => searchKey(String(h ?? '')));
  const find = (hints: string[]) =>
    keys.findIndex((k) => k.split(' ').some((word) => hints.includes(word)));
  const cpf = keys.findIndex((k) => k.split(' ').includes('cpf'));
  const phone = find(PHONE_HINTS);
  const name = keys.findIndex(
    (k, i) => i !== phone && i !== cpf && k.split(' ').some((w) => NAME_HINTS.includes(w)),
  );
  return { name, phone, cpf };
}

const text = (cell: Cell) => (cell === null || cell === undefined ? '' : String(cell).trim());

export function toImportRows(rows: Cell[][], map: ColumnMap): ImportRows['rows'] {
  const out: ImportRows['rows'] = [];
  rows.slice(1).forEach((row, i) => {
    const name = text(row[map.name]);
    const phone = text(row[map.phone]);
    if (!name && !phone) return;
    const cpf = map.cpf >= 0 ? text(row[map.cpf]) : '';
    out.push({ line: i + 2, name, phone, ...(cpf ? { cpf } : {}) });
  });
  return out;
}

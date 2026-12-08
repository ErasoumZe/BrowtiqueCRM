import type { FastifyReply } from 'fastify';

/** Planilha CSV no formato que o Excel em português abre direto (";" e acentos certos). */
export function toCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Evita fórmula injetada ("=", "@", ou "+"/"-" que não sejam só número, como um telefone "+5532…").
    const safe = /^[=@\t\r]/.test(s) || /^[+-](?!\d+$)/.test(s) ? `'${s}` : s;
    return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');
}

export function sendCsv(reply: FastifyReply, fileName: string, csv: string) {
  return reply
    .header('Content-Type', 'text/csv; charset=utf-8')
    .header('Content-Disposition', `attachment; filename="${fileName}"`)
    .send(csv);
}

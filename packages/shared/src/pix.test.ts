import { describe, expect, it } from 'vitest';
import { crc16, normalizePixKey, pixBrCode, pixSettingsSchema } from './pix';

/** Lê o BR Code de volta em campos (id → valor), para conferir a montagem. */
function parse(code: string): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (i < code.length) {
    const id = code.slice(i, i + 2);
    const len = Number(code.slice(i + 2, i + 4));
    out[id] = code.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

describe('Pix copia e cola', () => {
  it('CRC16 confere com o valor de referência do padrão (CCITT-FALSE)', () => {
    expect(crc16('123456789')).toBe('29B1');
  });

  it('monta o código com chave, valor, recebedor, cidade e identificador', () => {
    const code = pixBrCode({
      key: '+5532991181088',
      receiverName: 'Loren Freitas Estética',
      city: 'Juiz de Fora',
      amountCents: 6000,
      txid: 'BTQ-1a2b-3c4d',
    });
    const f = parse(code);
    expect(f['00']).toBe('01');
    expect(parse(f['26']!)).toEqual({ '00': 'br.gov.bcb.pix', '01': '+5532991181088' });
    expect(f['53']).toBe('986');
    expect(f['54']).toBe('60.00');
    expect(f['59']).toBe('Loren Freitas Estetica');
    expect(f['60']).toBe('Juiz de Fora');
    expect(parse(f['62']!)).toEqual({ '05': 'BTQ1a2b3c4d' });
    // O CRC no fim é calculado sobre todo o resto (inclusive "6304").
    expect(code.slice(-4)).toBe(crc16(code.slice(0, -4)));
  });

  it('corta nome (25) e cidade (15) e tira acentos', () => {
    const f = parse(
      pixBrCode({ key: 'a@b.co', receiverName: 'Browtique Sobrancelhas e Estética Avançada', city: 'São João del-Rei Minas', amountCents: 150, txid: '' }),
    );
    expect(f['59']!.length).toBeLessThanOrEqual(25);
    expect(f['60']).toBe('Sao Joao del-Re');
    expect(f['54']).toBe('1.50');
    expect(parse(f['62']!)['05']).toBe('***');
  });

  it('valida e normaliza cada tipo de chave', () => {
    expect(normalizePixKey('telefone', '(32) 99118-1088')).toBe('+5532991181088');
    expect(normalizePixKey('cpf', '529.982.247-25')).toBe('52998224725');
    expect(normalizePixKey('cpf', '111.111.111-11')).toBeNull();
    expect(normalizePixKey('cnpj', '11.222.333/0001-81')).toBe('11222333000181');
    expect(normalizePixKey('cnpj', '11.222.333/0001-82')).toBeNull();
    expect(normalizePixKey('email', 'Studio@Browtique.com')).toBe('studio@browtique.com');
    expect(normalizePixKey('aleatoria', '123E4567-E89B-12D3-A456-426614174000')).toBe('123e4567-e89b-12d3-a456-426614174000');
    expect(normalizePixKey('aleatoria', 'abc')).toBeNull();
  });

  it('configuração recusa chave inválida com mensagem clara', () => {
    const r = pixSettingsSchema.safeParse({ keyType: 'cpf', key: '123', receiverName: 'Loren', city: 'Juiz de Fora' });
    expect(r.error?.issues[0]?.message).toBe('CPF inválido para chave Pix.');
  });
});

import { describe, expect, it } from 'vitest';
import { oggCrc, opusSamples, readWebmOpus, toVoiceNote, writeOggOpus } from '../src/modules/whatsapp/voice';
import { chromeWebm, opusHead, packets } from './webm-fixture';

// ---------- Lê o Ogg de volta ----------
function readOgg(buf: Buffer) {
  const pages: { flags: number; granule: bigint; seq: number; packets: Buffer[]; crcOk: boolean }[] = [];
  let pos = 0;
  while (pos < buf.length) {
    expect(buf.toString('latin1', pos, pos + 4)).toBe('OggS');
    const nseg = buf[pos + 26]!;
    const lacing = [...buf.subarray(pos + 27, pos + 27 + nseg)];
    const len = lacing.reduce((a, b) => a + b, 0);
    const pageBuf = Buffer.from(buf.subarray(pos, pos + 27 + nseg + len));
    const crc = pageBuf.readUInt32LE(22);
    pageBuf.writeUInt32LE(0, 22);
    const packetsOut: Buffer[] = [];
    let off = pos + 27 + nseg;
    let cur: Buffer[] = [];
    for (const l of lacing) {
      cur.push(buf.subarray(off, off + l));
      off += l;
      if (l < 255) {
        packetsOut.push(Buffer.concat(cur));
        cur = [];
      }
    }
    pages.push({ flags: buf[pos + 5]!, granule: buf.readBigInt64LE(pos + 6), seq: buf.readUInt32LE(pos + 18), packets: packetsOut, crcOk: oggCrc(pageBuf) === crc });
    pos += 27 + nseg + len;
  }
  return pages;
}

describe('mensagem de voz (WebM → Ogg)', () => {
  it('lê os pacotes Opus e o cabeçalho do WebM do navegador (com tamanhos desconhecidos)', () => {
    const track = readWebmOpus(chromeWebm());
    expect(track.head?.equals(opusHead)).toBe(true);
    expect(track.packets.map((p) => p.length)).toEqual([4, 301, 2]);
  });

  it('calcula a duração do pacote Opus pelo byte TOC', () => {
    expect(opusSamples(Buffer.from([0xf8]))).toBe(960); // CELT 20 ms
    expect(opusSamples(Buffer.from([0x08]))).toBe(960); // SILK 20 ms
    expect(opusSamples(Buffer.from([0xf9]))).toBe(1920); // 2 quadros de 20 ms
    expect(opusSamples(Buffer.from([0xfb, 0x03]))).toBe(2880); // código 3, 3 quadros
  });

  it('gera um Ogg/Opus válido: cabeçalhos, pacotes iguais, CRC e posição final', () => {
    const { data, seconds } = toVoiceNote(chromeWebm());
    const pages = readOgg(data);
    expect(pages.every((p) => p.crcOk)).toBe(true);
    expect(pages[0]!.flags & 0x02).toBe(2); // início do fluxo
    expect(pages[0]!.packets[0]!.equals(opusHead)).toBe(true);
    expect(pages[1]!.packets[0]!.toString('latin1', 0, 8)).toBe('OpusTags');
    const audio = pages.slice(2);
    expect(audio.flatMap((p) => p.packets).map((p) => p.length)).toEqual([4, 301, 2]);
    expect(audio.at(-1)!.flags & 0x04).toBe(4); // fim do fluxo
    expect(audio.at(-1)!.granule).toBe(3n * 960n);
    expect(pages.map((p) => p.seq)).toEqual(pages.map((_, i) => i));
    expect(seconds).toBe(1);
  });

  it('Ogg que já chega pronto (Firefox) passa direto; formato estranho é recusado', () => {
    const ogg = writeOggOpus({ head: null, packets }).data;
    expect(toVoiceNote(ogg).data).toBe(ogg);
    expect(() => toVoiceNote(Buffer.from('RIFF....WAVE'))).toThrow('não reconhecido');
  });

  it('muitos pacotes viram várias páginas, todas válidas', () => {
    const many = Array.from({ length: 180 }, (_, i) => Buffer.from([0xf8, i & 0xff, 1, 2]));
    const pages = readOgg(writeOggOpus({ head: opusHead, packets: many }).data);
    expect(pages.length).toBeGreaterThan(4);
    expect(pages.every((p) => p.crcOk)).toBe(true);
    expect(pages.slice(2).flatMap((p) => p.packets)).toHaveLength(180);
    expect(pages.at(-1)!.granule).toBe(180n * 960n);
  });
});

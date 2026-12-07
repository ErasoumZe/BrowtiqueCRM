/**
 * Mensagem de voz: o navegador grava em WebM/Opus, mas o WhatsApp só toca como "áudio de voz"
 * o formato Ogg/Opus. O som (Opus) é o mesmo; aqui só trocamos a "embalagem" (WebM → Ogg),
 * sem reprocessar o áudio e sem depender de programas externos como o ffmpeg.
 */

// ---------- Leitura do WebM (EBML) ----------

const ID = {
  Segment: 0x18538067,
  Cluster: 0x1f43b675,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  CodecPrivate: 0x63a2,
  CodecID: 0x86,
  BlockGroup: 0xa0,
  Block: 0xa1,
  SimpleBlock: 0xa3,
};
const MASTERS = new Set([ID.Segment, ID.Cluster, ID.Tracks, ID.TrackEntry, ID.BlockGroup]);

/** Número de tamanho variável do EBML. `keepMarker` mantém o bit marcador (ids). */
function readVint(buf: Buffer, pos: number, keepMarker: boolean): { value: number; length: number; unknown: boolean } {
  const first = buf[pos];
  if (first === undefined) throw new Error('WebM cortado.');
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && !(first & mask)) {
    length++;
    mask >>= 1;
  }
  if (length > 8) throw new Error('WebM inválido.');
  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < length; i++) {
    const b = buf[pos + i];
    if (b === undefined) throw new Error('WebM cortado.');
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return { value, length, unknown: !keepMarker && allOnes };
}

export interface OpusTrack {
  /** Cabeçalho "OpusHead" que veio no WebM (pode faltar). */
  head: Buffer | null;
  packets: Buffer[];
}

export function readWebmOpus(buf: Buffer): OpusTrack {
  let pos = 0;
  let head: Buffer | null = null;
  let codec = '';
  const packets: Buffer[] = [];
  while (pos < buf.length) {
    const id = readVint(buf, pos, true);
    const size = readVint(buf, pos + id.length, false);
    const start = pos + id.length + size.length;
    // Elementos "pai" (inclusive os de tamanho desconhecido que o MediaRecorder grava): entra neles.
    if (MASTERS.has(id.value)) {
      pos = start;
      continue;
    }
    if (size.unknown) throw new Error('WebM com tamanho desconhecido onde não deveria.');
    const end = start + size.value;
    if (id.value === ID.CodecPrivate) head = buf.subarray(start, end);
    else if (id.value === ID.CodecID) codec = buf.toString('latin1', start, end);
    else if (id.value === ID.SimpleBlock || id.value === ID.Block) {
      const track = readVint(buf, start, false);
      const flags = buf[start + track.length + 2]!;
      if (flags & 0x06) throw new Error('Gravação com "lacing" não é suportada.');
      packets.push(buf.subarray(start + track.length + 3, end));
    }
    pos = end;
  }
  if (codec && codec !== 'A_OPUS') throw new Error(`A gravação não está em Opus (${codec}).`);
  if (packets.length === 0) throw new Error('A gravação está vazia.');
  return { head: head && head.subarray(0, 8).toString('latin1') === 'OpusHead' ? head : null, packets };
}

// ---------- Escrita do Ogg ----------

/** Quantas amostras (a 48 kHz) tem um pacote Opus, pelo byte TOC. */
export function opusSamples(packet: Buffer): number {
  const toc = packet[0] ?? 0;
  const config = toc >> 3;
  const frameMs =
    config < 12 ? [10, 20, 40, 60][config % 4]! : config < 16 ? [10, 20][config % 2]! : [2.5, 5, 10, 20][config % 4]!;
  const code = toc & 3;
  const frames = code === 0 ? 1 : code === 3 ? (packet[1] ?? 0) & 0x3f : 2;
  return Math.round(frames * frameMs * 48);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    table[i] = r >>> 0;
  }
  return table;
})();

/** CRC32 do Ogg (polinômio 0x04c11db7, sem reflexão). */
export function oggCrc(data: Buffer): number {
  let crc = 0;
  for (const byte of data) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ byte) & 0xff]!) >>> 0;
  return crc >>> 0;
}

function page(packets: Buffer[], opts: { serial: number; seq: number; granule: bigint; bos?: boolean; eos?: boolean }): Buffer {
  const lacing: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n);
  }
  const header = Buffer.alloc(27 + lacing.length);
  header.write('OggS', 0, 'latin1');
  header[4] = 0;
  header[5] = (opts.bos ? 0x02 : 0) | (opts.eos ? 0x04 : 0);
  header.writeBigInt64LE(opts.granule, 6);
  header.writeUInt32LE(opts.serial, 14);
  header.writeUInt32LE(opts.seq, 18);
  header.writeUInt32LE(0, 22);
  header[26] = lacing.length;
  lacing.forEach((v, i) => (header[27 + i] = v));
  const out = Buffer.concat([header, ...packets]);
  out.writeUInt32LE(oggCrc(out), 22);
  return out;
}

function defaultOpusHead(): Buffer {
  const h = Buffer.alloc(19);
  h.write('OpusHead', 0, 'latin1');
  h[8] = 1; // versão
  h[9] = 1; // mono (gravação de voz)
  h.writeUInt16LE(312, 10); // pre-skip padrão do encoder
  h.writeUInt32LE(48000, 12);
  h.writeInt16LE(0, 16);
  h[18] = 0;
  return h;
}

function opusTags(): Buffer {
  const vendor = Buffer.from('Browtique CRM', 'utf8');
  const t = Buffer.alloc(8 + 4 + vendor.length + 4);
  t.write('OpusTags', 0, 'latin1');
  t.writeUInt32LE(vendor.length, 8);
  vendor.copy(t, 12);
  t.writeUInt32LE(0, 12 + vendor.length);
  return t;
}

export function writeOggOpus(track: OpusTrack, serial = 0x42524f57): { data: Buffer; seconds: number } {
  const head = track.head ?? defaultOpusHead();
  const preSkip = head.readUInt16LE(10);
  const pages: Buffer[] = [
    page([head], { serial, seq: 0, granule: 0n, bos: true }),
    page([opusTags()], { serial, seq: 1, granule: 0n }),
  ];
  let seq = 2;
  let granule = 0;
  let batch: Buffer[] = [];
  let segments = 0;
  const flush = (eos: boolean) => {
    pages.push(page(batch, { serial, seq: seq++, granule: BigInt(granule), eos }));
    batch = [];
    segments = 0;
  };
  track.packets.forEach((p, i) => {
    const need = Math.floor(p.length / 255) + 1;
    if (segments + need > 255 || batch.length >= 50) flush(false);
    batch.push(p);
    segments += need;
    granule += opusSamples(p);
    if (i === track.packets.length - 1) flush(true);
  });
  return { data: Buffer.concat(pages), seconds: Math.max(1, Math.round((granule - preSkip) / 48000)) };
}

/** WebM/Opus do navegador → Ogg/Opus de mensagem de voz. Ogg que já chega (Firefox) passa direto. */
export function toVoiceNote(data: Buffer): { data: Buffer; seconds: number | null } {
  if (data.subarray(0, 4).toString('latin1') === 'OggS') return { data, seconds: null };
  if (data.readUInt32BE(0) !== 0x1a45dfa3) throw new Error('Formato de gravação não reconhecido.');
  return writeOggOpus(readWebmOpus(data));
}

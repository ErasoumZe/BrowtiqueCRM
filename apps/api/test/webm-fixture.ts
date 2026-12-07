/** WebM igual ao que o MediaRecorder do Chrome grava (para testar a mensagem de voz). */
// ---------- Monta um WebM como o do MediaRecorder do Chrome ----------
const idBytes = (id: number) => {
  const out: number[] = [];
  let v = id;
  while (v > 0) {
    out.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  return Buffer.from(out);
};
const sizeBytes = (n: number) => Buffer.from([0x10, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]); // vint de 4 bytes
const UNKNOWN = Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
const el = (id: number, body: Buffer) => Buffer.concat([idBytes(id), sizeBytes(body.length), body]);
const unknownEl = (id: number, body: Buffer) => Buffer.concat([idBytes(id), UNKNOWN, body]);

export const opusHead = (() => {
  const h = Buffer.alloc(19);
  h.write('OpusHead', 0, 'latin1');
  h[8] = 1;
  h[9] = 1;
  h.writeUInt16LE(3840, 10);
  h.writeUInt32LE(48000, 12);
  return h;
})();

// Pacotes Opus CELT de 20 ms (config 31 → TOC 0xF8), com tamanhos variados (um maior que 255).
export const packets = [Buffer.from([0xf8, 1, 2, 3]), Buffer.concat([Buffer.from([0xf8]), Buffer.alloc(300, 7)]), Buffer.from([0xf8, 9])];
const simpleBlock = (p: Buffer, t: number) => el(0xa3, Buffer.concat([Buffer.from([0x81, (t >> 8) & 0xff, t & 0xff, 0x80]), p]));

export function chromeWebm(): Buffer {
  const ebmlHeader = el(0x1a45dfa3, el(0x4282, Buffer.from('webm')));
  const tracks = el(0x1654ae6b, el(0xae, Buffer.concat([el(0x86, Buffer.from('A_OPUS')), el(0x63a2, opusHead)])));
  const cluster = unknownEl(0x1f43b675, Buffer.concat([el(0xe7, Buffer.from([0])), ...packets.map((p, i) => simpleBlock(p, i * 20))]));
  return Buffer.concat([ebmlHeader, unknownEl(0x18538067, Buffer.concat([tracks, cluster]))]);
}


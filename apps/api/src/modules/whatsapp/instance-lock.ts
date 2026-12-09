import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Trava para só UMA cópia do sistema usar a sessão do WhatsApp por vez.
 *
 * Na atualização, o Coolify liga a versão nova antes de desligar a antiga. Se as duas conectarem
 * com a mesma sessão, o WhatsApp derruba as duas e a sessão se perde (precisa ler o QR Code de novo).
 * Com a trava (um arquivo na pasta compartilhada, renovado a cada poucos segundos), a versão nova
 * espera a antiga soltar, ou a trava vencer porque a antiga já parou.
 */
export function createInstanceLock(file: string, opts: { staleMs?: number; beatMs?: number; waitMs?: number } = {}) {
  const staleMs = opts.staleMs ?? 20_000;
  const beatMs = opts.beatMs ?? 5_000;
  const waitMs = opts.waitMs ?? 120_000;
  const me = `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  let beat: NodeJS.Timeout | null = null;

  const read = async (): Promise<{ owner: string; at: number } | null> => {
    try {
      return JSON.parse(await readFile(file, 'utf8')) as { owner: string; at: number };
    } catch {
      return null;
    }
  };
  const write = async () => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify({ owner: me, at: Date.now() }));
  };

  return {
    /** Espera a trava ficar livre (ou vencida) e fica com ela, renovando sozinha. */
    async acquire(onWait?: () => void): Promise<void> {
      const start = Date.now();
      for (;;) {
        const cur = await read();
        const free = !cur || cur.owner === me || Date.now() - cur.at > staleMs;
        if (free || Date.now() - start > waitMs) break;
        onWait?.();
        await new Promise((r) => setTimeout(r, 1500));
      }
      await write();
      if (!beat) {
        beat = setInterval(() => void write().catch(() => {}), beatMs);
        beat.unref?.();
      }
    },
    /** Solta a trava (só se for desta cópia). */
    async release(): Promise<void> {
      if (beat) clearInterval(beat);
      beat = null;
      const cur = await read();
      if (cur?.owner === me) await rm(file, { force: true });
    },
  };
}

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createInstanceLock } from '../src/modules/whatsapp/instance-lock';

let dir: string;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('trava do WhatsApp (uma cópia do sistema por vez)', () => {
  it('a versão nova espera a antiga soltar', async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'trava-'));
    const file = path.join(dir, 'whatsapp.lock');
    const antiga = createInstanceLock(file, { staleMs: 5_000, beatMs: 200 });
    const nova = createInstanceLock(file, { staleMs: 5_000, beatMs: 200 });
    await antiga.acquire();

    let esperou = 0;
    let pegou = false;
    const pedido = nova.acquire(() => esperou++).then(() => (pegou = true));
    await new Promise((r) => setTimeout(r, 1700));
    expect(pegou).toBe(false);
    expect(esperou).toBeGreaterThan(0);

    await antiga.release();
    await pedido;
    expect(pegou).toBe(true);
    await nova.release();
  });

  it('trava vencida (cópia que parou sem soltar) é assumida', async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'trava-'));
    const file = path.join(dir, 'whatsapp.lock');
    const parada = createInstanceLock(file, { staleMs: 300, beatMs: 60_000 });
    await parada.acquire();
    await new Promise((r) => setTimeout(r, 400));
    const nova = createInstanceLock(file, { staleMs: 300, beatMs: 60_000 });
    await nova.acquire();
    await nova.release();
    await parada.release();
  });
});

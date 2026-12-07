import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { makeTestApp, testConfig } from './helpers';

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

describe('frontend estático', () => {
  it('devolve index.html para rotas do app e JSON para rotas da API', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'browtique-web-'));
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>Browtique</title>');
    const { app, db } = await makeTestApp({ ...testConfig, webDistDir: dir });
    cleanup = async () => {
      await app.close();
      await db.close();
      await rm(dir, { recursive: true, force: true });
    };

    const page = await app.inject({ method: 'GET', url: '/usuarias' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<title>Browtique</title>');

    const api = await app.inject({ method: 'GET', url: '/api/nao-existe' });
    expect(api.statusCode).toBe(404);
    expect(api.json().code).toBe('not_found');
  });
});

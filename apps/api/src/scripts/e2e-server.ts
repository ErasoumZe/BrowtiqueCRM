// Servidor descartável para os testes ponta a ponta: banco novo a cada execução,
// com uma admin de teste já com senha.
import { rm } from 'node:fs/promises';
import { buildApp } from '../app';
import { loadConfig } from '../config';
import { createPgliteDb } from '../db/db';
import { migrate } from '../db/migrate';
import { setPassword } from '../modules/auth/auth.repo';
import { hashPassword } from '../modules/auth/password';
import { createUser } from '../modules/users/users.service';
import { createLocalStorage } from '../storage/storage';

const E2E_ADMIN = { name: 'Loren', email: 'loren@browtique.test', password: 'senha-e2e-123' };

const dir = './.data/e2e';
const uploads = './.data/e2e-uploads';
await rm(dir, { recursive: true, force: true });
await rm(uploads, { recursive: true, force: true });
const db = await createPgliteDb(dir);
await migrate(db);
// Os testes entram e saem muitas vezes por minuto: sem o limite de tentativas de login.
// Webhook com segredo de teste: os testes simulam o que chega do WhatsApp (grupo, edição, online, áudio…).
const base = loadConfig();
const config = { ...base, loginMaxPerMinute: 10_000, whatsapp: { ...base.whatsapp, webhookSecret: 'segredo-e2e' } };
// IA falsa (nunca chama a de verdade nos testes): transcreve qualquer áudio com um texto fixo.
const fakeAi = {
  complete: async () => 'ok',
  transcribe: async () => 'Oi, queria marcar henna no sábado',
};
const { user } = await createUser(db, config, null, {
  name: E2E_ADMIN.name,
  email: E2E_ADMIN.email,
  role: 'admin',
});
await setPassword(db, user.id, await hashPassword(E2E_ADMIN.password));
const app = await buildApp({ db, config, storage: createLocalStorage(uploads), ai: fakeAi });
await app.listen({ port: 3333, host: '127.0.0.1' });

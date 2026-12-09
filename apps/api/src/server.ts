import { buildApp } from './app';
import { loadConfig } from './config';
import { createDbFromEnv } from './db/db';
import { migrate } from './db/migrate';
import { createStorageFromEnv } from './storage/storage';

const config = loadConfig();
const db = await createDbFromEnv();
await migrate(db);
const app = await buildApp({ db, config, storage: createStorageFromEnv(), logger: true });
await app.listen({ port: Number(process.env.PORT ?? 3333), host: '0.0.0.0' });

// Ao desligar (atualização no Coolify), fecha direito: solta o WhatsApp na hora para a versão nova assumir.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    app.log.info(`[servidor] ${signal}: encerrando`);
    setTimeout(() => process.exit(0), 8000).unref();
    void app.close().finally(() => process.exit(0));
  });
}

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

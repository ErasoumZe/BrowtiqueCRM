import { buildApp } from './app';
import { loadConfig } from './config';
import { createDbFromEnv } from './db/db';
import { migrate } from './db/migrate';

const config = loadConfig();
const db = await createDbFromEnv();
await migrate(db);
const app = await buildApp({ db, config, logger: true });
await app.listen({ port: Number(process.env.PORT ?? 3333), host: '0.0.0.0' });

import type { Config } from './config';
import type { Db } from './db/db';

export interface Ctx {
  db: Db;
  config: Config;
}

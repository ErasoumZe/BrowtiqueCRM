import type { Config } from './config';
import type { Db } from './db/db';
import type { Storage } from './storage/storage';

export interface Ctx {
  db: Db;
  config: Config;
  storage: Storage;
}

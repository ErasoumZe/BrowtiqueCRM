import { createUserSchema, passwordSchema } from '@browtique/shared';
import { loadConfig } from '../config';
import { createDbFromEnv } from '../db/db';
import { migrate } from '../db/migrate';
import { setPassword } from '../modules/auth/auth.repo';
import { hashPassword } from '../modules/auth/password';
import { createUser } from '../modules/users/users.service';

const [name, email, password] = process.argv.slice(2);
if (!name || !email) {
  console.error('Uso: npm run create-admin -w @browtique/api -- "Nome" email@exemplo.com [senha]');
  process.exit(1);
}

const db = await createDbFromEnv();
try {
  await migrate(db);
  const input = createUserSchema.parse({ name, email, role: 'admin' });
  const { user, inviteUrl } = await createUser(db, loadConfig(), null, input);
  if (password) {
    await setPassword(db, user.id, await hashPassword(passwordSchema.parse(password)));
    console.log(`Admin ${user.email} criada com senha.`);
  } else {
    console.log(`Admin ${user.email} criada. Link para criar a senha (72 h):\n${inviteUrl}`);
  }
} finally {
  await db.close();
}

import type { CreateUserInput, Role, UpdateUserInput, UserSummary } from '@browtique/shared';
import type { Db } from '../../db/db';

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  has_password: boolean;
  created_at: Date;
}

const COLUMNS =
  'id, name, email, role, active, password_hash IS NOT NULL AS has_password, created_at';

const toSummary = (r: UserRow): UserSummary => ({
  id: r.id,
  name: r.name,
  email: r.email,
  role: r.role,
  active: r.active,
  hasPassword: r.has_password,
  createdAt: new Date(r.created_at).toISOString(),
});

export async function listUsers(db: Db): Promise<UserSummary[]> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users ORDER BY lower(name)`);
  return rows.map(toSummary);
}

export async function findUser(db: Db, id: string): Promise<UserSummary | null> {
  const { rows } = await db.query<UserRow>(`SELECT ${COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] ? toSummary(rows[0]) : null;
}

export async function emailExists(db: Db, email: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
  return rows.length > 0;
}

export async function insertUser(db: Db, input: CreateUserInput): Promise<UserSummary> {
  const { rows } = await db.query<UserRow>(
    `INSERT INTO users (name, email, role) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
    [input.name, input.email, input.role],
  );
  return toSummary(rows[0]!);
}

/** Bloqueia as outras admins ativas até o fim da transação e devolve quantas são. */
export async function lockOtherActiveAdmins(db: Db, excludeId: string): Promise<number> {
  const { rows } = await db.query(
    `SELECT id FROM users WHERE role = 'admin' AND active AND id <> $1 FOR UPDATE`,
    [excludeId],
  );
  return rows.length;
}

export async function setUserFields(db: Db, id: string, input: UpdateUserInput): Promise<void> {
  await db.query(
    `UPDATE users SET role = COALESCE($2::text, role), active = COALESCE($3::boolean, active)
      WHERE id = $1`,
    [id, input.role ?? null, input.active ?? null],
  );
}

import type { Role, UserSummary } from '@browtique/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Alert, Button, Field, PageTitle } from '../components/ui';

function InviteBox({ url, onClose }: { url: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mb-6 rounded-xl bg-white p-4 ring-1 ring-dourado">
      <p className="text-sm font-medium">
        Envie este link para a pessoa criar a senha. Ele vale por 72 horas.
      </p>
      <p data-testid="invite-url" className="mt-2 break-all rounded bg-offwhite p-2 font-mono text-xs">
        {url}
      </p>
      <div className="mt-3 flex gap-2">
        <Button onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}>
          {copied ? 'Copiado' : 'Copiar link'}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>
  );
}

export function UsersPage() {
  const { me } = useAuth();
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers(await api<UserSummary[]>('/users'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function onCreate(e: FormEvent) {
    e.preventDefault();
    void run(async () => {
      const res = await api<{ inviteUrl: string }>('/users', {
        method: 'POST',
        body: { name, email, role },
      });
      setInviteUrl(res.inviteUrl);
      setName('');
      setEmail('');
      setRole('user');
    });
  }

  const patch = (id: string, body: { role?: Role; active?: boolean }) =>
    run(async () => {
      await api(`/users/${id}`, { method: 'PATCH', body });
    });

  const resetLink = (id: string) =>
    run(async () => {
      const res = await api<{ inviteUrl: string }>(`/users/${id}/reset-link`, { method: 'POST' });
      setInviteUrl(res.inviteUrl);
    });

  return (
    <section className="max-w-4xl">
      <PageTitle>Usuárias</PageTitle>
      {error && <Alert>{error}</Alert>}
      {inviteUrl && <InviteBox url={inviteUrl} onClose={() => setInviteUrl(null)} />}

      <form onSubmit={onCreate} className="mb-8 rounded-xl bg-white p-4 ring-1 ring-linha">
        <h2 className="mb-3 font-medium">Nova usuária</h2>
        <div className="grid gap-x-4 sm:grid-cols-3">
          <Field label="Nome" required value={name} onChange={(e) => setName(e.target.value)} />
          <Field
            label="E-mail"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label className="mb-4 block text-sm">
            <span className="mb-1 block font-medium text-preto/80">Perfil</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full rounded-lg border border-linha bg-white px-3 py-2 outline-none focus:border-dourado focus:ring-2 focus:ring-dourado/30"
            >
              <option value="user">Usuária</option>
              <option value="admin">Admin</option>
            </select>
          </label>
        </div>
        <Button type="submit" disabled={busy}>
          Cadastrar e gerar convite
        </Button>
      </form>

      <ul className="divide-y divide-linha rounded-xl bg-white ring-1 ring-linha">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-48 flex-1">
              <p className={`font-medium ${u.active ? '' : 'text-preto/40 line-through'}`}>
                {u.name}
              </p>
              <p className="text-sm text-preto/60">
                {u.email} · {u.role === 'admin' ? 'Admin' : 'Usuária'}
                {!u.hasPassword && ' · aguardando criar senha'}
                {!u.active && ' · desativada'}
              </p>
            </div>
            {u.id !== me?.id && (
              <div className="flex flex-wrap gap-2">
                {u.active && (
                  <Button variant="ghost" disabled={busy} onClick={() => void resetLink(u.id)}>
                    Gerar link de senha
                  </Button>
                )}
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void patch(u.id, { role: u.role === 'admin' ? 'user' : 'admin' })}
                >
                  {u.role === 'admin' ? 'Tornar usuária' : 'Tornar admin'}
                </Button>
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void patch(u.id, { active: !u.active })}
                >
                  {u.active ? 'Desativar' : 'Reativar'}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

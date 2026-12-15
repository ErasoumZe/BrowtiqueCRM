import type { Role, UserSummary } from '@browtique/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { Select } from '../components/Modal';
import { Alert, Button, Field, Initials, PageTitle } from '../components/ui';

interface Invite {
  inviteUrl: string;
  emailSent: boolean;
  email: string;
}

function InviteBox({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const url = invite.inviteUrl;
  return (
    <div className="mb-6 rounded-xl bg-white p-4 ring-1 ring-rosa">
      <p className="text-sm font-medium">
        {invite.emailSent ? (
          <>
            Enviamos o link por e-mail para <b>{invite.email}</b>. Se não chegar (olhe também o spam), copie e mande
            pelo WhatsApp. Ele vale por 72 horas.
          </>
        ) : (
          'Envie este link para a pessoa criar a senha. Ele vale por 72 horas.'
        )}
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
  const [invite, setInvite] = useState<Invite | null>(null);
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
      const res = await api<{ inviteUrl: string; emailSent: boolean }>('/users', {
        method: 'POST',
        body: { name, email, role },
      });
      setInvite({ ...res, email: email.trim().toLowerCase() });
      setName('');
      setEmail('');
      setRole('user');
    });
  }

  const patch = (id: string, body: { role?: Role; active?: boolean }) =>
    run(async () => {
      await api(`/users/${id}`, { method: 'PATCH', body });
    });

  const resetLink = (id: string, userEmail: string) =>
    run(async () => {
      const res = await api<{ inviteUrl: string; emailSent: boolean }>(`/users/${id}/reset-link`, { method: 'POST' });
      setInvite({ ...res, email: userEmail });
    });

  return (
    <section className="max-w-4xl">
      <PageTitle subtitle="Quem acessa o sistema e com qual perfil">Usuárias</PageTitle>
      {error && <Alert>{error}</Alert>}
      {invite && <InviteBox invite={invite} onClose={() => setInvite(null)} />}

      <form onSubmit={onCreate} className="mb-8 card p-4">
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
          <Select label="Perfil" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="user">Usuária</option>
            <option value="admin">Admin</option>
          </Select>
        </div>
        <Button type="submit" disabled={busy}>
          Cadastrar e gerar convite
        </Button>
      </form>

      <ul className="divide-y divide-linha card">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 p-4">
            <Initials name={u.name} />
            <div className="min-w-48 flex-1">
              <p className={`font-medium ${u.active ? '' : 'text-tinta/40 line-through'}`}>
                {u.name}
              </p>
              <p className="text-sm text-tinta/60">
                {u.email} · {u.role === 'admin' ? 'Admin' : 'Usuária'}
                {!u.hasPassword && ' · aguardando criar senha'}
                {!u.active && ' · desativada'}
              </p>
            </div>
            {u.id !== me?.id && (
              <div className="flex flex-wrap gap-2">
                {u.active && (
                  <Button variant="ghost" disabled={busy} onClick={() => void resetLink(u.id, u.email)}>
                    {u.hasPassword ? 'Enviar link de nova senha' : 'Reenviar convite'}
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

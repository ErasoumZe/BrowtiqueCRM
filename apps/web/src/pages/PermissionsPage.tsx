import type { PermissionsView, Screen } from '@browtique/shared';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Alert, Empty, Initials, PageTitle, Switch } from '../components/ui';

export function PermissionsPage() {
  const [view, setView] = useState<PermissionsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    api<PermissionsView>('/permissions')
      .then(setView)
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function toggle(userId: string, screen: Screen, enabled: boolean) {
    setSaving(`${userId}:${screen}`);
    setError(null);
    try {
      setView(await api<PermissionsView>('/permissions', { method: 'PUT', body: { userId, screen, enabled } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  if (!view) return error ? <Alert>{error}</Alert> : <p className="text-tinta/50">Carregando…</p>;

  const users = view.users.filter((u) => u.role === 'user' && u.active);
  const admins = view.users.filter((u) => u.role === 'admin' && u.active);

  return (
    <section className="max-w-4xl">
      <PageTitle
        subtitle={`Ligue as telas que cada pessoa pode ver. ${admins.map((a) => a.name).join(', ')} ${
          admins.length > 1 ? 'veem' : 'vê'
        } tudo como administradora.`}
      >
        Permissões
      </PageTitle>
      {error && <Alert>{error}</Alert>}
      {users.length === 0 ? (
        <Empty icon={<ShieldCheck className="size-8" strokeWidth={1.5} />}>
          Nenhuma usuária ativa além das administradoras. Cadastre a equipe em Usuárias.
        </Empty>
      ) : (
        <div className="space-y-5">
          {users.map((u) => (
            <div key={u.id} className="list-card">
              <div className="flex items-center gap-3 bg-fundo/60 px-4 py-3">
                <Initials name={u.name} className="size-9 text-[13px]" />
                <span className="font-semibold">{u.name}</span>
                <span className="ml-auto text-sm text-tinta/45">
                  {u.screens.length} de {view.screens.length} telas
                </span>
              </div>
              {view.screens.map((screen) => {
                const on = u.screens.includes(screen.id);
                return (
                  <div key={screen.id} className="flex items-center justify-between gap-4 px-4 py-3">
                    <span>{screen.label}</span>
                    <Switch
                      checked={on}
                      label={`${screen.label} para ${u.name}`}
                      disabled={saving === `${u.id}:${screen.id}`}
                      onChange={() => void toggle(u.id, screen.id, !on)}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

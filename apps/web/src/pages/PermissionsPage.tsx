import type { PermissionsView, Screen } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Alert, PageTitle } from '../components/ui';

function Switch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'bg-bordo ring-1 ring-dourado' : 'bg-linha'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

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
    const key = `${userId}:${screen}`;
    setSaving(key);
    setError(null);
    try {
      setView(
        await api<PermissionsView>('/permissions', {
          method: 'PUT',
          body: { userId, screen, enabled },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  if (!view) return error ? <Alert>{error}</Alert> : <p className="text-preto/60">Carregando…</p>;

  const users = view.users.filter((u) => u.role === 'user' && u.active);
  const admins = view.users.filter((u) => u.role === 'admin' && u.active);

  return (
    <section>
      <PageTitle>Permissões</PageTitle>
      <p className="mb-6 text-sm text-preto/70">
        Ligue as telas que cada pessoa pode ver. Administradoras ({admins.map((a) => a.name).join(', ')})
        veem tudo.
      </p>
      {error && <Alert>{error}</Alert>}
      {users.length === 0 ? (
        <p className="text-preto/70">Nenhuma usuária ativa além das administradoras.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-white ring-1 ring-linha">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-linha bg-preto text-offwhite">
                <th className="p-4 text-left font-medium">Tela</th>
                {users.map((u) => (
                  <th key={u.id} className="p-4 text-center font-medium">
                    {u.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.screens.map((screen) => (
                <tr key={screen.id} className="border-b border-linha last:border-0">
                  <td className="p-4">{screen.label}</td>
                  {users.map((u) => {
                    const on = u.screens.includes(screen.id);
                    return (
                      <td key={u.id} className="p-4 text-center">
                        <Switch
                          checked={on}
                          label={`${screen.label} para ${u.name}`}
                          disabled={saving === `${u.id}:${screen.id}`}
                          onChange={() => void toggle(u.id, screen.id, !on)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

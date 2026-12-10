import type { Me } from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { queueIntro } from '../brand/IntroSplash';
import { Alert, AuthCard, Button, Field, PasswordField } from '../components/ui';

export function LoginPage() {
  const { me, setMe } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);

  if (me) return <Navigate to="/" replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const logged = await api<Me>('/auth/login', { method: 'POST', body: { email, password } });
      queueIntro();
      setMe(logged);
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Bem-vinda" subtitle="Entre para acessar o studio">
      <form onSubmit={onSubmit}>
        {error && <Alert>{error}</Alert>}
        <Field
          label="E-mail"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <PasswordField
          label="Senha"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="-mt-2 mb-4 text-right">
          <button
            type="button"
            onClick={() => setForgot(!forgot)}
            aria-expanded={forgot}
            className="text-sm font-medium text-bordo underline-offset-2 hover:underline"
          >
            Esqueceu a senha?
          </button>
        </div>
        {forgot && (
          <Alert tone="info">
            Peça para a administradora do studio: em <b>Usuárias</b>, ela toca em <b>Gerar link de senha</b> e te envia o link
            para criar uma senha nova.
          </Alert>
        )}
        <Button type="submit" size="lg" disabled={busy} className="mt-2 w-full">
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </AuthCard>
  );
}

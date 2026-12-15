import type { Me } from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { api, ApiError, errorMessage } from '../api';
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
  const [forgotState, setForgotState] = useState<'idle' | 'sending' | 'sent' | 'off'>('idle');

  async function onForgot() {
    if (!email.includes('@')) {
      setError('Digite o seu e-mail acima e toque de novo em "Enviar link".');
      return;
    }
    setError(null);
    setForgotState('sending');
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email } });
      setForgotState('sent');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'email_off') setForgotState('off');
      else {
        setError(errorMessage(err));
        setForgotState('idle');
      }
    }
  }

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
        {forgot && forgotState === 'sent' && (
          <Alert tone="info">
            Se <b>{email.trim()}</b> tiver acesso, o link para criar uma senha nova chega em instantes. Olhe também o spam.
            Ele vale por 2 horas.
          </Alert>
        )}
        {forgot && forgotState === 'off' && (
          <Alert tone="info">
            Peça para a administradora do studio: em <b>Usuárias</b>, ela toca em <b>Enviar link de nova senha</b>.
          </Alert>
        )}
        {forgot && (forgotState === 'idle' || forgotState === 'sending') && (
          <div className="mb-4 rounded-xl bg-offwhite p-3 text-sm">
            <p className="mb-2">Digite o seu e-mail acima e receba um link para criar uma senha nova.</p>
            <Button type="button" variant="ghost" disabled={forgotState === 'sending'} onClick={() => void onForgot()}>
              {forgotState === 'sending' ? 'Enviando…' : 'Enviar link'}
            </Button>
          </div>
        )}
        <Button type="submit" size="lg" disabled={busy} className="mt-2 w-full">
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </AuthCard>
  );
}

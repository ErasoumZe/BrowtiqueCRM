import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from './auth';
import { Layout } from './components/Layout';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { ComingSoonPage } from './pages/ComingSoonPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { PermissionsPage } from './pages/PermissionsPage';
import { UsersPage } from './pages/UsersPage';

function AdminOnly({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  if (me?.role !== 'admin') return <p className="text-stone-600">Você não tem acesso a esta tela.</p>;
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/convite/:token" element={<AcceptInvitePage />} />
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/usuarias" element={<AdminOnly><UsersPage /></AdminOnly>} />
            <Route path="/permissoes" element={<AdminOnly><PermissionsPage /></AdminOnly>} />
            <Route path="/agenda" element={<ComingSoonPage screen="agenda" title="Agenda" etapa={3} />} />
            <Route path="/clientes" element={<ComingSoonPage screen="clientes" title="Clientes" etapa={2} />} />
            <Route
              path="/ficha-clinica"
              element={<ComingSoonPage screen="ficha_clinica" title="Ficha clínica" etapa={4} />}
            />
            <Route
              path="/servicos"
              element={<ComingSoonPage screen="servicos_horarios" title="Serviços e horários" etapa={3} />}
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

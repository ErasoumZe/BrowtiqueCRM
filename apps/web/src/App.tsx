import type { Screen } from '@browtique/shared';
import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from './auth';
import { Layout } from './components/Layout';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { AgendaPage } from './pages/AgendaPage';
import { AutomationsPage } from './pages/AutomationsPage';
import { ChatbotPage } from './pages/ChatbotPage';
import { CampaignsPage } from './pages/CampaignsPage';
import { DeskPage } from './pages/DeskPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { GalleryPage } from './pages/GalleryPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ServicesPage } from './pages/ServicesPage';
import { CashPage } from './pages/CashPage';
import { ClientPage } from './pages/ClientPage';
import { ClientsPage } from './pages/ClientsPage';
import { AnamnesisTemplatePage } from './pages/AnamnesisTemplatePage';
import { ClinicalPage } from './pages/ClinicalPage';
import { ClinicalSearchPage } from './pages/ClinicalSearchPage';
import { FunnelPage } from './pages/FunnelPage';
import { HomePage } from './pages/HomePage';
import { ImportClientsPage } from './pages/ImportClientsPage';
import { LoginPage } from './pages/LoginPage';
import { PermissionsPage } from './pages/PermissionsPage';
import { QuickRepliesPage } from './pages/QuickRepliesPage';
import { ReceiptPage } from './pages/ReceiptPage';
import { StockPage } from './pages/StockPage';
import { UsersPage } from './pages/UsersPage';
import { WhatsAppPage } from './pages/WhatsAppPage';

const NoAccess = () => <p className="text-tinta/70">Você não tem acesso a esta tela.</p>;

function AdminOnly({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  return me?.role === 'admin' ? <>{children}</> : <NoAccess />;
}

function ScreenOnly({ screen, children }: { screen: Screen; children: ReactNode }) {
  const { me } = useAuth();
  return me?.screens.includes(screen) ? <>{children}</> : <NoAccess />;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/convite/:token" element={<AcceptInvitePage />} />
          <Route path="/recibo/:id" element={<ReceiptPage />} />
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/usuarias" element={<AdminOnly><UsersPage /></AdminOnly>} />
            <Route path="/permissoes" element={<AdminOnly><PermissionsPage /></AdminOnly>} />
            <Route path="/automacoes" element={<AdminOnly><AutomationsPage /></AdminOnly>} />
            <Route path="/robo" element={<AdminOnly><ChatbotPage /></AdminOnly>} />
            <Route path="/campanhas" element={<AdminOnly><CampaignsPage /></AdminOnly>} />
            <Route path="/atendimento" element={<AdminOnly><DeskPage /></AdminOnly>} />
            <Route path="/integracoes" element={<AdminOnly><IntegrationsPage /></AdminOnly>} />
            <Route path="/galeria" element={<GalleryPage />} />
            <Route path="/pagamentos" element={<AdminOnly><PaymentsPage /></AdminOnly>} />
            <Route path="/clientes" element={<ScreenOnly screen="clientes"><ClientsPage /></ScreenOnly>} />
            <Route path="/clientes/importar" element={<AdminOnly><ImportClientsPage /></AdminOnly>} />
            <Route path="/clientes/:id" element={<ScreenOnly screen="clientes"><ClientPage /></ScreenOnly>} />
            <Route path="/agenda" element={<ScreenOnly screen="agenda"><AgendaPage /></ScreenOnly>} />
            <Route path="/ficha-clinica" element={<ScreenOnly screen="ficha_clinica"><ClinicalSearchPage /></ScreenOnly>} />
            <Route path="/ficha-clinica/perguntas" element={<AdminOnly><AnamnesisTemplatePage /></AdminOnly>} />
            <Route path="/ficha-clinica/:id" element={<ScreenOnly screen="ficha_clinica"><ClinicalPage /></ScreenOnly>} />
            <Route
              path="/servicos"
              element={<ScreenOnly screen="servicos_horarios"><ServicesPage /></ScreenOnly>}
            />
            <Route path="/estoque" element={<ScreenOnly screen="estoque"><StockPage /></ScreenOnly>} />
            <Route path="/whatsapp" element={<ScreenOnly screen="whatsapp"><WhatsAppPage /></ScreenOnly>} />
            <Route path="/whatsapp/respostas" element={<ScreenOnly screen="whatsapp"><QuickRepliesPage /></ScreenOnly>} />
            <Route path="/whatsapp/:id" element={<ScreenOnly screen="whatsapp"><WhatsAppPage /></ScreenOnly>} />
            <Route path="/funil" element={<ScreenOnly screen="funil"><FunnelPage /></ScreenOnly>} />
            <Route path="/caixa" element={<ScreenOnly screen="financeiro"><CashPage /></ScreenOnly>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

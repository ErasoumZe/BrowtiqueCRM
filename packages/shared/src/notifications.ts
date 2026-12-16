import { z } from 'zod';

/** urgente = alguém precisa agir agora (som e aviso do navegador); rotina = o dia a dia; info = bom saber. */
export const NOTIFICATION_LEVELS = ['urgente', 'rotina', 'info'] as const;
export type NotificationLevel = (typeof NOTIFICATION_LEVELS)[number];

export const NOTIFICATION_KINDS = [
  // 🔴 urgentes
  'whatsapp_espera',
  'remarcar',
  'robo_atendente',
  'transferencia',
  'whatsapp_desconectado',
  'automacao_falhou',
  // 🟡 rotina
  'agenda_mudanca',
  'confirmou',
  'hoje_sem_confirmacao',
  'fechar_dia',
  'sem_pagamento',
  'aniversario',
  'estoque',
  // 🟢 informativos
  'retornos',
  'indicacao',
  'pix_aberto',
  'campanha',
  'usuaria_entrou',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_INFO: Record<NotificationKind, { label: string; level: NotificationLevel; description: string }> = {
  whatsapp_espera: { label: 'Cliente esperando resposta', level: 'urgente', description: 'Mensagem no WhatsApp sem resposta há mais de 10 minutos.' },
  remarcar: { label: 'Cliente quer remarcar', level: 'urgente', description: 'Respondeu "Não, quero remarcar" no lembrete.' },
  robo_atendente: { label: 'Robô chamou atendente', level: 'urgente', description: 'A cliente pediu atendente ou o robô não entendeu.' },
  transferencia: { label: 'Conversa transferida para você', level: 'urgente', description: 'Alguém da equipe passou uma conversa para você.' },
  whatsapp_desconectado: { label: 'WhatsApp desconectado', level: 'urgente', description: 'Nada automático sai até reconectar.' },
  automacao_falhou: { label: 'Mensagem automática falhou', level: 'urgente', description: 'Um lembrete ou confirmação não saiu.' },
  agenda_mudanca: { label: 'Mudança na sua agenda', level: 'rotina', description: 'Horário novo, remarcado ou cancelado (inclusive pelo robô).' },
  confirmou: { label: 'Cliente confirmou', level: 'rotina', description: 'A cliente tocou em "Sim" no lembrete.' },
  hoje_sem_confirmacao: { label: 'Horários de hoje sem confirmação', level: 'rotina', description: 'Resumo da manhã.' },
  fechar_dia: { label: 'Dia para fechar', level: 'rotina', description: 'Horários que já passaram sem Atendido ou Faltou.' },
  sem_pagamento: { label: 'Atendido sem pagamento', level: 'rotina', description: 'Atendimentos do dia sem pagamento registrado.' },
  aniversario: { label: 'Aniversariantes de hoje', level: 'rotina', description: 'Para mandar os parabéns pelo WhatsApp.' },
  estoque: { label: 'Estoque baixo', level: 'rotina', description: 'Produto chegou no estoque mínimo ou zerou.' },
  retornos: { label: 'Clientes na hora do retorno', level: 'info', description: 'Resumo semanal da aba Retornos.' },
  indicacao: { label: 'Indicação concretizada', level: 'info', description: 'Uma indicada veio ao studio pela primeira vez.' },
  pix_aberto: { label: 'Cobrança Pix em aberto', level: 'info', description: 'Cobrança pelo chat sem pagamento há mais de 3 dias.' },
  campanha: { label: 'Campanha terminou', level: 'info', description: 'Quantas mensagens saíram e quantas falharam.' },
  usuaria_entrou: { label: 'Usuária criou a senha', level: 'info', description: 'Alguém aceitou o convite e entrou no sistema.' },
};

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  level: NotificationLevel;
  title: string;
  body: string;
  /** Caminho no sistema para abrir (ex.: /whatsapp/<id>). */
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationList {
  items: AppNotification[];
  unread: number;
}

export interface NotificationPref {
  kind: NotificationKind;
  enabled: boolean;
}

export const notificationPrefsSchema = z.array(
  z.object({ kind: z.enum(NOTIFICATION_KINDS), enabled: z.boolean() }),
);

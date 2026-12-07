import { z } from 'zod';

export const QUESTION_TYPES = ['sim_nao', 'texto', 'confirmacao'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  sim_nao: 'Sim ou não (com detalhe)',
  texto: 'Texto livre',
  confirmacao: 'Confirmação da cliente',
};

export const questionSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/, 'Identificador de pergunta inválido.'),
  text: z.string().trim().min(3, 'Escreva a pergunta.').max(300, 'Pergunta muito longa.'),
  type: z.enum(QUESTION_TYPES),
});
export type Question = z.infer<typeof questionSchema>;

export const templateInputSchema = z.object({
  questions: z
    .array(questionSchema)
    .min(1, 'Inclua pelo menos uma pergunta.')
    .max(40, 'Máximo de 40 perguntas.')
    .refine((qs) => new Set(qs.map((q) => q.id)).size === qs.length, 'Há perguntas repetidas.'),
});

/** Modelo inicial (versão 1), da seção 6 da especificação. */
export const DEFAULT_QUESTIONS: Question[] = [
  { id: 'alergia', type: 'sim_nao', text: 'Tem alergia a algum produto, cosmético ou medicamento? Qual?' },
  { id: 'gestante', type: 'sim_nao', text: 'Está grávida ou amamentando?' },
  {
    id: 'medicamentos',
    type: 'sim_nao',
    text: 'Usa anticoagulante, isotretinoína (Roacutan) ou outro medicamento contínuo?',
  },
  { id: 'cicatrizacao', type: 'sim_nao', text: 'Tem diabetes, problema de cicatrização ou queloide?' },
  { id: 'pele', type: 'sim_nao', text: 'Tem alguma doença de pele na região (dermatite, psoríase)?' },
  {
    id: 'procedimento_recente',
    type: 'sim_nao',
    text: 'Fez algum procedimento na região nos últimos 6 meses (micro, peeling, botox)?',
  },
  { id: 'observacoes', type: 'texto', text: 'Observações da profissional' },
  { id: 'confirmacao', type: 'confirmacao', text: 'Confirmo que as respostas acima são verdadeiras.' },
];

export const answerSchema = z.object({
  questionId: z.string().max(40),
  yes: z.boolean().optional(),
  details: z.string().max(1000, 'Resposta muito longa.').optional(),
  confirmed: z.boolean().optional(),
});
export type Answer = z.infer<typeof answerSchema>;

export const anamnesisInputSchema = z.object({
  templateVersion: z.number().int().positive(),
  answers: z.array(answerSchema).max(40),
});
export type AnamnesisInput = z.infer<typeof anamnesisInputSchema>;

/** Devolve a primeira mensagem de erro, ou null se as respostas fecham com o modelo. */
export function validateAnswers(questions: Question[], answers: Answer[]): string | null {
  const known = new Set(questions.map((q) => q.id));
  if (answers.some((a) => !known.has(a.questionId))) {
    return 'Resposta para pergunta que não está no modelo.';
  }
  for (const q of questions) {
    const a = answers.find((x) => x.questionId === q.id);
    if (q.type === 'sim_nao' && a?.yes === undefined) return `Responda: ${q.text}`;
    if (q.type === 'confirmacao' && a?.confirmed !== true) {
      return 'A cliente precisa confirmar as respostas.';
    }
  }
  return null;
}

/** Respostas na ordem do modelo, só com os campos que importam para cada tipo. */
export function normalizeAnswers(questions: Question[], answers: Answer[]): Answer[] {
  const out: Answer[] = [];
  for (const q of questions) {
    const a = answers.find((x) => x.questionId === q.id);
    if (!a) continue;
    const details = a.details?.trim();
    if (q.type === 'sim_nao') out.push({ questionId: q.id, yes: a.yes, ...(details ? { details } : {}) });
    else if (q.type === 'texto') {
      if (details) out.push({ questionId: q.id, details });
    } else out.push({ questionId: q.id, confirmed: a.confirmed === true });
  }
  return out;
}

export interface AnamnesisTemplate {
  version: number;
  questions: Question[];
  createdAt: string;
}

export interface Anamnesis {
  id: string;
  templateVersion: number;
  questions: Question[];
  answers: Answer[];
  filledBy: string;
  createdAt: string;
}

export const PHOTO_KINDS = ['antes', 'depois'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

export interface Photo {
  id: string;
  kind: PhotoKind;
  appointment: { id: string; date: string; service: string } | null;
  createdAt: string;
  url: string;
}

export interface ClinicalRecord {
  client: { id: string; name: string };
  imageConsent: boolean;
  imageConsentAt: string | null;
  anamneses: Anamnesis[];
  photos: Photo[];
}

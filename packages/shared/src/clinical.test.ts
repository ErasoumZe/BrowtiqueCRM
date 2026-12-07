import { describe, expect, it } from 'vitest';
import { DEFAULT_QUESTIONS, normalizeAnswers, templateInputSchema, validateAnswers, type Question } from './clinical';

const questions: Question[] = [
  { id: 'alergia', text: 'Tem alergia?', type: 'sim_nao' },
  { id: 'obs', text: 'Observações', type: 'texto' },
  { id: 'confirma', text: 'Confirmo', type: 'confirmacao' },
];

describe('modelo padrão', () => {
  it('tem as 8 perguntas da especificação e termina com a confirmação', () => {
    expect(DEFAULT_QUESTIONS).toHaveLength(8);
    expect(DEFAULT_QUESTIONS.at(-1)?.type).toBe('confirmacao');
    expect(templateInputSchema.safeParse({ questions: DEFAULT_QUESTIONS }).success).toBe(true);
  });
});

describe('templateInputSchema', () => {
  it('recusa perguntas com o mesmo id', () => {
    const r = templateInputSchema.safeParse({ questions: [questions[0], questions[0]] });
    expect(r.error?.issues[0]?.message).toBe('Há perguntas repetidas.');
  });
});

describe('validateAnswers', () => {
  it('aceita respostas completas', () => {
    expect(
      validateAnswers(questions, [
        { questionId: 'alergia', yes: true, details: 'Lidocaína' },
        { questionId: 'confirma', confirmed: true },
      ]),
    ).toBeNull();
  });
  it('exige resposta nas perguntas de sim ou não', () => {
    expect(validateAnswers(questions, [{ questionId: 'confirma', confirmed: true }])).toBe(
      'Responda: Tem alergia?',
    );
  });
  it('exige a confirmação da cliente', () => {
    expect(validateAnswers(questions, [{ questionId: 'alergia', yes: false }])).toBe(
      'A cliente precisa confirmar as respostas.',
    );
  });
  it('recusa pergunta que não está no modelo', () => {
    expect(
      validateAnswers(questions, [
        { questionId: 'alergia', yes: false },
        { questionId: 'confirma', confirmed: true },
        { questionId: 'inventada', yes: true },
      ]),
    ).toBe('Resposta para pergunta que não está no modelo.');
  });
});

describe('normalizeAnswers', () => {
  it('guarda na ordem do modelo, sem detalhe vazio', () => {
    expect(
      normalizeAnswers(questions, [
        { questionId: 'confirma', confirmed: true },
        { questionId: 'alergia', yes: false, details: '  ' },
      ]),
    ).toEqual([
      { questionId: 'alergia', yes: false },
      { questionId: 'confirma', confirmed: true },
    ]);
  });
});

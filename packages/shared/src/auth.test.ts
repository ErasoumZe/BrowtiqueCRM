import { describe, expect, it } from 'vitest';
import {
  acceptInviteSchema,
  createUserSchema,
  loginSchema,
  setPermissionSchema,
  updateUserSchema,
} from './auth';
import { isScreen, SCREEN_LABELS, SCREENS } from './screens';

describe('screens', () => {
  it('tem rótulo para toda tela', () => {
    for (const s of SCREENS) expect(SCREEN_LABELS[s]).toBeTruthy();
  });
  it('reconhece telas válidas', () => {
    expect(isScreen('agenda')).toBe(true);
    expect(isScreen('tela_que_nao_existe')).toBe(false);
  });
});

describe('loginSchema', () => {
  it('normaliza o e-mail', () => {
    const r = loginSchema.parse({ email: '  Loren@Exemplo.COM ', password: 'x' });
    expect(r.email).toBe('loren@exemplo.com');
  });
  it('recusa e-mail inválido com mensagem em português', () => {
    const r = loginSchema.safeParse({ email: 'nao-e-email', password: 'x' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('E-mail inválido.');
  });
});

describe('acceptInviteSchema', () => {
  it('exige senha com pelo menos 8 caracteres', () => {
    const r = acceptInviteSchema.safeParse({ token: 'x'.repeat(43), password: '1234567' });
    expect(r.error?.issues[0]?.message).toBe('A senha precisa ter pelo menos 8 caracteres.');
  });
});

describe('createUserSchema', () => {
  it('aceita só perfis conhecidos', () => {
    expect(createUserSchema.safeParse({ name: 'Julya', email: 'j@b.com', role: 'user' }).success).toBe(true);
    expect(createUserSchema.safeParse({ name: 'Julya', email: 'j@b.com', role: 'dona' }).success).toBe(false);
  });
});

describe('updateUserSchema', () => {
  it('recusa corpo sem nenhuma alteração', () => {
    const r = updateUserSchema.safeParse({});
    expect(r.error?.issues[0]?.message).toBe('Nada para alterar.');
  });
});

describe('setPermissionSchema', () => {
  it('recusa tela desconhecida', () => {
    const r = setPermissionSchema.safeParse({
      userId: '3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70',
      screen: 'tela_que_nao_existe',
      enabled: true,
    });
    expect(r.success).toBe(false);
  });
});

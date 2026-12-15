import { z } from 'zod';
import { SCREENS, type Screen } from './screens';

export const ROLES = ['admin', 'user'] as const;
export type Role = (typeof ROLES)[number];

const email = z.string().trim().toLowerCase().pipe(z.email('E-mail inválido.'));

export const passwordSchema = z
  .string()
  .min(8, 'A senha precisa ter pelo menos 8 caracteres.')
  .max(200, 'A senha pode ter no máximo 200 caracteres.');

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Informe a senha.'),
});

export const forgotPasswordSchema = z.object({ email });

export const acceptInviteSchema = z.object({
  token: z.string().min(20, 'Link inválido.'),
  password: passwordSchema,
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.').max(100, 'Nome muito longo.'),
  email,
  role: z.enum(ROLES),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z
  .object({ role: z.enum(ROLES).optional(), active: z.boolean().optional() })
  .refine((v) => v.role !== undefined || v.active !== undefined, 'Nada para alterar.');
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const setPermissionSchema = z.object({
  userId: z.uuid('Usuária inválida.'),
  screen: z.enum(SCREENS),
  enabled: z.boolean(),
});
export type SetPermissionInput = z.infer<typeof setPermissionSchema>;

export const setAgendaAllSchema = z.object({ userId: z.uuid('Usuária inválida.'), enabled: z.boolean() });

export interface Me {
  id: string;
  name: string;
  email: string;
  role: Role;
  screens: Screen[];
  /** Profissional a que a agenda dela fica restrita; null = vê a agenda de todas (admin, recepção ou liberada). */
  agendaOnly: { id: string; name: string } | null;
}

export interface UserSummary {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  hasPassword: boolean;
  createdAt: string;
}

export interface PermissionsView {
  screens: { id: Screen; label: string }[];
  users: {
    id: string;
    name: string;
    role: Role;
    active: boolean;
    screens: Screen[];
    /** "Ver a agenda de todas as profissionais" ligado. */
    agendaAll: boolean;
    /** Profissional ligada ao login (a agenda dela fica só nessa, se agendaAll estiver desligado). */
    professional: { id: string; name: string } | null;
  }[];
}

export interface ApiErrorBody {
  code: string;
  message: string;
}

import type {
  HoursView,
  Professional,
  ProfessionalInput,
  ProfessionalPatch,
  Service,
  ServiceInput,
  ServicePatch,
  WeeklyHours,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { AppError, notFound } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import {
  countServices,
  findProfessional,
  getHours,
  insertProfessional,
  insertService,
  replaceProfessionalHours,
  replaceStudioHours,
  setProfessionalServices,
  updateProfessional,
  updateService,
} from './catalog.repo';

export async function createService(db: Db, actorId: string, input: ServiceInput): Promise<Service> {
  const service = await insertService(db, input);
  await writeAudit(db, { actorUserId: actorId, action: 'service.created', target: service.id });
  return service;
}

export async function editService(
  db: Db,
  actorId: string,
  id: string,
  patch: ServicePatch,
): Promise<Service> {
  const service = await updateService(db, id, patch);
  if (!service) throw new AppError(404, 'not_found', 'Serviço não encontrado.');
  await writeAudit(db, { actorUserId: actorId, action: 'service.updated', target: id, details: patch });
  return service;
}

async function assertServicesExist(db: Db, ids: string[]) {
  const unique = [...new Set(ids)];
  if ((await countServices(db, unique)) !== unique.length) {
    throw new AppError(400, 'invalid_service', 'Serviço não encontrado.');
  }
}

export async function createProfessional(
  db: Db,
  actorId: string,
  input: ProfessionalInput,
): Promise<Professional> {
  return db.transaction(async (tx) => {
    await assertServicesExist(tx, input.serviceIds);
    const id = await insertProfessional(tx, input.name, input.active ?? true, input.earnsCommission ?? true);
    await setProfessionalServices(tx, id, input.serviceIds);
    await writeAudit(tx, { actorUserId: actorId, action: 'professional.created', target: id });
    return (await findProfessional(tx, id))!;
  });
}

export async function editProfessional(
  db: Db,
  actorId: string,
  id: string,
  patch: ProfessionalPatch,
): Promise<Professional> {
  return db.transaction(async (tx) => {
    const { serviceIds, userId, ...fields } = patch;
    if (!(await updateProfessional(tx, id, fields))) throw notFound('Profissional');
    if (userId !== undefined) {
      if (userId) {
        const u = await tx.query('SELECT 1 FROM users WHERE id = $1', [userId]);
        if (!u.rows[0]) throw notFound('Usuária');
        const other = await tx.query<{ name: string }>('SELECT name FROM professionals WHERE user_id = $1 AND id <> $2', [userId, id]);
        if (other.rows[0]) throw new AppError(409, 'conflict', `Esse login já está ligado à profissional ${other.rows[0].name}.`);
      }
      await tx.query('UPDATE professionals SET user_id = $2 WHERE id = $1', [id, userId]);
    }
    if (serviceIds) {
      await assertServicesExist(tx, serviceIds);
      await setProfessionalServices(tx, id, serviceIds);
    }
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'professional.updated',
      target: id,
      details: patch,
    });
    return (await findProfessional(tx, id))!;
  });
}

export async function setStudioHours(db: Db, actorId: string, hours: WeeklyHours[]): Promise<HoursView> {
  await db.transaction(async (tx) => {
    await replaceStudioHours(tx, hours);
    await writeAudit(tx, { actorUserId: actorId, action: 'hours.studio', details: { hours } });
  });
  return getHours(db);
}

export async function setProfessionalHours(
  db: Db,
  actorId: string,
  id: string,
  hours: WeeklyHours[],
): Promise<HoursView> {
  await db.transaction(async (tx) => {
    if (!(await findProfessional(tx, id))) throw notFound('Profissional');
    await replaceProfessionalHours(tx, id, hours);
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'hours.professional',
      target: id,
      details: { hours },
    });
  });
  return getHours(db);
}

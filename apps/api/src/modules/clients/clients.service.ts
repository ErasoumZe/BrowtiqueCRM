import {
  isReferralSource,
  isValidCpf,
  normalizeCpf,
  normalizePhone,
  type Client,
  type ClientInput,
  type ClientPatch,
  type ImportPreview,
  type ImportRows,
} from '@browtique/shared';
import type { Db } from '../../db/db';
import { emitEvent } from '../integrations/integrations.service';
import { AppError, notFound } from '../../http/errors';
import type { Storage } from '../../storage/storage';
import { writeAudit } from '../audit/audit.repo';
import { deleteClinicalData } from '../clinical/clinical.repo';
import {
  anonymizeClient,
  bulkFillCpf,
  bulkInsertClients,
  existingKeys,
  findClient,
  findConflict,
  insertClient,
  updateClient,
} from './clients.repo';

const phoneTaken = () =>
  new AppError(409, 'phone_taken', 'Já existe uma cliente com este telefone.');
const cpfTaken = () => new AppError(409, 'cpf_taken', 'Este CPF já está na ficha de outra cliente.');

async function assertUnique(db: Db, data: Partial<ClientInput>, exceptId: string | null) {
  if (data.phone && (await findConflict(db, 'phone', data.phone, exceptId))) throw phoneTaken();
  if (data.cpf && (await findConflict(db, 'cpf', data.cpf, exceptId))) throw cpfTaken();
}

/** Acerta o "quem indicou": some se a segmentação não for Indicação/Voucher; recusa ela mesma ou cliente que não existe. */
async function normalizeReferral<T extends Partial<ClientInput>>(db: Db, data: T, selfId: string | null, currentSource: string | null): Promise<T> {
  const source = data.leadSource !== undefined ? data.leadSource : currentSource;
  if (!isReferralSource(source)) {
    // Mudou para outra segmentação: a indicação antiga não vale mais.
    return data.leadSource !== undefined || data.referredById !== undefined ? { ...data, referredById: null } : data;
  }
  if (data.referredById) {
    if (data.referredById === selfId) throw new AppError(400, 'validation', 'A cliente não pode ter indicado a si mesma.');
    const ref = await findClient(db, data.referredById);
    if (!ref || ref.anonymized) throw new AppError(400, 'validation', 'A cliente que indicou não foi encontrada.');
  }
  return data;
}

export async function getClient(db: Db, id: string): Promise<Client> {
  const client = await findClient(db, id);
  if (!client) throw notFound('Cliente');
  return client;
}

export async function createClient(db: Db, actorId: string | null, input: ClientInput): Promise<Client> {
  const created = await db.transaction(async (tx) => {
    await assertUnique(tx, input, null);
    const client = await insertClient(tx, await normalizeReferral(tx, input, null, null));
    await writeAudit(tx, { actorUserId: actorId, action: 'client.created', target: client.id });
    return client;
  });
  emitEvent(db, 'cliente_cadastrada', { id: created.id, name: created.name, phone: created.phone, leadSource: created.leadSource });
  return created;
}

export async function editClient(
  db: Db,
  actorId: string,
  id: string,
  patch: ClientPatch,
): Promise<Client> {
  return db.transaction(async (tx) => {
    const current = await getClient(tx, id);
    if (current.anonymized) {
      throw new AppError(409, 'anonymized', 'Os dados desta cliente foram removidos.');
    }
    await assertUnique(tx, patch, id);
    const client = await updateClient(tx, id, await normalizeReferral(tx, patch, id, current.leadSource));
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'client.updated',
      target: id,
      details: { fields: Object.keys(patch) },
    });
    return client;
  });
}

/** LGPD: apaga dados pessoais, anamneses e fotos. Os atendimentos ficam, sem identificação. */
export async function removeClientData(
  db: Db,
  storage: Storage,
  actorId: string,
  id: string,
): Promise<Client> {
  const { client, files } = await db.transaction(async (tx) => {
    await getClient(tx, id);
    const files = await deleteClinicalData(tx, id);
    const client = await anonymizeClient(tx, id);
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'client.anonymized',
      target: id,
      details: { photosRemoved: files.length },
    });
    return { client, files };
  });
  // Arquivos saem depois do commit: se a transação falhar, nada some do armazenamento.
  await Promise.all(files.map((key) => storage.remove(key)));
  return client;
}

interface ImportPlan {
  preview: ImportPreview;
  toInsert: { name: string; phone: string; cpf: string | null }[];
  toFillCpf: { phone: string; cpf: string }[];
}

async function planImport(db: Db, { rows }: ImportRows): Promise<ImportPlan> {
  const invalid: ImportPreview['invalid'] = [];
  const unique = new Map<string, { name: string; phone: string; cpf: string | null }>();
  let duplicatesInFile = 0;

  for (const row of rows) {
    const name = row.name.trim();
    const phone = normalizePhone(row.phone);
    if (name.length < 2) {
      invalid.push({ line: row.line, reason: 'Nome vazio.' });
    } else if (!phone) {
      invalid.push({ line: row.line, reason: 'Telefone inválido.' });
    } else if (unique.has(phone)) {
      duplicatesInFile++;
    } else {
      const cpf = row.cpf ? normalizeCpf(row.cpf) : '';
      unique.set(phone, { name, phone, cpf: isValidCpf(cpf) ? cpf : null });
    }
  }

  const entries = [...unique.values()];
  const existing = await existingKeys(
    db,
    entries.map((e) => e.phone),
    entries.flatMap((e) => (e.cpf ? [e.cpf] : [])),
  );

  // Um CPF só pode ir para uma ficha: se já existe no banco ou apareceu antes no arquivo, é ignorado.
  const usedCpfs = new Set(existing.cpfs);
  const toInsert: ImportPlan['toInsert'] = [];
  const toFillCpf: ImportPlan['toFillCpf'] = [];
  let toMerge = 0;
  for (const entry of entries) {
    const cpf = entry.cpf && !usedCpfs.has(entry.cpf) ? entry.cpf : null;
    if (cpf) usedCpfs.add(cpf);
    if (existing.phones.has(entry.phone)) {
      toMerge++;
      if (cpf && !existing.phones.get(entry.phone)) toFillCpf.push({ phone: entry.phone, cpf });
    } else {
      toInsert.push({ ...entry, cpf });
    }
  }

  return {
    preview: { toCreate: toInsert.length, toMerge, duplicatesInFile, invalid },
    toInsert,
    toFillCpf,
  };
}

export async function previewImport(db: Db, rows: ImportRows): Promise<ImportPreview> {
  return (await planImport(db, rows)).preview;
}

export async function runImport(db: Db, actorId: string, rows: ImportRows): Promise<ImportPreview> {
  return db.transaction(async (tx) => {
    const plan = await planImport(tx, rows);
    await bulkInsertClients(tx, plan.toInsert);
    await bulkFillCpf(tx, plan.toFillCpf);
    await writeAudit(tx, {
      actorUserId: actorId,
      action: 'clients.imported',
      details: { created: plan.preview.toCreate, merged: plan.preview.toMerge },
    });
    return plan.preview;
  });
}

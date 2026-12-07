import type { FastifyError, FastifyInstance } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const unauthorized = () => new AppError(401, 'unauthorized', 'Faça login para continuar.');
export const forbidden = () => new AppError(403, 'forbidden', 'Você não tem acesso a esta tela.');
export const notFound = (what: string) => new AppError(404, 'not_found', `${what} não encontrada.`);

export function installErrorHandler(app: FastifyInstance, spaFallback = false): void {
  app.setErrorHandler((err: FastifyError | AppError | ZodError, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ code: err.code, message: err.message });
    }
    if (err instanceof ZodError) {
      return reply
        .status(400)
        .send({ code: 'validation', message: err.issues[0]?.message ?? 'Dados inválidos.' });
    }
    const status = (err as FastifyError).statusCode ?? 500;
    if (status === 413) {
      return reply
        .status(413)
        .send({ code: 'file_too_large', message: 'A foto pode ter no máximo 10 MB.' });
    }
    if (status === 429) {
      return reply
        .status(429)
        .send({ code: 'rate_limited', message: 'Muitas tentativas. Aguarde um minuto.' });
    }
    if (status < 500) {
      return reply.status(status).send({ code: 'bad_request', message: 'Requisição inválida.' });
    }
    req.log.error(err);
    return reply.status(500).send({ code: 'internal', message: 'Erro inesperado. Tente novamente.' });
  });

  app.setNotFoundHandler((req, reply) => {
    if (spaFallback && !req.url.startsWith('/api/') && req.method === 'GET') {
      return reply.sendFile('index.html');
    }
    return reply.status(404).send({ code: 'not_found', message: 'Rota não encontrada.' });
  });
}

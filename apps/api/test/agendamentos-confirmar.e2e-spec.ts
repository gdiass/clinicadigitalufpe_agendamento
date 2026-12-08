import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { criarAppE2E, USUARIO_E2E } from './app-e2e';

const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';
const PAC_CARLOS_ID = '00000000-0000-4000-a000-000000000020';
const ROTA = '/api/v1/agendamentos';
const UMA_HORA_MS = 60 * 60 * 1000;

describe('Agendamentos (e2e) — POST /agendamentos/:id/confirmacao (US-04)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionalId = randomUUID();

  async function criarAgendamento(status: StatusAgendamento): Promise<string> {
    const inicio = new Date(Date.now() + 24 * UMA_HORA_MS);
    const { id } = await prisma.agendamento.create({
      data: {
        pacienteId: PAC_CARLOS_ID,
        profissionalId,
        servicoId: SERVICO_ID,
        clinicaId: CLINICA_ID,
        inicio,
        fim: new Date(inicio.getTime() + 30 * 60 * 1000),
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.PRESENCIAL,
        status,
        historicoStatus: {
          create: { statusAnterior: null, statusNovo: status, em: new Date(), responsavelId: USUARIO_E2E.id },
        },
      },
    });
    return id;
  }

  const confirmar = (id: string, corpo: object) =>
    request(app.getHttpServer()).post(`${ROTA}/${id}/confirmacao`).send(corpo);

  beforeAll(async () => {
    app = await criarAppE2E();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) await prisma.agendamento.deleteMany({ where: { profissionalId } });
    await app?.close();
  });

  it('Cenário: confirmação registrada — CONFIRMADO com canal, data/hora e histórico', async () => {
    const id = await criarAgendamento(StatusAgendamento.AGENDADO);
    const antes = Date.now();

    const resposta = await confirmar(id, { canal: 'TELEFONE' });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ id, status: 'CONFIRMADO', canalConfirmacao: 'TELEFONE' });
    expect(new Date(resposta.body.confirmadoEm).getTime()).toBeGreaterThanOrEqual(antes - 1000);
    expect(resposta.body.historico.at(-1)).toMatchObject({
      statusAnterior: 'AGENDADO',
      statusNovo: 'CONFIRMADO',
      responsavelId: USUARIO_E2E.id,
      observacao: 'Confirmado por telefone',
    });
    const noBanco = await prisma.agendamento.findUniqueOrThrow({ where: { id } });
    expect(noBanco).toMatchObject({ status: StatusAgendamento.CONFIRMADO, canalConfirmacao: 'TELEFONE' });
  });

  it('Cenário: falha — confirmar agendamento cancelado não altera o status', async () => {
    const id = await criarAgendamento(StatusAgendamento.CANCELADO);

    const resposta = await confirmar(id, { canal: 'TELEFONE' });

    expect(resposta.status).toBe(409);
    expect(resposta.headers['content-type']).toContain('application/problem+json');
    expect(resposta.body).toMatchObject({
      code: 'CONFIRMACAO_NAO_PERMITIDA',
      detail: 'Agendamento cancelado não pode ser confirmado.',
    });
    const noBanco = await prisma.agendamento.findUniqueOrThrow({ where: { id } });
    expect(noBanco).toMatchObject({ status: StatusAgendamento.CANCELADO, confirmadoEm: null, canalConfirmacao: null });
  });

  it('confirmar duas vezes dá 409 sem novo registro no histórico', async () => {
    const id = await criarAgendamento(StatusAgendamento.AGENDADO);
    await confirmar(id, { canal: 'PRESENCIAL' }).expect(200);

    const resposta = await confirmar(id, { canal: 'TELEFONE' });

    expect(resposta.status).toBe(409);
    expect(resposta.body.detail).toBe('Este agendamento já foi confirmado.');
    expect(await prisma.historicoStatus.count({ where: { agendamentoId: id } })).toBe(2);
  });

  it('o confirmado ainda recebe chegada (AGENDADO → CONFIRMADO → CHEGOU)', async () => {
    const id = await criarAgendamento(StatusAgendamento.AGENDADO);
    await confirmar(id, { canal: 'MENSAGEM', observacao: 'respondeu no WhatsApp' }).expect(200);
    const detalhe = await request(app.getHttpServer()).get(`${ROTA}/${id}`).expect(200);
    expect(detalhe.body.historico.at(-1).observacao).toBe('Confirmado por mensagem: respondeu no WhatsApp');
  });

  it('canal ausente ou inválido dá 400 com o campo em errors', async () => {
    const id = await criarAgendamento(StatusAgendamento.AGENDADO);

    const semCanal = await confirmar(id, {});
    const canalInvalido = await confirmar(id, { canal: 'POMBO' });

    expect(semCanal.status).toBe(400);
    expect(canalInvalido.status).toBe(400);
    expect(canalInvalido.body.errors.canal[0]).toMatch(/TELEFONE, PRESENCIAL, MENSAGEM, OUTRO/);
    expect(semCanal.body.errors).toHaveProperty('canal');
    expect((await prisma.agendamento.findUniqueOrThrow({ where: { id } })).status).toBe(StatusAgendamento.AGENDADO);
  });

  it('agendamento inexistente dá 404 e id inválido dá 400', async () => {
    await confirmar(randomUUID(), { canal: 'TELEFONE' }).expect(404);
    await confirmar('nao-e-uuid', { canal: 'TELEFONE' }).expect(400);
  });
});

import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diaEmRecife } from '../src/disponibilidades/horario';
import { PrismaService } from '../src/prisma/prisma.service';
import { criarAppE2E, USUARIO_E2E } from './app-e2e';

const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';
const PAC_CARLOS_ID = '00000000-0000-4000-a000-000000000020';
const ROTA = '/api/v1/agendamentos';
const UMA_HORA_MS = 60 * 60 * 1000;

describe('Agendamentos (e2e) — POST /agendamentos/:id/falta (US-07)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionalId = randomUUID();

  /** Agendamento cujo horário marcado está `horasDeAgora` horas de agora (negativo = já passou). */
  async function criarAgendamento(status: StatusAgendamento, horasDeAgora = -1): Promise<string> {
    const inicio = new Date(Date.now() + horasDeAgora * UMA_HORA_MS);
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
          create: {
            statusAnterior: null,
            statusNovo: status,
            em: new Date(Date.now() - 24 * UMA_HORA_MS),
            responsavelId: USUARIO_E2E.id,
          },
        },
      },
    });
    return id;
  }

  const registrarFalta = (id: string, corpo?: object) =>
    request(app.getHttpServer()).post(`${ROTA}/${id}/falta`).send(corpo ?? {});

  beforeAll(async () => {
    app = await criarAppE2E();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.agendamento.deleteMany({ where: { profissionalId } });
    }
    await app?.close();
  });

  it('Cenário: paciente não compareceu — FALTOU com o motivo no histórico', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);

    const resposta = await registrarFalta(id, { motivo: '  Não informado  ' });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ id, status: 'FALTOU', chegadaEm: null });
    expect(resposta.body.historico.at(-1)).toMatchObject({
      statusAnterior: 'CONFIRMADO',
      statusNovo: 'FALTOU',
      responsavelId: USUARIO_E2E.id,
      observacao: 'Não informado',
    });
    const noBanco = await prisma.agendamento.findUniqueOrThrow({ where: { id } });
    expect(noBanco.status).toBe(StatusAgendamento.FALTOU);
  });

  it('registra a falta sem motivo', async () => {
    const id = await criarAgendamento(StatusAgendamento.AGENDADO);

    const resposta = await registrarFalta(id);

    expect(resposta.status).toBe(200);
    expect(resposta.body.historico.at(-1)).toMatchObject({ statusNovo: 'FALTOU', observacao: null });
  });

  it('a falta continua aparecendo na agenda do dia, com o estado FALTOU (não libera o horário)', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);
    await registrarFalta(id).expect(200);
    const dia = diaEmRecife((await prisma.agendamento.findUniqueOrThrow({ where: { id } })).inicio);

    const agenda = await request(app.getHttpServer()).get('/api/v1/agenda').query({ profissionalId, data: dia });

    const linha = agenda.body.horarios.find((h: { agendamento: { id: string } | null }) => h.agendamento?.id === id);
    expect(linha?.agendamento).toMatchObject({ status: 'FALTOU' });
  });

  it('bloqueia antes do horário marcado com ANTES_DO_HORARIO', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO, 2);

    const resposta = await registrarFalta(id);

    expect(resposta.status).toBe(409);
    expect(resposta.headers['content-type']).toContain('application/problem+json');
    expect(resposta.body.code).toBe('ANTES_DO_HORARIO');
    expect(resposta.body.detail).toMatch(/^A falta só pode ser registrada a partir das \d{2}:\d{2}\.$/);
    expect((await prisma.agendamento.findUniqueOrThrow({ where: { id } })).status).toBe(StatusAgendamento.CONFIRMADO);
  });

  it.each([StatusAgendamento.CHEGOU, StatusAgendamento.EM_ATENDIMENTO, StatusAgendamento.REALIZADO])(
    'Cenário: falha — paciente %s não pode ser marcado como ausente',
    async (status) => {
      const id = await criarAgendamento(status);

      const resposta = await registrarFalta(id);

      expect(resposta.status).toBe(409);
      expect(resposta.body).toMatchObject({
        code: 'CHEGADA_JA_REGISTRADA',
        detail: 'Paciente com chegada registrada não pode ser marcado como ausente.',
      });
      expect(await prisma.historicoStatus.count({ where: { agendamentoId: id } })).toBe(1);
    },
  );

  it.each([StatusAgendamento.FALTOU, StatusAgendamento.CANCELADO, StatusAgendamento.REMARCADO])(
    'bloqueia falta em agendamento %s',
    async (status) => {
      const id = await criarAgendamento(status);

      const resposta = await registrarFalta(id);

      expect(resposta.status).toBe(409);
      expect(resposta.body.code).toBe('FALTA_NAO_PERMITIDA');
    },
  );

  it('falta e chegada simultâneas: só uma das duas vale', async () => {
    // A chegada exige o dia de hoje: usa um agendamento de 1 minuto atrás para valer para as duas.
    const inicio = new Date(Date.now() - 60 * 1000);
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
        status: StatusAgendamento.CONFIRMADO,
      },
    });
    if (diaEmRecife(inicio) !== diaEmRecife(new Date())) return; // virada do dia: cenário não se aplica

    const [falta, chegada] = await Promise.all([
      registrarFalta(id),
      request(app.getHttpServer()).post(`${ROTA}/${id}/chegada`).send({}),
    ]);

    expect([falta.status, chegada.status].sort()).toEqual([200, 409]);
    const recusada = falta.status === 409 ? falta : chegada;
    expect(recusada.body.code).toBeDefined();
    expect(recusada.body.code).not.toBe('CONFLICT');
    const final = await prisma.agendamento.findUniqueOrThrow({ where: { id } });
    expect([StatusAgendamento.FALTOU, StatusAgendamento.CHEGOU]).toContain(final.status);
    expect(await prisma.historicoStatus.count({ where: { agendamentoId: id } })).toBe(1);
  });

  it('responde 404, 400 (id inválido) e 400 (motivo longo demais)', async () => {
    expect((await registrarFalta(randomUUID())).status).toBe(404);
    expect((await registrarFalta('nao-e-uuid')).status).toBe(400);

    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);
    const resposta = await registrarFalta(id, { motivo: 'x'.repeat(501) });
    expect(resposta.status).toBe(400);
    expect(resposta.body.errors).toHaveProperty('motivo');
  });
});

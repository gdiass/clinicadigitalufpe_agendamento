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
const UM_DIA_MS = 24 * 60 * 60 * 1000;

describe('Agendamentos (e2e) — iniciar e encerrar atendimento (US-06)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionalId = randomUUID();

  async function criarAgendamento(status: StatusAgendamento): Promise<string> {
    const inicio = new Date(Date.now() + 60 * 60 * 1000);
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
        chegadaEm: status === StatusAgendamento.CHEGOU ? new Date() : null,
        historicoStatus: {
          create: {
            statusAnterior: null,
            statusNovo: status,
            em: new Date(Date.now() - UM_DIA_MS),
            responsavelId: USUARIO_E2E.id,
          },
        },
      },
    });
    return id;
  }

  const iniciar = (id: string, corpo?: object) =>
    request(app.getHttpServer()).post(`${ROTA}/${id}/atendimento/inicio`).send(corpo ?? {});
  const encerrar = (id: string, corpo?: object) =>
    request(app.getHttpServer()).post(`${ROTA}/${id}/atendimento/fim`).send(corpo ?? {});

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

  it('Cenário: atendimento realizado — CHEGOU → EM_ATENDIMENTO → REALIZADO, com os horários gravados', async () => {
    const id = await criarAgendamento(StatusAgendamento.CHEGOU);

    const antesDoInicio = Date.now();
    const iniciado = await iniciar(id);
    expect(iniciado.status).toBe(200);
    expect(iniciado.body).toMatchObject({ id, status: 'EM_ATENDIMENTO', fimAtendimentoEm: null });
    expect(new Date(iniciado.body.inicioAtendimentoEm).getTime()).toBeGreaterThanOrEqual(antesDoInicio - 1000);

    const encerrado = await encerrar(id, { observacao: 'Sem intercorrências' });
    expect(encerrado.status).toBe(200);
    expect(encerrado.body).toMatchObject({
      status: 'REALIZADO',
      inicioAtendimentoEm: iniciado.body.inicioAtendimentoEm,
    });
    expect(new Date(encerrado.body.fimAtendimentoEm).getTime()).toBeGreaterThanOrEqual(
      new Date(iniciado.body.inicioAtendimentoEm).getTime(),
    );

    const trocas = encerrado.body.historico.slice(-2);
    expect(trocas).toMatchObject([
      { statusAnterior: 'CHEGOU', statusNovo: 'EM_ATENDIMENTO', responsavelId: USUARIO_E2E.id },
      { statusAnterior: 'EM_ATENDIMENTO', statusNovo: 'REALIZADO', observacao: 'Sem intercorrências' },
    ]);

    const noBanco = await prisma.agendamento.findUniqueOrThrow({ where: { id } });
    expect(noBanco.status).toBe(StatusAgendamento.REALIZADO);
    expect(noBanco.fimAtendimentoEm).not.toBeNull();
  });

  it('Cenário: falha — iniciar atendimento sem chegada', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);

    const resposta = await iniciar(id);

    expect(resposta.status).toBe(409);
    expect(resposta.headers['content-type']).toContain('application/problem+json');
    expect(resposta.body).toMatchObject({
      code: 'CHEGADA_NAO_REGISTRADA',
      detail: 'Registre a chegada do paciente antes de iniciar.',
    });
    const depois = await prisma.agendamento.findUniqueOrThrow({ where: { id } });
    expect(depois).toMatchObject({ status: StatusAgendamento.CONFIRMADO, inicioAtendimentoEm: null });
  });

  it('Cenário: falha — encerrar sem ter iniciado', async () => {
    const id = await criarAgendamento(StatusAgendamento.CHEGOU);

    const resposta = await encerrar(id);

    expect(resposta.status).toBe(409);
    expect(resposta.body).toMatchObject({
      code: 'ATENDIMENTO_NAO_INICIADO',
      detail: 'Inicie o atendimento antes de encerrar.',
    });
    expect(await prisma.historicoStatus.count({ where: { agendamentoId: id } })).toBe(1);
  });

  it('não inicia duas vezes', async () => {
    const id = await criarAgendamento(StatusAgendamento.EM_ATENDIMENTO);

    const resposta = await iniciar(id);

    expect(resposta.status).toBe(409);
    expect(resposta.body).toMatchObject({ code: 'ATENDIMENTO_NAO_PERMITIDO', detail: 'O atendimento já foi iniciado.' });
  });

  it.each([StatusAgendamento.CANCELADO, StatusAgendamento.FALTOU, StatusAgendamento.REMARCADO])(
    'bloqueia iniciar e encerrar em agendamento %s',
    async (status) => {
      const id = await criarAgendamento(status);

      const [respIniciar, respEncerrar] = await Promise.all([iniciar(id), encerrar(id)]);

      expect(respIniciar.status).toBe(409);
      expect(respEncerrar.status).toBe(409);
      expect(respIniciar.body.code).toBe('ATENDIMENTO_NAO_PERMITIDO');
      expect(respEncerrar.body.code).toBe('ATENDIMENTO_NAO_PERMITIDO');
    },
  );

  it('dois inícios simultâneos: só um passa', async () => {
    const id = await criarAgendamento(StatusAgendamento.CHEGOU);

    const respostas = await Promise.all([iniciar(id), iniciar(id), iniciar(id)]);

    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(
      await prisma.historicoStatus.count({ where: { agendamentoId: id, statusNovo: StatusAgendamento.EM_ATENDIMENTO } }),
    ).toBe(1);
  });

  it('responde 404 para agendamento inexistente e 400 para id inválido', async () => {
    expect((await iniciar(randomUUID())).status).toBe(404);
    expect((await encerrar(randomUUID())).status).toBe(404);
    expect((await iniciar('nao-e-uuid')).status).toBe(400);
  });

  it('responde 400 quando a observação passa de 500 caracteres', async () => {
    const id = await criarAgendamento(StatusAgendamento.CHEGOU);

    const resposta = await iniciar(id, { observacao: 'x'.repeat(501) });

    expect(resposta.status).toBe(400);
    expect(resposta.body.errors).toHaveProperty('observacao');
  });
});

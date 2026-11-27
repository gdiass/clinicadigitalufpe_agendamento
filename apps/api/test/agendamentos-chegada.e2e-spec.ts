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
const UM_DIA_MS = 24 * 60 * 60 * 1000;

/** Meio-dia em Recife do dia de `referencia` deslocado em `dias`. */
function meioDiaEmRecife(dias: number, referencia = new Date()): Date {
  const dia = diaEmRecife(new Date(referencia.getTime() + dias * UM_DIA_MS));
  return new Date(`${dia}T12:00:00.000-03:00`);
}

describe('Agendamentos (e2e) — POST /agendamentos/:id/chegada (US-05)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionalId = randomUUID();

  async function criarAgendamento(status: StatusAgendamento, inicio: Date = meioDiaEmRecife(0)): Promise<string> {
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
            em: new Date(Date.now() - UM_DIA_MS),
            responsavelId: USUARIO_E2E.id,
          },
        },
      },
    });
    return id;
  }

  function registrarChegada(id: string, corpo?: object) {
    const req = request(app.getHttpServer()).post(`${ROTA}/${id}/chegada`);
    return corpo ? req.send(corpo) : req;
  }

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

  it('Cenário: registra a chegada de um agendamento CONFIRMADO de hoje', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);
    const antes = Date.now();

    const resposta = await registrarChegada(id, { observacao: '  Chegou acompanhado  ' });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ id, status: 'CHEGOU' });
    const chegadaEm = new Date(resposta.body.chegadaEm).getTime();
    expect(chegadaEm).toBeGreaterThanOrEqual(antes - 1000);
    expect(chegadaEm).toBeLessThanOrEqual(Date.now() + 1000);

    const ultimo = resposta.body.historico.at(-1);
    expect(ultimo).toMatchObject({
      statusAnterior: 'CONFIRMADO',
      statusNovo: 'CHEGOU',
      responsavelId: USUARIO_E2E.id,
      observacao: 'Chegou acompanhado',
    });

    // Gravado no banco, não só na resposta.
    const noBanco = await request(app.getHttpServer()).get(`${ROTA}/${id}`);
    expect(noBanco.body).toMatchObject({ status: 'CHEGOU', chegadaEm: resposta.body.chegadaEm });
  });

  it('registra a chegada de um agendamento AGENDADO (ainda não confirmado) sem corpo', async () => {
    const id = await criarAgendamento(StatusAgendamento.AGENDADO);

    const resposta = await registrarChegada(id);

    expect(resposta.status).toBe(200);
    expect(resposta.body.status).toBe('CHEGOU');
    expect(resposta.body.historico.at(-1)).toMatchObject({ statusAnterior: 'AGENDADO', observacao: null });
  });

  it('o paciente que chegou aparece como CHEGOU na agenda do dia do profissional', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);
    await registrarChegada(id).expect(200);

    const agenda = await request(app.getHttpServer())
      .get('/api/v1/agenda')
      .query({ profissionalId, data: diaEmRecife(new Date()) });

    expect(agenda.status).toBe(200);
    const linha = agenda.body.horarios.find((h: { agendamento: { id: string } | null }) => h.agendamento?.id === id);
    expect(linha?.agendamento).toMatchObject({ id, status: 'CHEGOU' });
  });

  it.each([
    ['ontem', -1],
    ['amanhã', 1],
  ])('Cenário: bloqueia chegada em agendamento de %s com "O agendamento não é para hoje"', async (_dia, deslocamento) => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO, meioDiaEmRecife(deslocamento));

    const resposta = await registrarChegada(id);

    expect(resposta.status).toBe(409);
    expect(resposta.headers['content-type']).toContain('application/problem+json');
    expect(resposta.body).toMatchObject({
      status: 409,
      code: 'AGENDAMENTO_NAO_E_HOJE',
      detail: 'O agendamento não é para hoje.',
    });
    const depois = await prisma.agendamento.findUniqueOrThrow({ where: { id } });
    expect(depois).toMatchObject({ status: StatusAgendamento.CONFIRMADO, chegadaEm: null });
  });

  it.each([
    [StatusAgendamento.CANCELADO, 'Agendamento cancelado não aceita chegada.'],
    [StatusAgendamento.FALTOU, 'Agendamento com falta registrada não aceita chegada.'],
    [StatusAgendamento.REMARCADO, 'Agendamento remarcado não aceita chegada. Registre a chegada no novo agendamento.'],
    [StatusAgendamento.CHEGOU, 'A chegada deste agendamento já foi registrada.'],
  ])('Cenário: bloqueia chegada em agendamento %s de hoje', async (status, mensagem) => {
    const id = await criarAgendamento(status);

    const resposta = await registrarChegada(id);

    expect(resposta.status).toBe(409);
    expect(resposta.body).toMatchObject({ status: 409, code: 'CHEGADA_NAO_PERMITIDA', detail: mensagem });
    const historico = await prisma.historicoStatus.count({ where: { agendamentoId: id } });
    expect(historico).toBe(1);
  });

  it('duas chegadas simultâneas: só uma passa, a outra recebe 409', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);

    const respostas = await Promise.all([registrarChegada(id), registrarChegada(id), registrarChegada(id)]);

    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    // Quem perde a corrida recebe um 409 com code específico, e não o CONFLICT genérico.
    for (const recusada of respostas.filter((r) => r.status === 409)) {
      expect(recusada.body.code).toMatch(/^(CHEGADA_NAO_PERMITIDA|TRANSICAO_NAO_PERMITIDA|AGENDAMENTO_ALTERADO_POR_OUTRA_OPERACAO)$/);
    }
    const chegadas = await prisma.historicoStatus.count({
      where: { agendamentoId: id, statusNovo: StatusAgendamento.CHEGOU },
    });
    expect(chegadas).toBe(1);
  });

  it('responde 404 quando o agendamento não existe', async () => {
    const resposta = await registrarChegada(randomUUID());

    expect(resposta.status).toBe(404);
    expect(resposta.body).toMatchObject({ status: 404, detail: 'Agendamento não encontrado.' });
  });

  it('responde 400 quando o id não é UUID', async () => {
    const resposta = await registrarChegada('nao-e-uuid');

    expect(resposta.status).toBe(400);
  });

  it('responde 400 quando a observação passa de 500 caracteres', async () => {
    const id = await criarAgendamento(StatusAgendamento.CONFIRMADO);

    const resposta = await registrarChegada(id, { observacao: 'x'.repeat(501) });

    expect(resposta.status).toBe(400);
    expect(resposta.body.errors).toHaveProperty('observacao');
  });
});

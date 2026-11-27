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
const DIA = '2031-10-06';

/** Horário do dia de teste em Recife (UTC-3). */
function emRecife(hora: string): Date {
  return new Date(`${DIA}T${hora}:00.000-03:00`);
}

describe('Agendamentos (e2e) — POST /agendamentos/:id/cancelamento (US-08)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionalId = randomUUID();
  const slots: string[] = [];
  // Um slot de 30 min por agendamento criado nos testes: 08:00, 08:30, ..., 13:30.
  const HORAS = Array.from({ length: 12 }, (_, i) => {
    const minutos = 8 * 60 + i * 30;
    return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
  });
  let proximoSlot = 0;

  /** Agendamento num slot próprio (cada teste usa um horário diferente). */
  async function criarAgendamento(status: StatusAgendamento): Promise<{ id: string; slotId: string }> {
    const slotId = slots[proximoSlot];
    const inicio = emRecife(HORAS[proximoSlot]);
    proximoSlot += 1;
    const { id } = await prisma.agendamento.create({
      data: {
        slotId,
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
            em: new Date(Date.now() - 24 * 60 * 60 * 1000),
            responsavelId: USUARIO_E2E.id,
          },
        },
      },
    });
    return { id, slotId };
  }

  const cancelar = (id: string, corpo: object) =>
    request(app.getHttpServer()).post(`${ROTA}/${id}/cancelamento`).send(corpo);

  async function linhaDoSlotNaAgenda(slotId: string) {
    const agenda = await request(app.getHttpServer()).get('/api/v1/agenda').query({ profissionalId, data: DIA });
    return agenda.body.horarios.filter((h: { slotId: string | null }) => h.slotId === slotId);
  }

  beforeAll(async () => {
    app = await criarAppE2E();
    prisma = app.get(PrismaService);
    const disponibilidade = await prisma.disponibilidade.create({
      data: {
        profissionalId,
        clinicaId: CLINICA_ID,
        servicoId: SERVICO_ID,
        data: new Date(`${DIA}T00:00:00.000Z`),
        inicio: new Date('1970-01-01T08:00:00.000Z'),
        fim: new Date('1970-01-01T14:00:00.000Z'),
        modalidade: Modalidade.PRESENCIAL,
        duracaoSlotMin: 30,
        slots: {
          create: HORAS.map((hora) => ({
            inicio: emRecife(hora),
            fim: new Date(emRecife(hora).getTime() + 30 * 60 * 1000),
          })),
        },
      },
      include: { slots: { orderBy: { inicio: 'asc' } } },
    });
    slots.push(...disponibilidade.slots.map((slot) => slot.id));
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.agendamento.deleteMany({ where: { profissionalId } });
      await prisma.disponibilidade.deleteMany({ where: { profissionalId } });
    }
    await app?.close();
  });

  it('Cenário: cancelamento com motivo — CANCELADO, horário livre de novo e histórico completo', async () => {
    const { id, slotId } = await criarAgendamento(StatusAgendamento.CONFIRMADO);
    expect((await linhaDoSlotNaAgenda(slotId)).some((h: { agendamento: unknown }) => h.agendamento === null)).toBe(false);

    const resposta = await cancelar(id, { motivo: 'Paciente com viagem', solicitante: 'PACIENTE' });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({
      id,
      status: 'CANCELADO',
      motivoCancelamento: 'Paciente com viagem',
      canceladoPorId: USUARIO_E2E.id,
    });
    expect(resposta.body.canceladoEm).not.toBeNull();
    expect(resposta.body.historico.at(-1)).toMatchObject({
      statusAnterior: 'CONFIRMADO',
      statusNovo: 'CANCELADO',
      responsavelId: USUARIO_E2E.id,
      observacao: 'Cancelado a pedido do paciente. Motivo: Paciente com viagem',
    });

    // O horário volta a ficar livre, e o agendamento cancelado continua registrado (não é apagado).
    const linhas = await linhaDoSlotNaAgenda(slotId);
    expect(linhas.some((h: { agendamento: unknown }) => h.agendamento === null)).toBe(true);
    expect(await prisma.agendamento.count({ where: { id } })).toBe(1);
  });

  it('a recepção cancela depois de confirmar com o paciente que ele não vai comparecer', async () => {
    const { id } = await criarAgendamento(StatusAgendamento.AGENDADO);

    const resposta = await cancelar(id, { motivo: 'Imprevisto pessoal', solicitante: 'RECEPCAO' });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ status: 'CANCELADO', canceladoPorId: USUARIO_E2E.id });
    expect(resposta.body.historico.at(-1).observacao).toBe(
      'Cancelado pela recepção, que confirmou com o paciente que ele não vai comparecer. Motivo: Imprevisto pessoal',
    );
  });

  it.each([{}, { motivo: '' }, { motivo: '   ' }])(
    'Cenário: falha — cancelar sem motivo (%j) responde "Informe o motivo do cancelamento."',
    async (corpo) => {
      const { id } = await criarAgendamento(StatusAgendamento.CONFIRMADO);

      const resposta = await cancelar(id, { ...corpo, solicitante: 'PACIENTE' });

      expect(resposta.status).toBe(400);
      expect(resposta.headers['content-type']).toContain('application/problem+json');
      expect(resposta.body).toMatchObject({
        detail: 'Informe o motivo do cancelamento.',
        errors: { motivo: ['Informe o motivo do cancelamento.'] },
      });
      expect((await prisma.agendamento.findUniqueOrThrow({ where: { id } })).status).toBe(StatusAgendamento.CONFIRMADO);
    },
  );

  it('exige a origem do cancelamento e recusa valor desconhecido (inclusive os antigos CLINICA/PROFISSIONAL)', async () => {
    const { id } = await criarAgendamento(StatusAgendamento.AGENDADO);

    const semSolicitante = await cancelar(id, { motivo: 'Viagem' });
    expect(semSolicitante.status).toBe(400);
    expect(semSolicitante.body.detail).toBe('Informe a origem do cancelamento.');

    for (const solicitante of ['VIZINHO', 'CLINICA', 'PROFISSIONAL']) {
      const invalido = await cancelar(id, { motivo: 'Viagem', solicitante });
      expect(invalido.status).toBe(400);
      expect(invalido.body.errors).toHaveProperty('solicitante');
    }
  });

  it.each([StatusAgendamento.REALIZADO, StatusAgendamento.EM_ATENDIMENTO, StatusAgendamento.CHEGOU])(
    'Cenário: falha — não cancela agendamento %s e não libera o horário',
    async (status) => {
      const { id, slotId } = await criarAgendamento(status);

      const resposta = await cancelar(id, { motivo: 'Viagem', solicitante: 'RECEPCAO' });

      expect(resposta.status).toBe(409);
      expect(resposta.body.code).toBe('CANCELAMENTO_NAO_PERMITIDO');
      expect((await prisma.agendamento.findUniqueOrThrow({ where: { id } })).status).toBe(status);
      expect((await linhaDoSlotNaAgenda(slotId)).some((h: { agendamento: unknown }) => h.agendamento === null)).toBe(
        false,
      );
    },
  );

  it('dois cancelamentos simultâneos: só um passa', async () => {
    const { id } = await criarAgendamento(StatusAgendamento.CONFIRMADO);
    const corpo = { motivo: 'Viagem', solicitante: 'PACIENTE' };

    const respostas = await Promise.all([cancelar(id, corpo), cancelar(id, corpo), cancelar(id, corpo)]);

    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(
      await prisma.historicoStatus.count({ where: { agendamentoId: id, statusNovo: StatusAgendamento.CANCELADO } }),
    ).toBe(1);
  });

  it('responde 404 para agendamento inexistente e 400 para id inválido ou motivo longo demais', async () => {
    const corpo = { motivo: 'Viagem', solicitante: 'PACIENTE' };
    expect((await cancelar(randomUUID(), corpo)).status).toBe(404);
    expect((await cancelar('nao-e-uuid', corpo)).status).toBe(400);

    const resposta = await cancelar(randomUUID(), { motivo: 'x'.repeat(501), solicitante: 'PACIENTE' });
    expect(resposta.status).toBe(400);
    expect(resposta.body.errors).toHaveProperty('motivo');
  });
});

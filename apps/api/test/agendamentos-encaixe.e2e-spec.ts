import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { diaEmRecife } from '../src/disponibilidades/horario';
import { PrismaService } from '../src/prisma/prisma.service';
import { criarAppE2E, USUARIO_E2E } from './app-e2e';

const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';
const PAC_CARLOS_ID = '00000000-0000-4000-a000-000000000020';
const PAC_LUANA_ID = '00000000-0000-4000-a000-000000000021';
const PAC_MARIA_ID = '00000000-0000-4000-a000-000000000022';
const PAC_MARIA_HOMONIMA_ID = '00000000-0000-4000-a000-000000000023';
const ROTA = '/api/v1/agendamentos/encaixes';
/** Dia futuro do Gherkin da US-13 (06/10), num ano que não chega durante os testes. */
const DIA = '2035-10-06';

function isoEmRecife(data: string, hora: string): string {
  return new Date(`${data}T${hora}:00.000-03:00`).toISOString();
}

describe('Agendamentos (e2e) — POST /agendamentos/encaixes (US-13)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionais: string[] = [];

  /** Profissional novo com a manhã de DIA inteira ocupada (08:00–12:00, 8 slots). */
  async function agendaCheia(): Promise<string> {
    const profissionalId = randomUUID();
    profissionais.push(profissionalId);
    const resposta = await request(app.getHttpServer())
      .post('/api/v1/disponibilidades')
      .send({
        profissionalId,
        clinicaId: CLINICA_ID,
        servicoId: SERVICO_ID,
        data: DIA,
        inicio: '08:00',
        fim: '12:00',
        modalidade: 'PRESENCIAL',
        duracaoSlotMin: 30,
      })
      .expect(201);
    for (const [indice, slot] of (resposta.body.slots as { id: string }[]).entries()) {
      // Ocupa todos os slots com dois pacientes que os cenários não encaixam.
      await prisma.agendamento.create({
        data: {
          slotId: slot.id,
          pacienteId: indice % 2 === 0 ? PAC_LUANA_ID : PAC_MARIA_HOMONIMA_ID,
          profissionalId,
          servicoId: SERVICO_ID,
          clinicaId: CLINICA_ID,
          inicio: new Date(Date.parse(isoEmRecife(DIA, '08:00')) + indice * 30 * 60 * 1000),
          fim: new Date(Date.parse(isoEmRecife(DIA, '08:30')) + indice * 30 * 60 * 1000),
          tipoAtendimento: 'CONSULTA',
          modalidade: 'PRESENCIAL',
        },
      });
    }
    return profissionalId;
  }

  const encaixar = (corpo: Record<string, unknown>) => request(app.getHttpServer()).post(ROTA).send(corpo);
  const corpoBase = (profissionalId: string, extra: Record<string, unknown> = {}) => ({
    profissionalId,
    pacienteId: PAC_CARLOS_ID,
    data: DIA,
    hora: '10:30',
    tipoAtendimento: 'CONSULTA',
    autorizadoPor: 'Dra. Ana Lima',
    motivo: 'Dor aguda, não pode esperar',
    ...extra,
  });

  beforeAll(async () => {
    process.env.ENCAIXE_LIMITE_POR_TURNO = '2';
    app = await criarAppE2E();
    prisma = app.get(PrismaService);
  });

  // Cada cenário começa sem os agendamentos do anterior: o mesmo paciente aparece em vários testes no mesmo dia.
  afterEach(async () => {
    await prisma.agendamento.deleteMany({ where: { profissionalId: { in: profissionais } } });
  });

  afterAll(async () => {
    delete process.env.ENCAIXE_LIMITE_POR_TURNO;
    if (prisma) {
      await prisma.agendamento.deleteMany({ where: { profissionalId: { in: profissionais } } });
      await prisma.disponibilidade.deleteMany({ where: { profissionalId: { in: profissionais } } });
    }
    await app?.close();
  });

  it('Cenário: encaixe autorizado em agenda sem horário livre — AGENDADO, marcado como encaixe e visível na agenda', async () => {
    const profissionalId = await agendaCheia();

    const resposta = await encaixar(corpoBase(profissionalId, { autorizadoPor: '  Dra. Ana Lima  ' }));

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({
      status: 'AGENDADO',
      encaixe: true,
      encaixeAutorizadoPor: 'Dra. Ana Lima',
      slot: null,
      inicio: isoEmRecife(DIA, '10:30'),
      fim: isoEmRecife(DIA, '11:00'),
      modalidade: 'PRESENCIAL',
      paciente: { id: PAC_CARLOS_ID },
      servico: { id: SERVICO_ID },
      clinica: { id: CLINICA_ID },
      motivo: 'Dor aguda, não pode esperar',
    });
    expect(resposta.body.historico).toEqual([
      expect.objectContaining({
        statusNovo: 'AGENDADO',
        responsavelId: USUARIO_E2E.id,
        observacao: 'Encaixe autorizado por Dra. Ana Lima. Motivo: Dor aguda, não pode esperar',
      }),
    ]);

    const agenda = await request(app.getHttpServer()).get('/api/v1/agenda').query({ data: DIA, profissionalId });
    const linha = agenda.body.horarios.find((h: { agendamento: { id: string } | null }) => h.agendamento?.id === resposta.body.id);
    expect(linha).toMatchObject({ slotId: null, agendamento: { encaixe: true, status: 'AGENDADO' } });
    expect(agenda.body.horarios.filter((h: { agendamento: unknown }) => h.agendamento === null)).toHaveLength(0);
  });

  it('Cenário: falha — encaixe sem informar quem autorizou não é criado', async () => {
    const profissionalId = await agendaCheia();

    const semAutorizacao = await encaixar(corpoBase(profissionalId, { autorizadoPor: undefined }));
    const autorizacaoEmBranco = await encaixar(corpoBase(profissionalId, { autorizadoPor: '   ' }));

    for (const resposta of [semAutorizacao, autorizacaoEmBranco]) {
      expect(resposta.status).toBe(400);
      expect(resposta.body.errors.autorizadoPor).toContain('Informe quem autorizou o encaixe');
    }
    expect(await prisma.agendamento.count({ where: { profissionalId, encaixe: true } })).toBe(0);
  });

  it('Cenário: falha — limite de 2 encaixes no turno da manhã bloqueia o terceiro', async () => {
    const profissionalId = await agendaCheia();
    await encaixar(corpoBase(profissionalId, { hora: '09:15', pacienteId: PAC_CARLOS_ID })).expect(201);
    await encaixar(corpoBase(profissionalId, { hora: '10:15', pacienteId: PAC_MARIA_ID })).expect(201);

    const terceiro = await encaixar(corpoBase(profissionalId, { hora: '11:15', pacienteId: PAC_CARLOS_ID }));

    expect(terceiro.status).toBe(409);
    expect(terceiro.body).toMatchObject({
      code: 'LIMITE_ENCAIXES_TURNO',
      detail: 'Limite de encaixes do turno atingido',
      limite: 2,
      turno: 'manhã',
    });
    // A tarde é outro turno: ainda aceita.
    await encaixar(corpoBase(profissionalId, { hora: '14:00', pacienteId: PAC_CARLOS_ID })).expect(201);
  });

  it('encaixe cancelado não conta para o limite do turno', async () => {
    const profissionalId = await agendaCheia();
    const primeiro = await encaixar(corpoBase(profissionalId, { hora: '09:15' })).expect(201);
    await encaixar(corpoBase(profissionalId, { hora: '10:15', pacienteId: PAC_MARIA_ID })).expect(201);
    await prisma.agendamento.update({ where: { id: primeiro.body.id }, data: { status: StatusAgendamento.CANCELADO } });

    await encaixar(corpoBase(profissionalId, { hora: '11:15' })).expect(201);
  });

  it('o mesmo paciente não pode ter dois agendamentos no mesmo horário', async () => {
    const profissionalId = await agendaCheia();
    await encaixar(corpoBase(profissionalId, { hora: '10:30' })).expect(201);

    const resposta = await encaixar(corpoBase(profissionalId, { hora: '10:45' }));

    expect(resposta.status).toBe(409);
    expect(resposta.body.code).toBe('CONFLITO_PACIENTE');
  });

  it('segue o fluxo normal: chegada, atendimento e cancelamento', async () => {
    const profissionalId = await agendaCheia();
    const { body } = await encaixar(corpoBase(profissionalId, { hora: '07:00' })).expect(201);

    const cancelado = await request(app.getHttpServer())
      .post(`/api/v1/agendamentos/${body.id}/cancelamento`)
      .send({ motivo: 'Paciente desistiu', solicitante: 'PACIENTE' });

    expect(cancelado.status).toBe(200);
    expect(cancelado.body).toMatchObject({ status: 'CANCELADO', encaixe: true });
  });

  it('profissional sem agenda no dia não recebe encaixe', async () => {
    const resposta = await encaixar(corpoBase(randomUUID()));
    expect(resposta.status).toBe(409);
    expect(resposta.body.code).toBe('PROFISSIONAL_SEM_AGENDA_NO_DIA');
  });

  it('dia que já passou é recusado', async () => {
    const profissionalId = await agendaCheia();
    const ontem = diaEmRecife(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const resposta = await encaixar(corpoBase(profissionalId, { data: ontem }));
    expect(resposta.status).toBe(409);
    expect(resposta.body.code).toBe('DIA_JA_PASSOU');
  });

  it('motivo, hora e data inválidos dão 400', async () => {
    const profissionalId = await agendaCheia();
    const resposta = await encaixar(corpoBase(profissionalId, { motivo: '', hora: '25:00', data: '2035-02-30' }));
    expect(resposta.status).toBe(400);
    expect(resposta.body.errors).toHaveProperty('motivo');
    expect(resposta.body.errors).toHaveProperty('hora');
  });
});

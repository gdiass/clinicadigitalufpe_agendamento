import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Modalidade, Prisma, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { STATUS_QUE_LIBERAM_SLOT } from '../src/agendamentos/ocupacao-slot';
import { PrismaService } from '../src/prisma/prisma.service';
import { criarAppE2E, USUARIO_E2E } from './app-e2e';

const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';
const PAC_CARLOS_ID = '00000000-0000-4000-a000-000000000020';
const PAC_LUANA_ID = '00000000-0000-4000-a000-000000000021';
const PAC_MARIA_ID = '00000000-0000-4000-a000-000000000022';
const PAC_MARIA_HOMONIMA_ID = '00000000-0000-4000-a000-000000000023';
const PACIENTES = [PAC_CARLOS_ID, PAC_LUANA_ID, PAC_MARIA_ID, PAC_MARIA_HOMONIMA_ID];
const ROTA = '/api/v1/agendamentos';

/** Instante em Recife (UTC-3) no formato ISO que a API devolve. */
function isoEmRecife(data: string, hora: string): string {
  return new Date(`${data}T${hora}:00.000-03:00`).toISOString();
}

interface SlotCriado {
  id: string;
  inicio: string;
  fim: string;
}

describe('Agendamentos (e2e) — POST /agendamentos (US-03)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionaisCriados: string[] = [];

  /** Cadastra uma disponibilidade pela API, com um profissional novo, e devolve os slots por hora (HH:mm). */
  async function criarAgenda(
    data: string,
    inicio: string,
    fim: string,
    duracaoSlotMin = 30,
    modalidade: Modalidade = Modalidade.PRESENCIAL,
    profissionalId: string = randomUUID(),
    servicoId: string = SERVICO_ID,
  ): Promise<{ profissionalId: string; slots: Record<string, SlotCriado> }> {
    profissionaisCriados.push(profissionalId);
    const resposta = await request(app.getHttpServer())
      .post('/api/v1/disponibilidades')
      .send({ profissionalId, clinicaId: CLINICA_ID, servicoId, data, inicio, fim, modalidade, duracaoSlotMin })
      .expect(201);
    const slots: Record<string, SlotCriado> = {};
    for (const slot of resposta.body.slots as SlotCriado[]) {
      const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Recife' }).format(
        new Date(slot.inicio),
      );
      slots[hora] = slot;
    }
    return { profissionalId, slots };
  }

  /** Grava um agendamento direto no banco, sem passar pela regra do service (estado arbitrário ou encaixe). */
  async function inserirAgendamento(dados: {
    slotId: string | null;
    pacienteId: string;
    profissionalId: string;
    inicio: string;
    fim: string;
    status?: StatusAgendamento;
  }): Promise<string> {
    if (!profissionaisCriados.includes(dados.profissionalId)) profissionaisCriados.push(dados.profissionalId);
    const { id } = await prisma.agendamento.create({
      data: {
        ...dados,
        inicio: new Date(dados.inicio),
        fim: new Date(dados.fim),
        servicoId: SERVICO_ID,
        clinicaId: CLINICA_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.PRESENCIAL,
      },
    });
    return id;
  }

  function agendar(corpo: Record<string, unknown>) {
    return request(app.getHttpServer()).post(ROTA).send(corpo);
  }

  beforeAll(async () => {
    app = await criarAppE2E();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.agendamento.deleteMany({ where: { profissionalId: { in: profissionaisCriados } } });
      await prisma.disponibilidade.deleteMany({ where: { profissionalId: { in: profissionaisCriados } } });
    }
    await app?.close();
  });

  describe('Cenário: agendamento em horário livre', () => {
    const DATA = '2033-03-06';
    let ana: Awaited<ReturnType<typeof criarAgenda>>;

    beforeAll(async () => {
      ana = await criarAgenda(DATA, '08:00', '10:00');
    });

    it('cria AGENDADO com os dados do slot, o histórico inicial e o 09:00 passa a aparecer ocupado', async () => {
      const resposta = await agendar({
        slotId: ana.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
        motivo: '  Dor lombar  ',
        origemDemanda: '   ',
      }).expect(201);

      expect(resposta.body).toMatchObject({
        status: StatusAgendamento.AGENDADO,
        inicio: isoEmRecife(DATA, '09:00'),
        fim: isoEmRecife(DATA, '09:30'),
        modalidade: Modalidade.PRESENCIAL,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
        paciente: { id: PAC_CARLOS_ID },
        profissional: { id: ana.profissionalId },
        clinica: { id: CLINICA_ID },
        servico: { id: SERVICO_ID },
        slot: { id: ana.slots['09:00'].id, inicio: isoEmRecife(DATA, '09:00'), fim: isoEmRecife(DATA, '09:30') },
        motivo: 'Dor lombar',
        origemDemanda: null,
        confirmadoEm: null,
        canalConfirmacao: null,
        chegadaEm: null,
        canceladoEm: null,
        agendamentoOrigemId: null,
        estudante: null,
        preceptor: null,
        encaixe: false,
        encaixeAutorizadoPor: null,
      });
      expect(resposta.body.historico).toEqual([
        {
          id: expect.any(String),
          statusAnterior: null,
          statusNovo: StatusAgendamento.AGENDADO,
          em: expect.any(String),
          responsavelId: USUARIO_E2E.id,
          observacao: null,
        },
      ]);

      const detalhe = await request(app.getHttpServer()).get(`${ROTA}/${resposta.body.id}`).expect(200);
      expect(detalhe.body).toEqual(resposta.body);

      const agenda = await request(app.getHttpServer())
        .get('/api/v1/agenda')
        .query({ data: DATA, profissionalId: ana.profissionalId })
        .expect(200);
      const linhasDas9 = agenda.body.horarios.filter((h: { inicio: string }) => h.inicio === isoEmRecife(DATA, '09:00'));
      expect(linhasDas9).toHaveLength(1);
      expect(linhasDas9[0].agendamento).toMatchObject({ id: resposta.body.id, status: StatusAgendamento.AGENDADO });
    });

    it('agenda num slot que só tem agendamento CANCELADO (o slot está livre)', async () => {
      const slot = ana.slots['08:00'];
      await prisma.agendamento.create({
        data: {
          slotId: slot.id,
          pacienteId: PAC_MARIA_ID,
          profissionalId: ana.profissionalId,
          servicoId: SERVICO_ID,
          clinicaId: CLINICA_ID,
          inicio: new Date(slot.inicio),
          fim: new Date(slot.fim),
          tipoAtendimento: TipoAtendimento.CONSULTA,
          modalidade: Modalidade.PRESENCIAL,
          status: StatusAgendamento.CANCELADO,
        },
      });

      const resposta = await agendar({
        slotId: slot.id,
        pacienteId: PAC_LUANA_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(201);

      expect(resposta.body.status).toBe(StatusAgendamento.AGENDADO);
    });

    it('herda a modalidade da disponibilidade (REMOTO)', async () => {
      const remota = await criarAgenda(DATA, '14:00', '15:00', 30, Modalidade.REMOTO);

      const resposta = await agendar({
        slotId: remota.slots['14:00'].id,
        pacienteId: PAC_MARIA_HOMONIMA_ID,
        tipoAtendimento: TipoAtendimento.RETORNO,
      }).expect(201);

      expect(resposta.body.modalidade).toBe(Modalidade.REMOTO);
    });
  });

  describe('Cenário: falha — horário já ocupado (conflito de agenda)', () => {
    const DATA = '2033-03-07';
    let ana: Awaited<ReturnType<typeof criarAgenda>>;

    beforeAll(async () => {
      ana = await criarAgenda(DATA, '08:00', '11:00');
      await agendar({ slotId: ana.slots['09:00'].id, pacienteId: PAC_LUANA_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);
      await agendar({ slotId: ana.slots['09:30'].id, pacienteId: PAC_MARIA_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);
    });

    it('bloqueia com "Horário indisponível" e sugere os próximos livres, pulando os ocupados', async () => {
      const resposta = await agendar({
        slotId: ana.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
      }).expect(409);

      expect(resposta.headers['content-type']).toContain('application/problem+json');
      expect(resposta.body).toMatchObject({
        status: 409,
        code: 'HORARIO_INDISPONIVEL',
        detail: 'Horário indisponível.',
        instance: ROTA,
      });
      expect(resposta.body.proximosHorariosLivres).toEqual(
        ['10:00', '10:30'].map((hora) => ({
          slotId: ana.slots[hora].id,
          inicio: ana.slots[hora].inicio,
          fim: ana.slots[hora].fim,
        })),
      );

      const doCarlos = await prisma.agendamento.count({ where: { pacienteId: PAC_CARLOS_ID, profissionalId: ana.profissionalId } });
      expect(doCarlos).toBe(0);
    });

    it('devolve lista vazia de sugestões quando não sobra horário livre depois do escolhido', async () => {
      await agendar({ slotId: ana.slots['10:00'].id, pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);
      await agendar({ slotId: ana.slots['10:30'].id, pacienteId: PAC_LUANA_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);

      const resposta = await agendar({
        slotId: ana.slots['10:00'].id,
        pacienteId: PAC_MARIA_HOMONIMA_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(409);

      expect(resposta.body.code).toBe('HORARIO_INDISPONIVEL');
      expect(resposta.body.proximosHorariosLivres).toEqual([]);
    });
  });

  describe('Cenário: falha — paciente já agendado no mesmo horário com outro profissional', () => {
    const DATA = '2033-03-08';
    let ana: Awaited<ReturnType<typeof criarAgenda>>;
    let paulo: Awaited<ReturnType<typeof criarAgenda>>;
    let agendamentoComPaulo: string;

    beforeAll(async () => {
      ana = await criarAgenda(DATA, '08:00', '12:00');
      paulo = await criarAgenda(DATA, '09:00', '10:00', 60);
      const resposta = await agendar({
        slotId: paulo.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(201);
      agendamentoComPaulo = resposta.body.id;
    });

    it('bloqueia o mesmo horário e informa o agendamento existente', async () => {
      const resposta = await agendar({
        slotId: ana.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
      }).expect(409);

      expect(resposta.body).toMatchObject({
        status: 409,
        code: 'CONFLITO_PACIENTE',
        detail: 'O paciente já tem agendamento em 08/03/2033, das 09:00 às 10:00.',
        agendamentoConflitante: {
          id: agendamentoComPaulo,
          status: StatusAgendamento.AGENDADO,
          inicio: isoEmRecife(DATA, '09:00'),
          fim: isoEmRecife(DATA, '10:00'),
          profissional: { id: paulo.profissionalId },
        },
      });
    });

    it('bloqueia horário que só se sobrepõe em parte (09:30 dentro de 09:00–10:00)', async () => {
      const resposta = await agendar({
        slotId: ana.slots['09:30'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
      }).expect(409);

      expect(resposta.body.code).toBe('CONFLITO_PACIENTE');
    });

    it('permite horário encostado antes (08:30–09:00, termina quando o outro começa)', async () => {
      await agendar({
        slotId: ana.slots['08:30'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
      }).expect(201);
    });

    it('bloqueia horário novo que contém o existente (60 min sobre um de 30)', async () => {
      await agendar({ slotId: ana.slots['10:30'].id, pacienteId: PAC_LUANA_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);
      const rui = await criarAgenda(DATA, '10:00', '11:00', 60);

      const resposta = await agendar({
        slotId: rui.slots['10:00'].id,
        pacienteId: PAC_LUANA_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(409);

      expect(resposta.body.code).toBe('CONFLITO_PACIENTE');
      expect(resposta.body.agendamentoConflitante.inicio).toBe(isoEmRecife(DATA, '10:30'));
    });

    it('bloqueia conflito com encaixe do paciente (agendamento sem slot)', async () => {
      const encaixe = await inserirAgendamento({
        slotId: null,
        pacienteId: PAC_MARIA_ID,
        profissionalId: randomUUID(),
        inicio: isoEmRecife(DATA, '11:00'),
        fim: isoEmRecife(DATA, '11:30'),
      });

      const resposta = await agendar({
        slotId: ana.slots['11:00'].id,
        pacienteId: PAC_MARIA_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(409);

      expect(resposta.body.code).toBe('CONFLITO_PACIENTE');
      expect(resposta.body.agendamentoConflitante.id).toBe(encaixe);
    });

    it('com os dois conflitos ao mesmo tempo, responde HORARIO_INDISPONIVEL (o slot é checado primeiro)', async () => {
      const resposta = await agendar({
        slotId: paulo.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(409);

      expect(resposta.body.code).toBe('HORARIO_INDISPONIVEL');
    });

    it('permite horário encostado (10:00, logo depois do fim do outro)', async () => {
      await agendar({
        slotId: ana.slots['10:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
      }).expect(201);
    });

    it('libera o horário depois que o outro agendamento é cancelado', async () => {
      await prisma.agendamento.update({ where: { id: agendamentoComPaulo }, data: { status: StatusAgendamento.CANCELADO } });

      await agendar({
        slotId: ana.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
      }).expect(201);
    });
  });

  describe('sugestões de próximos horários livres', () => {
    const DATA = '2033-03-15';
    const OUTRO_SERVICO_ID = randomUUID();
    let ana: Awaited<ReturnType<typeof criarAgenda>>;

    beforeAll(async () => {
      ana = await criarAgenda(DATA, '08:00', '11:30');
      await criarAgenda(DATA, '11:30', '12:30', 30, Modalidade.PRESENCIAL, ana.profissionalId, OUTRO_SERVICO_ID);
      await criarAgenda(DATA, '08:00', '12:30');
      await agendar({ slotId: ana.slots['08:30'].id, pacienteId: PAC_LUANA_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);
      await agendar({ slotId: ana.slots['11:00'].id, pacienteId: PAC_MARIA_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);
    });

    it('traz no máximo 3 (há 4 livres depois), em ordem, só depois do horário escolhido', async () => {
      const resposta = await agendar({
        slotId: ana.slots['08:30'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(409);

      expect(resposta.body.proximosHorariosLivres.map((h: { slotId: string }) => h.slotId)).toEqual(
        ['09:00', '09:30', '10:00'].map((hora) => ana.slots[hora].id),
      );
    });

    it('não sugere slot de outro serviço do mesmo profissional nem de outro profissional', async () => {
      const resposta = await agendar({
        slotId: ana.slots['11:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
      }).expect(409);

      expect(resposta.body.proximosHorariosLivres).toEqual([]);
    });
  });

  describe('validação', () => {
    const DATA = '2033-03-09';
    let ana: Awaited<ReturnType<typeof criarAgenda>>;

    beforeAll(async () => {
      ana = await criarAgenda(DATA, '08:00', '09:00');
    });

    it.each([
      ['sem tipoAtendimento', { pacienteId: PAC_CARLOS_ID }, 'tipoAtendimento'],
      ['tipoAtendimento fora do enum', { pacienteId: PAC_CARLOS_ID, tipoAtendimento: 'EXAME' }, 'tipoAtendimento'],
      ['pacienteId que não é UUID', { pacienteId: 'carlos', tipoAtendimento: TipoAtendimento.CONSULTA }, 'pacienteId'],
      ['campo que não existe no contrato', { pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA, status: 'CONFIRMADO' }, 'property'],
      ['motivo longo demais', { pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA, motivo: 'x'.repeat(501) }, 'motivo'],
      ['origemDemanda longa demais', { pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA, origemDemanda: 'x'.repeat(501) }, 'origemDemanda'],
      ['sem pacienteId', { tipoAtendimento: TipoAtendimento.CONSULTA }, 'pacienteId'],
    ])('400 para %s', async (_caso, corpo, campo) => {
      const resposta = await agendar({ slotId: ana.slots['08:00'].id, ...corpo }).expect(400);
      expect(resposta.body.code).toBe('VALIDATION_ERROR');
      expect(Object.keys(resposta.body.errors)).toContain(campo);
    });

    it('400 sem slotId', async () => {
      const resposta = await agendar({ pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(400);
      expect(Object.keys(resposta.body.errors)).toContain('slotId');
    });

    it('aceita motivo e origemDemanda com 500 caracteres', async () => {
      const resposta = await agendar({
        slotId: ana.slots['08:30'].id,
        pacienteId: PAC_LUANA_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        motivo: 'm'.repeat(500),
        origemDemanda: 'o'.repeat(500),
      }).expect(201);
      expect(resposta.body.motivo).toHaveLength(500);
      expect(resposta.body.origemDemanda).toHaveLength(500);
    });

    it('400 para slotId que não é UUID', async () => {
      const resposta = await agendar({ slotId: 'nove-horas', pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(400);
      expect(Object.keys(resposta.body.errors)).toContain('slotId');
    });

    it('400 no campo slotId para slot inexistente', async () => {
      const resposta = await agendar({ slotId: randomUUID(), pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(400);
      expect(resposta.body.errors).toEqual({ slotId: ['Horário não encontrado na agenda.'] });
    });

    it('400 no campo pacienteId para paciente fora do Cadastro', async () => {
      const resposta = await agendar({ slotId: ana.slots['08:00'].id, pacienteId: randomUUID(), tipoAtendimento: TipoAtendimento.CONSULTA }).expect(400);
      expect(resposta.body.errors).toEqual({ pacienteId: ['Paciente não encontrado no Cadastro.'] });
      expect(await prisma.agendamento.count({ where: { slotId: ana.slots['08:00'].id } })).toBe(0);
    });
  });

  describe('concorrência', () => {
    const TENTATIVAS = 10;

    it('10 pedidos simultâneos no mesmo slot: um 201 e o resto 409, sem 500', async () => {
      const agenda = await criarAgenda('2033-03-12', '08:00', '08:30');
      const slotId = agenda.slots['08:00'].id;

      const respostas = await Promise.all(
        Array.from({ length: TENTATIVAS }, (_, i) =>
          agendar({ slotId, pacienteId: PACIENTES[i % PACIENTES.length], tipoAtendimento: TipoAtendimento.CONSULTA }),
        ),
      );

      const status = respostas.map((r) => r.status).sort();
      expect(status).toEqual([201, ...Array(TENTATIVAS - 1).fill(409)]);
      for (const resposta of respostas.filter((r) => r.status === 409)) {
        expect(resposta.body.code).toBe('HORARIO_INDISPONIVEL');
      }
      const ativos = await prisma.agendamento.count({
        where: { slotId, status: { notIn: [StatusAgendamento.CANCELADO, StatusAgendamento.REMARCADO] } },
      });
      expect(ativos).toBe(1);
    });

    it('10 pedidos simultâneos do mesmo paciente no mesmo horário com profissionais diferentes: só um entra', async () => {
      const agendas = await Promise.all(Array.from({ length: TENTATIVAS }, () => criarAgenda('2033-03-13', '08:00', '08:30')));

      const respostas = await Promise.all(
        agendas.map((agenda) =>
          agendar({ slotId: agenda.slots['08:00'].id, pacienteId: PAC_LUANA_ID, tipoAtendimento: TipoAtendimento.CONSULTA }),
        ),
      );

      const status = respostas.map((r) => r.status).sort();
      expect(status).toEqual([201, ...Array(TENTATIVAS - 1).fill(409)]);
      for (const resposta of respostas.filter((r) => r.status === 409)) {
        expect(resposta.body.code).toBe('CONFLITO_PACIENTE');
      }
    });
  });

  describe('estados que liberam ou seguram o horário', () => {
    const TODOS = Object.values(StatusAgendamento);

    it.each(TODOS.map((status, i) => [status, i] as const))(
      'agendamento %s no slot e do paciente: só CANCELADO e REMARCADO liberam',
      async (status, i) => {
        const data = `2033-04-${String(10 + i).padStart(2, '0')}`;
        const ana = await criarAgenda(data, '08:00', '08:30');
        const paulo = await criarAgenda(data, '08:00', '08:30');
        const slot = ana.slots['08:00'];
        await inserirAgendamento({
          slotId: slot.id,
          pacienteId: PAC_MARIA_ID,
          profissionalId: ana.profissionalId,
          inicio: slot.inicio,
          fim: slot.fim,
          status,
        });
        const libera = STATUS_QUE_LIBERAM_SLOT.includes(status);

        const noSlot = await agendar({ slotId: slot.id, pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA });
        expect(noSlot.status).toBe(libera ? 201 : 409);
        if (!libera) expect(noSlot.body.code).toBe('HORARIO_INDISPONIVEL');

        const doPaciente = await agendar({
          slotId: paulo.slots['08:00'].id,
          pacienteId: PAC_MARIA_ID,
          tipoAtendimento: TipoAtendimento.CONSULTA,
        });
        expect(doPaciente.status).toBe(libera ? 201 : 409);
        if (!libera) expect(doPaciente.body.code).toBe('CONFLITO_PACIENTE');
      },
    );

    it('STATUS_QUE_LIBERAM_SLOT é exatamente CANCELADO e REMARCADO', () => {
      expect([...STATUS_QUE_LIBERAM_SLOT].sort()).toEqual([StatusAgendamento.CANCELADO, StatusAgendamento.REMARCADO]);
    });
  });

  describe('índice único parcial do slot (migration 20261126)', () => {
    it('o predicado do índice no banco tem exatamente os estados de STATUS_QUE_LIBERAM_SLOT', async () => {
      const [indice] = await prisma.$queryRaw<{ indexdef: string }[]>`
        SELECT indexdef FROM pg_indexes WHERE indexname = 'agendamentos_slot_ocupado_uma_vez'`;
      expect(indice.indexdef).toMatch(/CREATE UNIQUE INDEX .* ON public\.agendamentos USING btree \(slot_id\) WHERE/);
      const estadosNoPredicado = [...indice.indexdef.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]).sort();
      expect(estadosNoPredicado).toEqual([...STATUS_QUE_LIBERAM_SLOT].sort());
    });

    it('o banco recusa um segundo agendamento ativo no mesmo slot, mesmo sem passar pelo service', async () => {
      const agenda = await criarAgenda('2033-03-14', '08:00', '08:30');
      const slot = agenda.slots['08:00'];
      await agendar({ slotId: slot.id, pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA }).expect(201);

      const dados = {
        slotId: slot.id,
        pacienteId: PAC_LUANA_ID,
        profissionalId: agenda.profissionalId,
        servicoId: SERVICO_ID,
        clinicaId: CLINICA_ID,
        inicio: new Date(slot.inicio),
        fim: new Date(slot.fim),
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.PRESENCIAL,
      };

      const erro = await prisma.agendamento.create({ data: dados }).catch((e: unknown) => e);
      expect(erro).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
      expect((erro as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');

      for (const status of [StatusAgendamento.CANCELADO, StatusAgendamento.REMARCADO]) {
        await expect(prisma.agendamento.create({ data: { ...dados, status } })).resolves.toBeDefined();
      }
    });
  });

  describe('horário que já passou', () => {
    it('recusa com 409 HORARIO_JA_PASSOU e não cria o agendamento', async () => {
      const ontem = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(new Date(Date.now() - 24 * 60 * 60 * 1000));
      const { profissionalId, slots } = await criarAgenda(ontem, '08:00', '08:30');

      const resposta = await request(app.getHttpServer())
        .post(ROTA)
        .send({ slotId: slots['08:00'].id, pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA })
        .expect(409);

      expect(resposta.body).toMatchObject({ code: 'HORARIO_JA_PASSOU', detail: 'Este horário já passou. Escolha um horário futuro.' });
      expect(await prisma.agendamento.count({ where: { profissionalId } })).toBe(0);
    });

    it('recusa também o slot que começa exatamente agora (o limite conta como já passou)', async () => {
      const daquiA30Dias = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife' }).format(
        new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      );
      const { profissionalId, slots } = await criarAgenda(daquiA30Dias, '08:00', '08:30');

      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(slots['08:00'].inicio));
      try {
        const resposta = await request(app.getHttpServer())
          .post(ROTA)
          .send({ slotId: slots['08:00'].id, pacienteId: PAC_CARLOS_ID, tipoAtendimento: TipoAtendimento.CONSULTA })
          .expect(409);

        expect(resposta.body).toMatchObject({ code: 'HORARIO_JA_PASSOU' });
      } finally {
        vi.useRealTimers();
      }
      expect(await prisma.agendamento.count({ where: { profissionalId } })).toBe(0);
    });
  });
});

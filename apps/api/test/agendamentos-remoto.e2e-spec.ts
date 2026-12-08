import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { BASE_LINK_SALA_MOCK } from '../src/telessaude/telessaude.mock';
import { criarAppE2E } from './app-e2e';

const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';
const PAC_CARLOS_ID = '00000000-0000-4000-a000-000000000020';
const PAC_LUANA_ID = '00000000-0000-4000-a000-000000000021';
const ROTA = '/api/v1/agendamentos';
const MENSAGEM_SEM_REMOTO = 'Este horário não oferece atendimento remoto.';

interface SlotCriado {
  id: string;
  inicio: string;
  fim: string;
}

/** Instante em Recife (UTC-3) no formato ISO que a API devolve. */
function isoEmRecife(data: string, hora: string): string {
  return new Date(`${data}T${hora}:00.000-03:00`).toISOString();
}

describe('Agendamentos (e2e) — atendimento remoto (US-10)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionaisCriados: string[] = [];

  /** Cadastra uma disponibilidade pela API, com um profissional novo, e devolve os slots por hora (HH:mm). */
  async function criarAgenda(
    data: string,
    inicio: string,
    fim: string,
    modalidade: Modalidade,
  ): Promise<{ profissionalId: string; slots: Record<string, SlotCriado> }> {
    const profissionalId = randomUUID();
    profissionaisCriados.push(profissionalId);
    const resposta = await request(app.getHttpServer())
      .post('/api/v1/disponibilidades')
      .send({ profissionalId, clinicaId: CLINICA_ID, servicoId: SERVICO_ID, data, inicio, fim, modalidade, duracaoSlotMin: 30 })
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

  describe('Cenário: agendamento remoto em disponibilidade remota', () => {
    // "Dra. Ana Lima" tem disponibilidade Remoto em 07/10 às 14:00 (data no futuro para não colidir com o seed).
    const DATA = '2034-10-07';
    let ana: Awaited<ReturnType<typeof criarAgenda>>;
    let agendamentoId: string;
    let link: string;

    beforeAll(async () => {
      ana = await criarAgenda(DATA, '14:00', '16:00', Modalidade.REMOTO);
    });

    it('cria o agendamento com modalidade REMOTO e a sala virtual do Telessaúde', async () => {
      const resposta = await agendar({
        slotId: ana.slots['14:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.REMOTO,
      }).expect(201);

      agendamentoId = resposta.body.id;
      link = resposta.body.salaVirtual?.link;
      expect(resposta.body).toMatchObject({
        status: StatusAgendamento.AGENDADO,
        modalidade: Modalidade.REMOTO,
        inicio: isoEmRecife(DATA, '14:00'),
        fim: isoEmRecife(DATA, '14:30'),
        paciente: { id: PAC_CARLOS_ID },
        profissional: { id: ana.profissionalId },
        salaVirtual: {
          id: `sala-${agendamentoId}`,
          link: `${BASE_LINK_SALA_MOCK}/sala-${agendamentoId}`,
        },
      });
    });

    it('grava a sala no banco junto com o agendamento', async () => {
      const salvo = await prisma.agendamento.findUniqueOrThrow({ where: { id: agendamentoId } });
      expect(salvo.modalidade).toBe(Modalidade.REMOTO);
      expect(salvo.salaVirtualId).toBe(`sala-${agendamentoId}`);
      expect(salvo.linkSalaVirtual).toBe(link);
    });

    it('fica disponível para o Telessaúde: o GET do agendamento devolve a modalidade e o link', async () => {
      const resposta = await request(app.getHttpServer()).get(`${ROTA}/${agendamentoId}`).expect(200);
      expect(resposta.body).toMatchObject({ modalidade: Modalidade.REMOTO, salaVirtual: { link } });
    });

    it('a agenda do dia mostra o horário remoto ocupado, com o link da sala', async () => {
      const resposta = await request(app.getHttpServer())
        .get('/api/v1/agenda')
        .query({ data: DATA, profissionalId: ana.profissionalId })
        .expect(200);

      const linha = resposta.body.horarios.find(
        (horario: { agendamento: { id: string } | null }) => horario.agendamento?.id === agendamentoId,
      );
      expect(linha).toMatchObject({
        modalidade: Modalidade.REMOTO,
        slotId: ana.slots['14:00'].id,
        agendamento: { status: StatusAgendamento.AGENDADO, linkSalaVirtual: link },
      });
      const livres = resposta.body.horarios.filter((horario: { agendamento: unknown }) => horario.agendamento === null);
      expect(livres.map((horario: { slotId: string }) => horario.slotId)).not.toContain(ana.slots['14:00'].id);
    });

    it('sem modalidade no pedido, a disponibilidade remota também gera agendamento REMOTO com sala', async () => {
      const resposta = await agendar({
        slotId: ana.slots['14:30'].id,
        pacienteId: PAC_LUANA_ID,
        tipoAtendimento: TipoAtendimento.RETORNO,
      }).expect(201);

      expect(resposta.body.modalidade).toBe(Modalidade.REMOTO);
      expect(resposta.body.salaVirtual.link).toBe(`${BASE_LINK_SALA_MOCK}/sala-${resposta.body.id}`);
    });

    it('cada agendamento recebe uma sala diferente', async () => {
      const salas = await prisma.agendamento.findMany({
        where: { profissionalId: ana.profissionalId },
        select: { linkSalaVirtual: true },
      });
      const links = salas.map((sala) => sala.linkSalaVirtual);
      expect(links).toHaveLength(2);
      expect(new Set(links).size).toBe(2);
    });

    it('o slot remoto já ocupado continua bloqueado com HORARIO_INDISPONIVEL, sem criar outra sala', async () => {
      const resposta = await agendar({
        slotId: ana.slots['14:00'].id,
        pacienteId: PAC_LUANA_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.REMOTO,
      }).expect(409);

      expect(resposta.body.code).toBe('HORARIO_INDISPONIVEL');
      expect(await prisma.agendamento.count({ where: { slotId: ana.slots['14:00'].id } })).toBe(1);
    });
  });

  describe('Cenário: falha — disponibilidade apenas presencial', () => {
    const DATA = '2034-10-06';
    let ana: Awaited<ReturnType<typeof criarAgenda>>;

    beforeAll(async () => {
      ana = await criarAgenda(DATA, '09:00', '10:00', Modalidade.PRESENCIAL);
    });

    it('bloqueia o agendamento REMOTO e exibe "Este horário não oferece atendimento remoto"', async () => {
      const resposta = await agendar({
        slotId: ana.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.REMOTO,
      }).expect(400);

      expect(resposta.body.detail).toBe(MENSAGEM_SEM_REMOTO);
      expect(resposta.body.errors).toEqual({ modalidade: [MENSAGEM_SEM_REMOTO] });
    });

    it('não cria agendamento e o 09:00 continua livre na agenda', async () => {
      expect(await prisma.agendamento.count({ where: { slotId: ana.slots['09:00'].id } })).toBe(0);

      const agenda = await request(app.getHttpServer())
        .get('/api/v1/agenda')
        .query({ data: DATA, profissionalId: ana.profissionalId })
        .expect(200);
      const livre = agenda.body.horarios.find((horario: { slotId: string }) => horario.slotId === ana.slots['09:00'].id);
      expect(livre).toMatchObject({ modalidade: Modalidade.PRESENCIAL, agendamento: null });
    });

    it('o mesmo horário aceita o agendamento PRESENCIAL, sem sala virtual', async () => {
      const resposta = await agendar({
        slotId: ana.slots['09:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.PRESENCIAL,
      }).expect(201);

      expect(resposta.body.modalidade).toBe(Modalidade.PRESENCIAL);
      expect(resposta.body.salaVirtual).toBeNull();
    });
  });

  describe('validação do campo modalidade', () => {
    const DATA = '2034-10-08';
    let rui: Awaited<ReturnType<typeof criarAgenda>>;

    beforeAll(async () => {
      rui = await criarAgenda(DATA, '08:00', '09:00', Modalidade.REMOTO);
    });

    it('400 para modalidade fora do enum', async () => {
      const resposta = await agendar({
        slotId: rui.slots['08:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: 'HIBRIDO',
      }).expect(400);

      expect(resposta.body.code).toBe('VALIDATION_ERROR');
      expect(Object.keys(resposta.body.errors)).toContain('modalidade');
      expect(await prisma.agendamento.count({ where: { slotId: rui.slots['08:00'].id } })).toBe(0);
    });

    it('400 para PRESENCIAL em disponibilidade só remota', async () => {
      const resposta = await agendar({
        slotId: rui.slots['08:00'].id,
        pacienteId: PAC_CARLOS_ID,
        tipoAtendimento: TipoAtendimento.CONSULTA,
        modalidade: Modalidade.PRESENCIAL,
      }).expect(400);

      expect(resposta.body.errors).toEqual({ modalidade: ['Este horário não oferece atendimento presencial.'] });
    });
  });

  describe('banco', () => {
    it('recusa sala virtual pela metade (id sem link)', async () => {
      const profissionalId = randomUUID();
      profissionaisCriados.push(profissionalId);
      await expect(
        prisma.agendamento.create({
          data: {
            slotId: null,
            pacienteId: PAC_CARLOS_ID,
            profissionalId,
            servicoId: SERVICO_ID,
            clinicaId: CLINICA_ID,
            inicio: new Date(isoEmRecife('2034-10-09', '10:00')),
            fim: new Date(isoEmRecife('2034-10-09', '10:30')),
            tipoAtendimento: TipoAtendimento.CONSULTA,
            modalidade: Modalidade.REMOTO,
            salaVirtualId: 'sala-incompleta',
          },
        }),
      ).rejects.toThrow(/agendamentos_sala_virtual_completa/);
    });
  });
});

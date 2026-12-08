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
const PAC_LUANA_ID = '00000000-0000-4000-a000-000000000021';
const ROTA = '/api/v1/agendamentos';

/** Dias futuros do Gherkin da US-09 (06/10 e 08/10), num ano que nunca chega durante os testes. */
const DIA_ORIGINAL = '2034-10-06';
const DIA_NOVO = '2034-10-08';

function isoEmRecife(data: string, hora: string): string {
  return new Date(`${data}T${hora}:00.000-03:00`).toISOString();
}

describe('Agendamentos (e2e) — POST /agendamentos/:id/remarcacao (US-09)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionais: string[] = [];

  /** Agenda de um profissional novo no dia, com slots de 30 min; devolve os ids por hora. */
  async function criarAgenda(
    data: string,
    inicio: string,
    fim: string,
    profissionalId = randomUUID(),
    modalidade: Modalidade = Modalidade.PRESENCIAL,
  ) {
    profissionais.push(profissionalId);
    const resposta = await request(app.getHttpServer())
      .post('/api/v1/disponibilidades')
      .send({ profissionalId, clinicaId: CLINICA_ID, servicoId: SERVICO_ID, data, inicio, fim, modalidade, duracaoSlotMin: 30 })
      .expect(201);
    const slots: Record<string, string> = {};
    for (const slot of resposta.body.slots as { id: string; inicio: string }[]) {
      const hora = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Recife' }).format(
        new Date(slot.inicio),
      );
      slots[hora] = slot.id;
    }
    return { profissionalId, slots };
  }

  const agendar = (slotId: string, pacienteId = PAC_CARLOS_ID) =>
    request(app.getHttpServer())
      .post(ROTA)
      .send({ slotId, pacienteId, tipoAtendimento: TipoAtendimento.AVALIACAO, motivo: 'Dor lombar' })
      .expect(201)
      .then((r) => r.body.id as string);

  const remarcar = (id: string, corpo: Record<string, unknown>) =>
    request(app.getHttpServer()).post(`${ROTA}/${id}/remarcacao`).send(corpo);

  const noBanco = (id: string) => prisma.agendamento.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    app = await criarAppE2E();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.agendamento.deleteMany({ where: { profissionalId: { in: profissionais } } });
      await prisma.disponibilidade.deleteMany({ where: { profissionalId: { in: profissionais } } });
    }
    await app?.close();
  });

  it('Cenário: remarcação para horário livre — novo AGENDADO ligado ao original, que fica REMARCADO', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '09:00', '10:00');
    await criarAgenda(DIA_NOVO, '10:00', '11:00', ana.profissionalId);
    const novaAgenda = await request(app.getHttpServer())
      .get('/api/v1/agenda')
      .query({ data: DIA_NOVO, profissionalId: ana.profissionalId });
    const slot1000 = novaAgenda.body.horarios.find((h: { inicio: string }) => h.inicio === isoEmRecife(DIA_NOVO, '10:00')).slotId;
    const originalId = await agendar(ana.slots['09:00']);

    const resposta = await remarcar(originalId, { slotId: slot1000, motivo: '  Solicitação do paciente ' });

    expect(resposta.status).toBe(201);
    expect(resposta.body).toMatchObject({
      status: 'AGENDADO',
      inicio: isoEmRecife(DIA_NOVO, '10:00'),
      paciente: { id: PAC_CARLOS_ID },
      profissional: { id: ana.profissionalId },
      tipoAtendimento: 'AVALIACAO',
      motivo: 'Dor lombar',
      agendamentoOrigemId: originalId,
      remarcadoParaId: null,
    });
    expect(resposta.body.historico).toEqual([
      expect.objectContaining({
        statusAnterior: null,
        statusNovo: 'AGENDADO',
        responsavelId: USUARIO_E2E.id,
        observacao: 'Remarcado de 06/10/2034 às 09:00. Motivo: Solicitação do paciente',
      }),
    ]);

    const original = await request(app.getHttpServer()).get(`${ROTA}/${originalId}`).expect(200);
    expect(original.body).toMatchObject({ status: 'REMARCADO', remarcadoParaId: resposta.body.id });
    expect(original.body.historico.at(-1)).toMatchObject({
      statusAnterior: 'AGENDADO',
      statusNovo: 'REMARCADO',
      observacao: 'Remarcado para 08/10/2034 às 10:00. Motivo: Solicitação do paciente',
    });

    // O 09:00 do dia original volta a ficar livre para outro paciente.
    await agendar(ana.slots['09:00'], PAC_LUANA_ID);
  });

  it('Cenário: falha — novo horário ocupado bloqueia e o original permanece inalterado', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '13:00', '14:00');
    const originalId = await agendar(ana.slots['13:00']);
    await agendar(ana.slots['13:30'], PAC_LUANA_ID);
    const historicoAntes = await prisma.historicoStatus.count({ where: { agendamentoId: originalId } });

    const resposta = await remarcar(originalId, { slotId: ana.slots['13:30'], motivo: 'Solicitação do paciente' });

    expect(resposta.status).toBe(409);
    expect(resposta.body.code).toBe('HORARIO_INDISPONIVEL');
    expect(Array.isArray(resposta.body.proximosHorariosLivres)).toBe(true);
    expect(await noBanco(originalId)).toMatchObject({ status: StatusAgendamento.AGENDADO, slotId: ana.slots['13:00'] });
    expect(await prisma.historicoStatus.count({ where: { agendamentoId: originalId } })).toBe(historicoAntes);
    expect(await prisma.agendamento.count({ where: { agendamentoOrigemId: originalId } })).toBe(0);
  });

  it('o confirmado também pode ser remarcado', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '15:00', '16:00');
    const originalId = await agendar(ana.slots['15:00']);
    await prisma.agendamento.update({ where: { id: originalId }, data: { status: StatusAgendamento.CONFIRMADO } });

    const resposta = await remarcar(originalId, { slotId: ana.slots['15:30'], motivo: 'Profissional indisponível' });

    expect(resposta.status).toBe(201);
    expect((await noBanco(originalId)).status).toBe(StatusAgendamento.REMARCADO);
  });

  it.each([
    [StatusAgendamento.CANCELADO, '10:00', '10:30'],
    [StatusAgendamento.CHEGOU, '11:00', '11:30'],
    [StatusAgendamento.REMARCADO, '12:00', '12:30'],
    [StatusAgendamento.FALTOU, '16:00', '16:30'],
  ])(
    'agendamento %s não pode ser remarcado (REMARCACAO_NAO_PERMITIDA) e nada é criado',
    async (status, hora, outraHora) => {
      const ana = await criarAgenda(DIA_ORIGINAL, hora, `${String(Number(hora.slice(0, 2)) + 1).padStart(2, '0')}:00`);
      const originalId = await agendar(ana.slots[hora]);
      await prisma.agendamento.update({ where: { id: originalId }, data: { status } });

      const resposta = await remarcar(originalId, { slotId: ana.slots[outraHora], motivo: 'x' });

      expect(resposta.status).toBe(409);
      expect(resposta.body.code).toBe('REMARCACAO_NAO_PERMITIDA');
      expect(await prisma.agendamento.count({ where: { agendamentoOrigemId: originalId } })).toBe(0);
    },
  );

  it('motivo é obrigatório', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '17:00', '18:00');
    const originalId = await agendar(ana.slots['17:00']);

    const semMotivo = await remarcar(originalId, { slotId: ana.slots['17:30'] });
    const motivoVazio = await remarcar(originalId, { slotId: ana.slots['17:30'], motivo: '   ' });

    expect(semMotivo.status).toBe(400);
    expect(motivoVazio.status).toBe(400);
    expect(motivoVazio.body.errors).toHaveProperty('motivo');
    expect((await noBanco(originalId)).status).toBe(StatusAgendamento.AGENDADO);
  });

  it('o mesmo horário atual é recusado com 400', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '18:00', '19:00');
    const originalId = await agendar(ana.slots['18:00']);

    const resposta = await remarcar(originalId, { slotId: ana.slots['18:00'], motivo: 'x' });

    expect(resposta.status).toBe(400);
    expect(resposta.body.errors.slotId).toEqual(['Escolha um horário diferente do atual.']);
  });

  it('o paciente não pode ir para um horário em que já tem outro agendamento (CONFLITO_PACIENTE)', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '07:00', '08:00');
    const rui = await criarAgenda(DIA_ORIGINAL, '07:00', '08:00');
    const originalId = await agendar(ana.slots['07:00']);
    await agendar(rui.slots['07:30']);

    const resposta = await remarcar(originalId, { slotId: ana.slots['07:30'], motivo: 'x' });

    expect(resposta.status).toBe(409);
    expect(resposta.body.code).toBe('CONFLITO_PACIENTE');
    expect((await noBanco(originalId)).status).toBe(StatusAgendamento.AGENDADO);
  });

  it('pode remarcar para outro profissional e para o horário vizinho que se sobrepõe ao próprio original', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '19:00', '20:00');
    const originalId = await agendar(ana.slots['19:00']);

    const resposta = await remarcar(originalId, { slotId: ana.slots['19:30'], motivo: 'Atraso do paciente' });

    expect(resposta.status).toBe(201);
  });

  it('remoto: o novo agendamento ganha sala virtual; modalidade errada dá 400', async () => {
    const ana = await criarAgenda(DIA_ORIGINAL, '20:00', '20:30');
    const remoto = await criarAgenda(DIA_NOVO, '20:00', '21:00', undefined, Modalidade.REMOTO);
    const originalId = await agendar(ana.slots['20:00']);

    const errado = await remarcar(originalId, { slotId: remoto.slots['20:00'], motivo: 'x', modalidade: 'PRESENCIAL' });
    expect(errado.status).toBe(400);
    expect(errado.body.errors.modalidade).toEqual(['Este horário não oferece atendimento presencial.']);

    const certo = await remarcar(originalId, { slotId: remoto.slots['20:30'], motivo: 'Paciente viajando' });
    expect(certo.status).toBe(201);
    expect(certo.body.modalidade).toBe('REMOTO');
    expect(certo.body.salaVirtual?.link).toMatch(/^https:\/\//);
  });

  it('agendamento inexistente dá 404', async () => {
    await remarcar(randomUUID(), { slotId: randomUUID(), motivo: 'x' }).expect(404);
  });
});

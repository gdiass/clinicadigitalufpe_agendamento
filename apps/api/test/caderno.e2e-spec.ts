import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { diaEmRecife, horaEmRecife, paraMinutos } from '../src/disponibilidades/horario';
import { PrismaService } from '../src/prisma/prisma.service';
import { criarAppE2E, USUARIO_E2E } from './app-e2e';

/**
 * DS-71 — Cenários do caderno ponta a ponta, pela API, na ordem em que a clínica usaria:
 * disponibilidade → agenda → agendamento → ações → agenda de novo. Cobre os obrigatórios
 * do caderno: conflito de agenda, no-show, cancelamento e remoto, além da jornada completa
 * do atendimento presencial. Roda no job validate-and-test do GitLab (pnpm test:e2e).
 */

const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';
const PAC_CARLOS = '00000000-0000-4000-a000-000000000020';
const PAC_LUANA = '00000000-0000-4000-a000-000000000021';
const PAC_MARIA = '00000000-0000-4000-a000-000000000022';
/** Dia do caderno (06/10) num ano que não chega durante os testes. */
const DIA_FUTURO = '2036-10-06';

interface Slot {
  id: string;
  inicio: string;
}

interface Linha {
  inicio: string;
  slotId: string | null;
  agendamento: { id: string; status: string; linkSalaVirtual: string | null } | null;
}

function hora(iso: string): string {
  return horaEmRecife(new Date(iso));
}

/** "HH:mm" de `minutos` do dia. */
function hhmm(minutos: number): string {
  return `${String(Math.floor(minutos / 60)).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
}

/**
 * Janela de hoje que começa daqui a 10–15 minutos (em Recife), para a chegada (só no dia) e o
 * agendamento (só no futuro) valerem juntos. null perto da meia-noite, quando não cabe no dia.
 */
function janelaDeHoje(duracaoMin: number): { data: string; inicio: string; fim: string } | null {
  const agora = new Date();
  const minutoAgora = paraMinutos(horaEmRecife(agora));
  const inicio = Math.ceil((minutoAgora + 10) / 5) * 5;
  const fim = inicio + duracaoMin;
  if (fim >= 24 * 60) return null;
  return { data: diaEmRecife(agora), inicio: hhmm(inicio), fim: hhmm(fim) };
}

describe('Caderno de cenários (e2e ponta a ponta) — DS-71', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionais: string[] = [];
  const api = () => request(app.getHttpServer());

  async function novaDisponibilidade(
    janela: { data: string; inicio: string; fim: string },
    modalidade: Modalidade = Modalidade.PRESENCIAL,
    profissionalId = randomUUID(),
  ): Promise<{ profissionalId: string; slots: Slot[] }> {
    profissionais.push(profissionalId);
    const resposta = await api()
      .post('/api/v1/disponibilidades')
      .send({ profissionalId, clinicaId: CLINICA_ID, servicoId: SERVICO_ID, ...janela, modalidade, duracaoSlotMin: 30 })
      .expect(201);
    return { profissionalId, slots: resposta.body.slots as Slot[] };
  }

  async function agenda(data: string, profissionalId: string): Promise<Linha[]> {
    const resposta = await api().get('/api/v1/agenda').query({ data, profissionalId }).expect(200);
    return resposta.body.horarios as Linha[];
  }

  const agendar = (slotId: string, pacienteId: string, extra: Record<string, unknown> = {}) =>
    api().post('/api/v1/agendamentos').send({ slotId, pacienteId, tipoAtendimento: TipoAtendimento.CONSULTA, ...extra });

  const detalhe = (id: string) => api().get(`/api/v1/agendamentos/${id}`).expect(200);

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

  const janela = janelaDeHoje(60);

  it.skipIf(janela === null)(
    'Jornada presencial: disponibilidade → agendar → chegada → iniciar → encerrar (REALIZADO, histórico completo)',
    async () => {
      const ana = await novaDisponibilidade(janela!);
      const [primeiro] = ana.slots;

      // A agenda mostra o horário livre antes do agendamento.
      expect((await agenda(janela!.data, ana.profissionalId)).find((l) => l.slotId === primeiro.id)?.agendamento).toBeNull();

      const criado = await agendar(primeiro.id, PAC_CARLOS, { motivo: 'Dor lombar' }).expect(201);
      const id = criado.body.id as string;
      expect(criado.body.status).toBe('AGENDADO');

      await api().post(`/api/v1/agendamentos/${id}/chegada`).send({}).expect(200);
      await api().post(`/api/v1/agendamentos/${id}/atendimento/inicio`).send({}).expect(200);
      const encerrado = await api().post(`/api/v1/agendamentos/${id}/atendimento/fim`).send({}).expect(200);

      expect(encerrado.body).toMatchObject({ status: 'REALIZADO', motivo: 'Dor lombar' });
      expect(encerrado.body.chegadaEm).not.toBeNull();
      expect(encerrado.body.inicioAtendimentoEm).not.toBeNull();
      expect(encerrado.body.fimAtendimentoEm).not.toBeNull();
      expect(encerrado.body.historico.map((h: { statusNovo: string }) => h.statusNovo)).toEqual([
        'AGENDADO',
        'CHEGOU',
        'EM_ATENDIMENTO',
        'REALIZADO',
      ]);
      expect(encerrado.body.historico.every((h: { responsavelId: string }) => h.responsavelId === USUARIO_E2E.id)).toBe(true);

      // A agenda do dia reflete o estado final e o horário continua ocupado.
      const linha = (await agenda(janela!.data, ana.profissionalId)).find((l) => l.agendamento?.id === id);
      expect(linha?.agendamento?.status).toBe('REALIZADO');
      await agendar(primeiro.id, PAC_LUANA).expect(409);
    },
  );

  describe('Cenário obrigatório: conflito de agenda', () => {
    it('o mesmo horário do profissional não aceita segundo paciente, e a API sugere os próximos livres', async () => {
      const ana = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '08:00', fim: '10:00' });
      const [s0800, s0830] = ana.slots;
      await agendar(s0800.id, PAC_CARLOS).expect(201);

      const conflito = await agendar(s0800.id, PAC_LUANA);

      expect(conflito.status).toBe(409);
      expect(conflito.body.code).toBe('HORARIO_INDISPONIVEL');
      expect(conflito.body.proximosHorariosLivres[0]).toMatchObject({ slotId: s0830.id });
      // A sugestão funciona: Luana fica com o 08:30.
      await agendar(s0830.id, PAC_LUANA).expect(201);
      const ocupados = (await agenda(DIA_FUTURO, ana.profissionalId)).filter((l) => l.agendamento);
      expect(ocupados.map((l) => hora(l.inicio))).toEqual(['08:00', '08:30']);
    });

    it('o mesmo paciente não fica em dois profissionais no mesmo horário', async () => {
      const ana = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '13:00', fim: '14:00' });
      const rui = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '13:00', fim: '14:00' });
      await agendar(ana.slots[0].id, PAC_MARIA).expect(201);

      const conflito = await agendar(rui.slots[0].id, PAC_MARIA);

      expect(conflito.status).toBe(409);
      expect(conflito.body.code).toBe('CONFLITO_PACIENTE');
      expect(conflito.body.agendamentoConflitante.profissional.id).toBe(ana.profissionalId);
    });

    it('duas disponibilidades sobrepostas do mesmo profissional são recusadas', async () => {
      const ana = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '15:00', fim: '16:00' });
      const sobreposta = await api()
        .post('/api/v1/disponibilidades')
        .send({
          profissionalId: ana.profissionalId,
          clinicaId: CLINICA_ID,
          servicoId: SERVICO_ID,
          data: DIA_FUTURO,
          inicio: '15:30',
          fim: '17:00',
          modalidade: 'PRESENCIAL',
          duracaoSlotMin: 30,
        });
      expect(sobreposta.status).toBe(409);
      expect(JSON.stringify(sobreposta.body)).toContain('Já existe disponibilidade neste período (15:00–16:00)');
    });
  });

  describe('Cenário obrigatório: no-show', () => {
    it('paciente que não veio fica FALTOU, a falta aparece na agenda e o horário não volta a ficar livre', async () => {
      const profissionalId = randomUUID();
      profissionais.push(profissionalId);
      // O horário já passou: a API não marca no passado, então o agendamento entra direto no banco.
      const inicio = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const { id } = await prisma.agendamento.create({
        data: {
          pacienteId: PAC_CARLOS,
          profissionalId,
          servicoId: SERVICO_ID,
          clinicaId: CLINICA_ID,
          inicio,
          fim: new Date(inicio.getTime() + 30 * 60 * 1000),
          tipoAtendimento: TipoAtendimento.CONSULTA,
          modalidade: Modalidade.PRESENCIAL,
          status: StatusAgendamento.CONFIRMADO,
          historicoStatus: {
            create: { statusAnterior: null, statusNovo: StatusAgendamento.CONFIRMADO, em: inicio, responsavelId: USUARIO_E2E.id },
          },
        },
      });

      const falta = await api().post(`/api/v1/agendamentos/${id}/falta`).send({ motivo: 'Não informado' }).expect(200);

      expect(falta.body).toMatchObject({ status: 'FALTOU', chegadaEm: null });
      // Depois da falta não há chegada nem atendimento.
      const chegada = await api().post(`/api/v1/agendamentos/${id}/chegada`).send({});
      expect(chegada.status).toBe(409);
      const linha = (await agenda(diaEmRecife(inicio), profissionalId)).find((l) => l.agendamento?.id === id);
      expect(linha?.agendamento?.status).toBe('FALTOU');
    });

    it('a falta não pode ser registrada antes do horário marcado', async () => {
      const ana = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '17:00', fim: '17:30' });
      const { body } = await agendar(ana.slots[0].id, PAC_CARLOS).expect(201);

      const falta = await api().post(`/api/v1/agendamentos/${body.id}/falta`).send({});

      expect(falta.status).toBe(409);
      expect(falta.body.code).toBe('ANTES_DO_HORARIO');
      expect((await detalhe(body.id)).body.status).toBe('AGENDADO');
    });
  });

  describe('Cenário obrigatório: cancelamento', () => {
    it('cancelar libera o horário na hora, e outro paciente pode ser marcado no mesmo slot', async () => {
      const ana = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '18:00', fim: '18:30' });
      const [slot] = ana.slots;
      const { body } = await agendar(slot.id, PAC_CARLOS).expect(201);

      const cancelado = await api()
        .post(`/api/v1/agendamentos/${body.id}/cancelamento`)
        .send({ motivo: 'Paciente viajou', solicitante: 'PACIENTE' })
        .expect(200);

      expect(cancelado.body).toMatchObject({ status: 'CANCELADO', motivoCancelamento: 'Paciente viajou' });
      expect(cancelado.body.canceladoEm).not.toBeNull();
      const linhas = await agenda(DIA_FUTURO, ana.profissionalId);
      expect(linhas.find((l) => l.slotId === slot.id && l.agendamento === null)).toBeDefined();
      expect(linhas.find((l) => l.agendamento?.id === body.id)?.agendamento?.status).toBe('CANCELADO');

      await agendar(slot.id, PAC_LUANA).expect(201);
    });

    it('cancelado não volta: não recebe chegada nem segundo cancelamento', async () => {
      const ana = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '19:00', fim: '19:30' });
      const { body } = await agendar(ana.slots[0].id, PAC_MARIA).expect(201);
      await api()
        .post(`/api/v1/agendamentos/${body.id}/cancelamento`)
        .send({ motivo: 'Outro', solicitante: 'RECEPCAO' })
        .expect(200);

      expect((await api().post(`/api/v1/agendamentos/${body.id}/cancelamento`).send({ motivo: 'x', solicitante: 'PACIENTE' })).status).toBe(409);
      expect((await api().post(`/api/v1/agendamentos/${body.id}/chegada`).send({})).status).toBe(409);
    });
  });

  describe('Cenário obrigatório: atendimento remoto', () => {
    it('horário remoto gera a sala virtual, que aparece no detalhe e na agenda', async () => {
      const remoto = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '20:00', fim: '21:00' }, Modalidade.REMOTO);
      const [slot] = remoto.slots;

      const criado = await agendar(slot.id, PAC_CARLOS, { modalidade: 'REMOTO' }).expect(201);

      expect(criado.body.modalidade).toBe('REMOTO');
      const link = criado.body.salaVirtual?.link as string;
      expect(link).toMatch(/^https:\/\/.+\/sala\//);
      expect((await detalhe(criado.body.id)).body.salaVirtual.link).toBe(link);
      const linha = (await agenda(DIA_FUTURO, remoto.profissionalId)).find((l) => l.agendamento?.id === criado.body.id);
      expect(linha?.agendamento?.linkSalaVirtual).toBe(link);
    });

    it('presencial pedido num horário só remoto é recusado sem criar nada', async () => {
      const remoto = await novaDisponibilidade({ data: DIA_FUTURO, inicio: '21:00', fim: '21:30' }, Modalidade.REMOTO);

      const resposta = await agendar(remoto.slots[0].id, PAC_LUANA, { modalidade: 'PRESENCIAL' });

      expect(resposta.status).toBe(400);
      expect(resposta.body.errors.modalidade).toEqual(['Este horário não oferece atendimento presencial.']);
      expect(await prisma.agendamento.count({ where: { profissionalId: remoto.profissionalId } })).toBe(0);
    });

    it.skipIf(janela === null)('remoto de hoje: entrada na sala (chegada) e atendimento até REALIZADO', async () => {
      const remoto = await novaDisponibilidade(janela!, Modalidade.REMOTO);
      const { body } = await agendar(remoto.slots[1].id, PAC_MARIA, { modalidade: 'REMOTO' }).expect(201);

      await api().post(`/api/v1/agendamentos/${body.id}/chegada`).send({}).expect(200);
      await api().post(`/api/v1/agendamentos/${body.id}/atendimento/inicio`).send({}).expect(200);
      const fim = await api().post(`/api/v1/agendamentos/${body.id}/atendimento/fim`).send({}).expect(200);

      expect(fim.body).toMatchObject({ status: 'REALIZADO', modalidade: 'REMOTO' });
      expect(fim.body.salaVirtual).not.toBeNull();
    });
  });
});

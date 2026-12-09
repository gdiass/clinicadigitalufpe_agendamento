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
/** "Dra. Ana Lima" no Cadastro (mock). */
const DRA_ANA = '00000000-0000-4000-a000-000000000010';

describe('Agendamentos (e2e) — PUT /agendamentos/:id/vinculo (US-11)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionalId = randomUUID();

  async function criarAgendamento(status: StatusAgendamento = StatusAgendamento.AGENDADO): Promise<string> {
    const inicio = new Date(Date.now() + 24 * 60 * 60 * 1000);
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

  const vincular = (id: string, corpo: object) => request(app.getHttpServer()).put(`/api/v1/agendamentos/${id}/vinculo`).send(corpo);

  beforeAll(async () => {
    app = await criarAppE2E();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) await prisma.agendamento.deleteMany({ where: { profissionalId } });
    await app?.close();
  });

  it('Cenário: estudante vinculado com preceptor — o atendimento registra os dois, sem trocar o estado', async () => {
    const id = await criarAgendamento();

    const resposta = await vincular(id, { estudante: '  João Aluno Teste ', preceptorId: DRA_ANA });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ status: 'AGENDADO', estudante: 'João Aluno Teste', preceptor: { id: DRA_ANA } });
    expect(resposta.body.historico).toHaveLength(1);

    const inicio = (await prisma.agendamento.findUniqueOrThrow({ where: { id } })).inicio;
    const agenda = await request(app.getHttpServer())
      .get('/api/v1/agenda')
      .query({ data: diaEmRecife(inicio), profissionalId });
    const linha = agenda.body.horarios.find((h: { agendamento: { id: string } | null }) => h.agendamento?.id === id);
    expect(linha.agendamento.estudante).toBe('João Aluno Teste');
  });

  it('Cenário: falha — estudante sem preceptor é bloqueado com "É necessário um preceptor responsável"', async () => {
    const id = await criarAgendamento();

    const resposta = await vincular(id, { estudante: 'João Aluno Teste' });

    expect(resposta.status).toBe(400);
    expect(resposta.body.errors.preceptorId).toEqual(['É necessário um preceptor responsável']);
    expect(await prisma.agendamento.findUniqueOrThrow({ where: { id } })).toMatchObject({ estudante: null, preceptorId: null });
  });

  it('o banco também não aceita estudante sem preceptor', async () => {
    const id = await criarAgendamento();
    await expect(prisma.agendamento.update({ where: { id }, data: { estudante: 'João' } })).rejects.toThrow(
      /agendamentos_estudante_com_preceptor/,
    );
  });

  it('vale no início do atendimento (EM_ATENDIMENTO) e não depois (REALIZADO)', async () => {
    const emAtendimento = await criarAgendamento(StatusAgendamento.EM_ATENDIMENTO);
    const realizado = await criarAgendamento(StatusAgendamento.REALIZADO);

    await vincular(emAtendimento, { estudante: 'João Aluno Teste', preceptorId: DRA_ANA }).expect(200);
    const depois = await vincular(realizado, { estudante: 'João Aluno Teste', preceptorId: DRA_ANA });

    expect(depois.status).toBe(409);
    expect(depois.body.code).toBe('VINCULO_NAO_PERMITIDO');
  });

  it('sem estudante, remove o vínculo', async () => {
    const id = await criarAgendamento();
    await vincular(id, { estudante: 'João Aluno Teste', preceptorId: DRA_ANA }).expect(200);

    const resposta = await vincular(id, { estudante: null });

    expect(resposta.status).toBe(200);
    expect(resposta.body).toMatchObject({ estudante: null, preceptor: null });
  });

  it('preceptor que não está no Cadastro dá 400', async () => {
    const id = await criarAgendamento();
    const resposta = await vincular(id, { estudante: 'João', preceptorId: randomUUID() });
    expect(resposta.status).toBe(400);
    expect(resposta.body.errors.preceptorId).toEqual(['Preceptor não encontrado no Cadastro.']);
  });
});

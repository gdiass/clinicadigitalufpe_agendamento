import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Modalidade } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { criarAppE2E } from './app-e2e';

const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';
const ROTA = '/api/v1/cadastro/pacientes';

describe('Cadastro (e2e) — pacientes cadastrados pela recepção chegam ao Novo agendamento', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const profissionaisCriados: string[] = [];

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

  it('GET lista os pacientes do Cadastro e filtra com ?busca=', async () => {
    const todos = await request(app.getHttpServer()).get(ROTA).expect(200);
    expect(todos.body.map((p: { nome: string }) => p.nome)).toEqual(
      expect.arrayContaining(['Carlos Souza Teste', 'Luana Teste Silva', 'Maria Teste Oliveira']),
    );

    const busca = await request(app.getHttpServer()).get(ROTA).query({ busca: 'luana' }).expect(200);
    expect(busca.body).toEqual([expect.objectContaining({ id: '00000000-0000-4000-a000-000000000021', nome: 'Luana Teste Silva' })]);
  });

  it('POST cadastra o paciente (201) e ele passa a aparecer na lista', async () => {
    const criado = await request(app.getHttpServer())
      .post(ROTA)
      .send({ nomeCivil: 'Marina de Souza Oliveira', nomeSocial: 'Maya E2E', dataNascimento: '1990-05-12', telefone: '(81) 99999-0000' })
      .expect(201);

    expect(criado.body).toMatchObject({
      id: expect.any(String),
      nome: 'Maya E2E',
      nomeCivil: 'Marina de Souza Oliveira',
      dataNascimento: '1990-05-12',
      telefone: '(81) 99999-0000',
    });
    const lista = await request(app.getHttpServer()).get(ROTA).expect(200);
    expect(lista.body.map((p: { id: string }) => p.id)).toContain(criado.body.id);
  });

  it('POST recusa com 400 quando faltam nome civil, data de nascimento ou telefone', async () => {
    const resposta = await request(app.getHttpServer())
      .post(ROTA)
      .send({ nomeCivil: '   ', dataNascimento: '12/05/1990' })
      .expect(400);

    expect(resposta.body.errors.nomeCivil).toContain('é obrigatório.');
    expect(resposta.body.errors.dataNascimento).toContain('deve estar no formato AAAA-MM-DD.');
    expect(resposta.body.errors.telefone).toContain('é obrigatório.');
  });

  it.each([
    ['dia que não existe', '2023-02-30'],
    ['mês que não existe', '2023-13-01'],
    ['data no futuro', '2999-01-01'],
  ])('POST recusa com 400 dataNascimento inválida (%s)', async (_caso, dataNascimento) => {
    const resposta = await request(app.getHttpServer())
      .post(ROTA)
      .send({ nomeCivil: 'Paciente Data E2E', dataNascimento, telefone: '81900000000' })
      .expect(400);

    expect(resposta.body.errors.dataNascimento).toContain('deve ser uma data válida e não pode estar no futuro.');
  });

  it('o paciente recém-cadastrado pode ser agendado (POST /agendamentos aceita o id novo)', async () => {
    const paciente = await request(app.getHttpServer())
      .post(ROTA)
      .send({ nomeCivil: 'Paciente Novo E2E', dataNascimento: '2000-01-01', telefone: '81900000000' })
      .expect(201);

    const profissionalId = randomUUID();
    profissionaisCriados.push(profissionalId);
    const agenda = await request(app.getHttpServer())
      .post('/api/v1/disponibilidades')
      .send({
        profissionalId,
        clinicaId: CLINICA_ID,
        servicoId: SERVICO_ID,
        data: '2035-03-05',
        inicio: '08:00',
        fim: '08:30',
        modalidade: Modalidade.PRESENCIAL,
        duracaoSlotMin: 30,
      })
      .expect(201);

    const agendamento = await request(app.getHttpServer())
      .post('/api/v1/agendamentos')
      .send({ slotId: agenda.body.slots[0].id, pacienteId: paciente.body.id, tipoAtendimento: 'CONSULTA' })
      .expect(201);

    expect(agendamento.body.paciente).toEqual({ id: paciente.body.id });
  });
});

describe('Pacientes (e2e) — US-02 pesquisar paciente', () => {
  let app: INestApplication;

  function pesquisar(termo: string) {
    return request(app.getHttpServer()).get(ROTA).query({ termo });
  }

  beforeAll(async () => {
    app = await criarAppE2E();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('Cenário: paciente encontrado — devolve nome, data de nascimento e CNS', async () => {
    const resposta = await pesquisar('Carlos Sou');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual([
      {
        id: '00000000-0000-4000-a000-000000000020',
        nome: 'Carlos Souza Teste',
        dataNascimento: '1985-03-12',
        cns: '700000000000001',
      },
    ]);
  });

  it('encontra pelo CNS completo', async () => {
    const resposta = await pesquisar('700000000000001');

    expect(resposta.status).toBe(200);
    expect(resposta.body.map((p: { id: string }) => p.id)).toEqual(['00000000-0000-4000-a000-000000000020']);
  });

  it('um pedaço do CNS não devolve ninguém', async () => {
    const resposta = await pesquisar('70000000000');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual([]);
  });

  it('ignora acento e maiúsculas', async () => {
    const resposta = await pesquisar('LUÃNA');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toHaveLength(1);
  });

  it('Cenário: homônimos — devolve as duas pessoas, com datas de nascimento diferentes', async () => {
    const resposta = await pesquisar('Maria Teste');

    expect(resposta.status).toBe(200);
    expect(resposta.body.map((p: { id: string }) => p.id)).toEqual([
      '00000000-0000-4000-a000-000000000022',
      '00000000-0000-4000-a000-000000000023',
    ]);
    expect(resposta.body.map((p: { dataNascimento: string }) => p.dataNascimento)).toEqual(['1978-11-03', '2001-02-18']);
  });

  it('Cenário: falha — paciente não encontrado devolve 200 com lista vazia', async () => {
    const resposta = await pesquisar('Maria Inexistente');

    expect(resposta.status).toBe(200);
    expect(resposta.body).toEqual([]);
  });

  it('recusa termo com 1 caractere (400)', async () => {
    const resposta = await pesquisar('C');

    expect(resposta.status).toBe(400);
    expect(resposta.headers['content-type']).toContain('application/problem+json');
    expect(resposta.body.code).toBe('VALIDATION_ERROR');
    expect(resposta.body.errors).toHaveProperty('termo');
  });
});

describe('Pacientes (e2e) — acesso sem login', () => {
  let appSemLogin: INestApplication;

  beforeAll(async () => {
    appSemLogin = await criarAppE2E({ autenticado: false });
  });

  afterAll(async () => {
    await appSemLogin?.close();
  });

  it('recusa com 401 quem chega sem login e não devolve nenhum paciente', async () => {
    const resposta = await request(appSemLogin.getHttpServer()).get(ROTA).query({ termo: 'Carlos' });

    expect(resposta.status).toBe(401);
    expect(resposta.body).not.toBeInstanceOf(Array);
  });
});

import { ConflictException, NotFoundException } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { AgendamentoDetalhado } from '../../agendamento-detalhe';
import { type AgendamentoEstadoService, TRANSICOES_PERMITIDAS } from '../../agendamento-estado.service';
import {
  AtendimentoService,
  bloqueioParaEncerrar,
  bloqueioParaIniciar,
  CODIGO_ATENDIMENTO_NAO_INICIADO,
  CODIGO_ATENDIMENTO_NAO_PERMITIDO,
  CODIGO_CHEGADA_NAO_REGISTRADA,
  MENSAGEM_SEM_CHEGADA,
  MENSAGEM_SEM_INICIO,
} from './atendimento.service';

const ID = '00000000-0000-4000-a000-000000000201';
const RESPONSAVEL = '00000000-0000-4000-a000-000000000010';
const TODOS = Object.values(StatusAgendamento);

function detalhado(extra: Partial<AgendamentoDetalhado> = {}): AgendamentoDetalhado {
  return {
    id: ID,
    slotId: null,
    pacienteId: '00000000-0000-4000-a000-000000000020',
    profissionalId: '00000000-0000-4000-a000-000000000010',
    servicoId: '00000000-0000-4000-a000-000000000002',
    clinicaId: '00000000-0000-4000-a000-000000000001',
    inicio: new Date('2026-10-06T09:00:00.000-03:00'),
    fim: new Date('2026-10-06T09:30:00.000-03:00'),
    tipoAtendimento: TipoAtendimento.CONSULTA,
    modalidade: Modalidade.PRESENCIAL,
    status: StatusAgendamento.CHEGOU,
    motivo: null,
    origemDemanda: null,
    confirmadoEm: null,
    canalConfirmacao: null,
    chegadaEm: new Date('2026-10-06T08:50:00.000-03:00'),
    inicioAtendimentoEm: null,
    fimAtendimentoEm: null,
    canceladoEm: null,
    motivoCancelamento: null,
    canceladoPorId: null,
    agendamentoOrigemId: null,
    estudante: null,
    preceptorId: null,
    encaixe: false,
    encaixeAutorizadoPor: null,
    salaVirtualId: null,
    linkSalaVirtual: null,
    createdAt: new Date('2026-10-01T12:00:00.000Z'),
    updatedAt: new Date('2026-10-01T12:00:00.000Z'),
    slot: null,
    historicoStatus: [],
    remarcacoes: [],
    ...extra,
  };
}

describe('regras de iniciar e encerrar (RN06, RN08)', () => {
  it('só CHEGOU pode iniciar', () => {
    expect(TODOS.filter((s) => bloqueioParaIniciar(s) === null)).toEqual([StatusAgendamento.CHEGOU]);
  });

  it('só EM_ATENDIMENTO pode encerrar', () => {
    expect(TODOS.filter((s) => bloqueioParaEncerrar(s) === null)).toEqual([StatusAgendamento.EM_ATENDIMENTO]);
  });

  it('o que as regras liberam a máquina de estados também libera (não vira 409 genérico)', () => {
    for (const status of TODOS) {
      if (bloqueioParaIniciar(status) === null) {
        expect(TRANSICOES_PERMITIDAS[status]).toContain(StatusAgendamento.EM_ATENDIMENTO);
      }
      if (bloqueioParaEncerrar(status) === null) {
        expect(TRANSICOES_PERMITIDAS[status]).toContain(StatusAgendamento.REALIZADO);
      }
    }
  });

  it.each([StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO])(
    'iniciar a partir de %s pede para registrar a chegada',
    (status) => {
      expect(bloqueioParaIniciar(status)?.getResponse()).toMatchObject({
        message: MENSAGEM_SEM_CHEGADA,
        code: CODIGO_CHEGADA_NAO_REGISTRADA,
      });
    },
  );

  it.each([StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO, StatusAgendamento.CHEGOU])(
    'encerrar a partir de %s pede para iniciar antes',
    (status) => {
      expect(bloqueioParaEncerrar(status)?.getResponse()).toMatchObject({
        message: MENSAGEM_SEM_INICIO,
        code: CODIGO_ATENDIMENTO_NAO_INICIADO,
      });
    },
  );

  it.each([
    [StatusAgendamento.EM_ATENDIMENTO, 'O atendimento já foi iniciado.'],
    [StatusAgendamento.REALIZADO, 'O atendimento já foi encerrado.'],
    [StatusAgendamento.CANCELADO, 'Agendamento cancelado não pode ser atendido.'],
    [StatusAgendamento.FALTOU, 'Agendamento com falta registrada não pode ser atendido.'],
    [StatusAgendamento.REMARCADO, 'Agendamento remarcado não pode ser atendido. Use o novo agendamento.'],
  ])('iniciar a partir de %s é bloqueado com "%s"', (status, mensagem) => {
    expect(bloqueioParaIniciar(status)?.getResponse()).toMatchObject({
      message: mensagem,
      code: CODIGO_ATENDIMENTO_NAO_PERMITIDO,
    });
  });

  it.each([
    [StatusAgendamento.REALIZADO, 'O atendimento já foi encerrado.'],
    [StatusAgendamento.CANCELADO, 'Agendamento cancelado não pode ser atendido.'],
    [StatusAgendamento.FALTOU, 'Agendamento com falta registrada não pode ser atendido.'],
    [StatusAgendamento.REMARCADO, 'Agendamento remarcado não pode ser atendido. Use o novo agendamento.'],
  ])('encerrar a partir de %s é bloqueado com "%s"', (status, mensagem) => {
    expect(bloqueioParaEncerrar(status)?.getResponse()).toMatchObject({
      message: mensagem,
      code: CODIGO_ATENDIMENTO_NAO_PERMITIDO,
    });
  });
});

describe('AtendimentoService (US-06)', () => {
  let prisma: { agendamento: { findUnique: ReturnType<typeof vi.fn> } };
  let estado: { transicionar: ReturnType<typeof vi.fn> };
  let service: AtendimentoService;

  function noBanco(status: StatusAgendamento) {
    prisma.agendamento.findUnique.mockResolvedValue({ status });
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    prisma = { agendamento: { findUnique: vi.fn() } };
    estado = {
      transicionar: vi.fn(async (_id, novoStatus, _resp, _obs, campos) => detalhado({ status: novoStatus, ...campos })),
    };
    service = new AtendimentoService(prisma as unknown as PrismaService, estado as unknown as AgendamentoEstadoService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Cenário: atendimento realizado — inicia às 09:05 e encerra às 09:40', async () => {
    const inicio = new Date('2026-10-06T09:05:00.000-03:00');
    const fim = new Date('2026-10-06T09:40:00.000-03:00');

    vi.setSystemTime(inicio);
    noBanco(StatusAgendamento.CHEGOU);
    const iniciado = await service.iniciar(ID, RESPONSAVEL);

    expect(estado.transicionar).toHaveBeenLastCalledWith(ID, StatusAgendamento.EM_ATENDIMENTO, RESPONSAVEL, undefined, {
      inicioAtendimentoEm: inicio,
    });
    expect(iniciado).toMatchObject({ status: 'EM_ATENDIMENTO', inicioAtendimentoEm: inicio.toISOString() });

    vi.setSystemTime(fim);
    noBanco(StatusAgendamento.EM_ATENDIMENTO);
    const encerrado = await service.encerrar(ID, RESPONSAVEL, 'Sem intercorrências');

    expect(estado.transicionar).toHaveBeenLastCalledWith(
      ID,
      StatusAgendamento.REALIZADO,
      RESPONSAVEL,
      'Sem intercorrências',
      { fimAtendimentoEm: fim },
    );
    expect(encerrado).toMatchObject({ status: 'REALIZADO', fimAtendimentoEm: fim.toISOString() });
  });

  it('Cenário: falha — iniciar atendimento presencial sem chegada', async () => {
    noBanco(StatusAgendamento.CONFIRMADO);

    const erro = await service.iniciar(ID, RESPONSAVEL).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ConflictException);
    expect((erro as ConflictException).getResponse()).toMatchObject({ message: MENSAGEM_SEM_CHEGADA });
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('Cenário: falha — encerrar sem ter iniciado', async () => {
    noBanco(StatusAgendamento.CHEGOU);

    await expect(service.encerrar(ID, RESPONSAVEL)).rejects.toThrow(MENSAGEM_SEM_INICIO);
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it.each([
    ['iniciar', (s: AtendimentoService) => s.iniciar(ID, RESPONSAVEL)],
    ['encerrar', (s: AtendimentoService) => s.encerrar(ID, RESPONSAVEL)],
  ])('%s responde 404 quando o agendamento não existe', async (_acao, chamar) => {
    prisma.agendamento.findUnique.mockResolvedValue(null);

    await expect(chamar(service)).rejects.toBeInstanceOf(NotFoundException);
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('propaga o conflito da máquina de estados quando outra operação mudou o agendamento no meio', async () => {
    noBanco(StatusAgendamento.CHEGOU);
    estado.transicionar.mockRejectedValue(new ConflictException('O agendamento foi alterado por outra operação.'));

    await expect(service.iniciar(ID, RESPONSAVEL)).rejects.toThrow('O agendamento foi alterado por outra operação.');
  });
});

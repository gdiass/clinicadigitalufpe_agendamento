import { ConflictException, NotFoundException } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { AgendamentoDetalhado } from '../../agendamento-detalhe';
import { type AgendamentoEstadoService, TRANSICOES_PERMITIDAS } from '../../agendamento-estado.service';
import {
  bloqueioPorEstado,
  CODIGO_ANTES_DO_HORARIO,
  CODIGO_CHEGADA_JA_REGISTRADA,
  CODIGO_FALTA_NAO_PERMITIDA,
  liberacaoDaFalta,
  MENSAGEM_PACIENTE_CHEGOU,
  mensagemAntesDoHorario,
  RegistrarFaltaService,
  TOLERANCIA_ATRASO_MIN,
} from './registrar-falta.service';

const ID = '00000000-0000-4000-a000-000000000201';
const RESPONSAVEL = '00000000-0000-4000-a000-000000000040';
/** "Carlos Souza Teste tinha agendamento CONFIRMADO hoje às 09:00" (Gherkin da US-07). */
const INICIO = new Date('2026-10-06T09:00:00.000-03:00');

function detalhado(extra: Partial<AgendamentoDetalhado> = {}): AgendamentoDetalhado {
  return {
    id: ID,
    slotId: null,
    pacienteId: '00000000-0000-4000-a000-000000000020',
    profissionalId: '00000000-0000-4000-a000-000000000010',
    servicoId: '00000000-0000-4000-a000-000000000002',
    clinicaId: '00000000-0000-4000-a000-000000000001',
    inicio: INICIO,
    fim: new Date('2026-10-06T09:30:00.000-03:00'),
    tipoAtendimento: TipoAtendimento.CONSULTA,
    modalidade: Modalidade.PRESENCIAL,
    status: StatusAgendamento.FALTOU,
    motivo: null,
    origemDemanda: null,
    confirmadoEm: null,
    canalConfirmacao: null,
    chegadaEm: null,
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

describe('bloqueioPorEstado (RN05, RN08)', () => {
  const todos = Object.values(StatusAgendamento);

  it('só AGENDADO e CONFIRMADO aceitam falta', () => {
    expect(todos.filter((s) => bloqueioPorEstado(s) === null).sort()).toEqual(
      [StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO].sort(),
    );
  });

  it('o que a regra libera a máquina de estados também libera', () => {
    for (const status of todos.filter((s) => bloqueioPorEstado(s) === null)) {
      expect(TRANSICOES_PERMITIDAS[status]).toContain(StatusAgendamento.FALTOU);
    }
  });

  it.each([StatusAgendamento.CHEGOU, StatusAgendamento.EM_ATENDIMENTO, StatusAgendamento.REALIZADO])(
    'Cenário: falha — paciente %s (com chegada) não pode ser marcado como ausente',
    (status) => {
      expect(bloqueioPorEstado(status)?.getResponse()).toMatchObject({
        message: MENSAGEM_PACIENTE_CHEGOU,
        code: CODIGO_CHEGADA_JA_REGISTRADA,
      });
    },
  );

  it.each([
    [StatusAgendamento.FALTOU, 'A falta deste agendamento já foi registrada.'],
    [StatusAgendamento.CANCELADO, 'Agendamento cancelado não pode receber falta.'],
    [StatusAgendamento.REMARCADO, 'Agendamento remarcado não pode receber falta. Use o novo agendamento.'],
  ])('bloqueia %s com "%s"', (status, mensagem) => {
    expect(bloqueioPorEstado(status)?.getResponse()).toMatchObject({ message: mensagem, code: CODIGO_FALTA_NAO_PERMITIDA });
  });
});

describe('liberacaoDaFalta', () => {
  it('libera no horário marcado mais a tolerância', () => {
    expect(liberacaoDaFalta(INICIO).getTime() - INICIO.getTime()).toBe(TOLERANCIA_ATRASO_MIN * 60 * 1000);
  });

  it('mostra a hora de liberação no fuso de Recife', () => {
    expect(mensagemAntesDoHorario(INICIO)).toBe('A falta só pode ser registrada a partir das 09:00.');
  });
});

describe('RegistrarFaltaService (US-07)', () => {
  let prisma: { agendamento: { findUnique: ReturnType<typeof vi.fn> } };
  let estado: { transicionar: ReturnType<typeof vi.fn> };
  let service: RegistrarFaltaService;

  function noBanco(status: StatusAgendamento, inicio = INICIO) {
    prisma.agendamento.findUnique.mockResolvedValue({ status, inicio });
  }

  function agoraE(instante: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instante));
  }

  beforeEach(() => {
    prisma = { agendamento: { findUnique: vi.fn() } };
    estado = { transicionar: vi.fn(async () => detalhado()) };
    service = new RegistrarFaltaService(prisma as unknown as PrismaService, estado as unknown as AgendamentoEstadoService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Cenário: paciente não compareceu — passa para FALTOU com o motivo no histórico', async () => {
    agoraE('2026-10-06T09:20:00.000-03:00');
    noBanco(StatusAgendamento.CONFIRMADO);

    const resultado = await service.registrar(ID, RESPONSAVEL, 'Não informado');

    expect(estado.transicionar).toHaveBeenCalledWith(ID, StatusAgendamento.FALTOU, RESPONSAVEL, 'Não informado');
    expect(resultado.status).toBe('FALTOU');
  });

  it('o motivo é opcional', async () => {
    agoraE('2026-10-06T09:20:00.000-03:00');
    noBanco(StatusAgendamento.AGENDADO);

    await service.registrar(ID, RESPONSAVEL);

    expect(estado.transicionar).toHaveBeenCalledWith(ID, StatusAgendamento.FALTOU, RESPONSAVEL, undefined);
  });

  it('aceita registrar a falta em outro dia, depois do horário (ex.: ao fim do dia ou no dia seguinte)', async () => {
    agoraE('2026-10-07T08:00:00.000-03:00');
    noBanco(StatusAgendamento.CONFIRMADO);

    await expect(service.registrar(ID, RESPONSAVEL)).resolves.toMatchObject({ status: 'FALTOU' });
  });

  it.each([
    ['um minuto antes', '2026-10-06T08:59:00.000-03:00'],
    ['na véspera', '2026-10-05T10:00:00.000-03:00'],
  ])('bloqueia a falta %s do horário marcado', async (_caso, agora) => {
    agoraE(agora);
    noBanco(StatusAgendamento.CONFIRMADO);

    const erro = await service.registrar(ID, RESPONSAVEL).catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ConflictException);
    expect((erro as ConflictException).getResponse()).toMatchObject({
      code: CODIGO_ANTES_DO_HORARIO,
      message: 'A falta só pode ser registrada a partir das 09:00.',
    });
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('libera exatamente no horário marcado (tolerância 0)', async () => {
    agoraE('2026-10-06T09:00:00.000-03:00');
    noBanco(StatusAgendamento.CONFIRMADO);

    await expect(service.registrar(ID, RESPONSAVEL)).resolves.toBeDefined();
  });

  it('Cenário: falha — marcar ausência de paciente que chegou (o estado vem antes do horário)', async () => {
    agoraE('2026-10-06T08:55:00.000-03:00');
    noBanco(StatusAgendamento.CHEGOU);

    await expect(service.registrar(ID, RESPONSAVEL)).rejects.toThrow(MENSAGEM_PACIENTE_CHEGOU);
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('responde 404 quando o agendamento não existe', async () => {
    prisma.agendamento.findUnique.mockResolvedValue(null);

    await expect(service.registrar(ID, RESPONSAVEL)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('propaga o conflito da máquina de estados quando outra operação mudou o agendamento no meio', async () => {
    agoraE('2026-10-06T09:20:00.000-03:00');
    noBanco(StatusAgendamento.CONFIRMADO);
    estado.transicionar.mockRejectedValue(new ConflictException('O agendamento foi alterado por outra operação.'));

    await expect(service.registrar(ID, RESPONSAVEL)).rejects.toThrow('O agendamento foi alterado por outra operação.');
  });
});

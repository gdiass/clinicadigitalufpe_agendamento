import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { AgendamentoDetalhado } from '../../agendamento-detalhe';
import { type AgendamentoEstadoService, TRANSICOES_PERMITIDAS } from '../../agendamento-estado.service';
import { STATUS_QUE_LIBERAM_SLOT } from '../../ocupacao-slot';
import { SolicitanteCancelamento } from './cancelar.dto';
import {
  bloqueioParaCancelar,
  CancelarAgendamentoService,
  CODIGO_CANCELAMENTO_NAO_PERMITIDO,
  MENSAGEM_SEM_MOTIVO,
  MENSAGEM_SEM_SOLICITANTE,
  observacaoDoCancelamento,
} from './cancelar.service';

const ID = '00000000-0000-4000-a000-000000000201';
const RESPONSAVEL = '00000000-0000-4000-a000-000000000040';

function detalhado(extra: Partial<AgendamentoDetalhado> = {}): AgendamentoDetalhado {
  return {
    id: ID,
    slotId: '00000000-0000-4000-a000-000000000101',
    pacienteId: '00000000-0000-4000-a000-000000000020',
    profissionalId: '00000000-0000-4000-a000-000000000010',
    servicoId: '00000000-0000-4000-a000-000000000002',
    clinicaId: '00000000-0000-4000-a000-000000000001',
    inicio: new Date('2026-10-06T09:00:00.000-03:00'),
    fim: new Date('2026-10-06T09:30:00.000-03:00'),
    tipoAtendimento: TipoAtendimento.CONSULTA,
    modalidade: Modalidade.PRESENCIAL,
    status: StatusAgendamento.CANCELADO,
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

describe('regras de cancelamento (RN03, RN04, RN08)', () => {
  const todos = Object.values(StatusAgendamento);

  it('só AGENDADO e CONFIRMADO podem ser cancelados', () => {
    expect(todos.filter((s) => bloqueioParaCancelar(s) === null).sort()).toEqual(
      [StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO].sort(),
    );
  });

  it('o que a regra libera a máquina de estados também libera', () => {
    for (const status of todos.filter((s) => bloqueioParaCancelar(s) === null)) {
      expect(TRANSICOES_PERMITIDAS[status]).toContain(StatusAgendamento.CANCELADO);
    }
  });

  it('CANCELADO libera o horário na agenda', () => {
    expect(STATUS_QUE_LIBERAM_SLOT).toContain(StatusAgendamento.CANCELADO);
  });

  it.each([
    [StatusAgendamento.REALIZADO, 'Atendimento já realizado não pode ser cancelado.'],
    [StatusAgendamento.EM_ATENDIMENTO, 'Atendimento em andamento não pode ser cancelado.'],
    [StatusAgendamento.CHEGOU, 'Paciente já chegou: o agendamento não pode mais ser cancelado.'],
    [StatusAgendamento.CANCELADO, 'Este agendamento já foi cancelado.'],
    [StatusAgendamento.FALTOU, 'Agendamento com falta registrada não pode ser cancelado.'],
    [StatusAgendamento.REMARCADO, 'Agendamento remarcado não pode ser cancelado. Cancele o novo agendamento.'],
  ])('bloqueia %s com "%s"', (status, mensagem) => {
    expect(bloqueioParaCancelar(status)?.getResponse()).toMatchObject({
      message: mensagem,
      code: CODIGO_CANCELAMENTO_NAO_PERMITIDO,
    });
  });

  it.each([
    [SolicitanteCancelamento.PACIENTE, 'Cancelado a pedido do paciente. Motivo: Paciente com viagem'],
    [
      SolicitanteCancelamento.RECEPCAO,
      'Cancelado pela recepção, que confirmou com o paciente que ele não vai comparecer. Motivo: Paciente com viagem',
    ],
  ])('a observação do histórico traz a origem (%s) e o motivo', (solicitante, texto) => {
    expect(observacaoDoCancelamento(solicitante, 'Paciente com viagem')).toBe(texto);
  });
});

describe('CancelarAgendamentoService (US-08)', () => {
  let prisma: { agendamento: { findUnique: ReturnType<typeof vi.fn> } };
  let estado: { transicionar: ReturnType<typeof vi.fn> };
  let service: CancelarAgendamentoService;

  function noBanco(status: StatusAgendamento) {
    prisma.agendamento.findUnique.mockResolvedValue({ status });
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-05T15:00:00.000-03:00'));
    prisma = { agendamento: { findUnique: vi.fn() } };
    estado = { transicionar: vi.fn(async (_id, _s, _r, _o, campos) => detalhado(campos)) };
    service = new CancelarAgendamentoService(
      prisma as unknown as PrismaService,
      estado as unknown as AgendamentoEstadoService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('Cenário: cancelamento com motivo — grava data, motivo, quem cancelou e o histórico', async () => {
    noBanco(StatusAgendamento.CONFIRMADO);

    const resultado = await service.cancelar(ID, RESPONSAVEL, {
      motivo: '  Paciente com viagem  ',
      solicitante: SolicitanteCancelamento.PACIENTE,
    });

    const agora = new Date('2026-10-05T15:00:00.000-03:00');
    expect(estado.transicionar).toHaveBeenCalledWith(
      ID,
      StatusAgendamento.CANCELADO,
      RESPONSAVEL,
      'Cancelado a pedido do paciente. Motivo: Paciente com viagem',
      { canceladoEm: agora, motivoCancelamento: 'Paciente com viagem', canceladoPorId: RESPONSAVEL },
    );
    expect(resultado).toMatchObject({
      status: 'CANCELADO',
      canceladoEm: agora.toISOString(),
      motivoCancelamento: 'Paciente com viagem',
      canceladoPorId: RESPONSAVEL,
    });
  });

  it.each([undefined, '', '   '])('Cenário: falha — cancelar sem motivo (%j)', async (motivo) => {
    noBanco(StatusAgendamento.CONFIRMADO);

    const erro = await service
      .cancelar(ID, RESPONSAVEL, { motivo, solicitante: SolicitanteCancelamento.PACIENTE })
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(BadRequestException);
    expect((erro as BadRequestException).getResponse()).toMatchObject({
      message: MENSAGEM_SEM_MOTIVO,
      errors: { motivo: [MENSAGEM_SEM_MOTIVO] },
    });
    expect(prisma.agendamento.findUnique).not.toHaveBeenCalled();
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('exige a origem do cancelamento', async () => {
    noBanco(StatusAgendamento.CONFIRMADO);

    await expect(service.cancelar(ID, RESPONSAVEL, { motivo: 'Viagem' })).rejects.toThrow(MENSAGEM_SEM_SOLICITANTE);
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('Cenário: falha — cancelar atendimento já realizado', async () => {
    noBanco(StatusAgendamento.REALIZADO);

    const erro = await service
      .cancelar(ID, RESPONSAVEL, { motivo: 'Viagem', solicitante: SolicitanteCancelamento.RECEPCAO })
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ConflictException);
    expect((erro as ConflictException).getResponse()).toMatchObject({ code: CODIGO_CANCELAMENTO_NAO_PERMITIDO });
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('responde 404 quando o agendamento não existe', async () => {
    prisma.agendamento.findUnique.mockResolvedValue(null);

    await expect(
      service.cancelar(ID, RESPONSAVEL, { motivo: 'Viagem', solicitante: SolicitanteCancelamento.PACIENTE }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('propaga o conflito da máquina de estados quando outra operação mudou o agendamento no meio', async () => {
    noBanco(StatusAgendamento.CONFIRMADO);
    estado.transicionar.mockRejectedValue(new ConflictException('O agendamento foi alterado por outra operação.'));

    await expect(
      service.cancelar(ID, RESPONSAVEL, { motivo: 'Viagem', solicitante: SolicitanteCancelamento.PACIENTE }),
    ).rejects.toThrow('O agendamento foi alterado por outra operação.');
  });
});

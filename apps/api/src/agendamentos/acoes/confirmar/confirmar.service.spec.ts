import { ConflictException, NotFoundException } from '@nestjs/common';
import { CanalConfirmacao, Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { AgendamentoDetalhado } from '../../agendamento-detalhe';
import { type AgendamentoEstadoService, TRANSICOES_PERMITIDAS } from '../../agendamento-estado.service';
import {
  bloqueioDaConfirmacao,
  CODIGO_CONFIRMACAO_NAO_PERMITIDA,
  ConfirmarAgendamentoService,
  observacaoDaConfirmacao,
} from './confirmar.service';

const ID = '00000000-0000-4000-a000-000000000201';
const RESPONSAVEL = '00000000-0000-4000-a000-000000000040';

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
    status: StatusAgendamento.CONFIRMADO,
    motivo: null,
    origemDemanda: null,
    confirmadoEm: new Date('2026-10-05T14:00:00.000-03:00'),
    canalConfirmacao: CanalConfirmacao.TELEFONE,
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
    updatedAt: new Date('2026-10-05T17:00:00.000Z'),
    slot: null,
    historicoStatus: [],
    remarcacoes: [],
    ...extra,
  };
}

describe('bloqueioDaConfirmacao (US-04, RN08)', () => {
  it('só AGENDADO pode ser confirmado', () => {
    const liberados = Object.values(StatusAgendamento).filter((s) => bloqueioDaConfirmacao(s) === null);
    expect(liberados).toEqual([StatusAgendamento.AGENDADO]);
  });

  it('a máquina de estados permite AGENDADO → CONFIRMADO', () => {
    expect(TRANSICOES_PERMITIDAS[StatusAgendamento.AGENDADO]).toContain(StatusAgendamento.CONFIRMADO);
  });

  it('Cenário: falha — cancelado dá a mensagem do Gherkin', () => {
    const erro = bloqueioDaConfirmacao(StatusAgendamento.CANCELADO);
    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro?.getResponse()).toMatchObject({
      message: 'Agendamento cancelado não pode ser confirmado.',
      code: CODIGO_CONFIRMACAO_NAO_PERMITIDA,
    });
  });

  it.each([
    [StatusAgendamento.CONFIRMADO, 'Este agendamento já foi confirmado.'],
    [StatusAgendamento.REMARCADO, 'Agendamento remarcado não pode ser confirmado. Use o novo agendamento.'],
    [StatusAgendamento.FALTOU, 'Agendamento com falta registrada não pode ser confirmado.'],
    [StatusAgendamento.CHEGOU, 'Paciente já chegou: não há mais o que confirmar.'],
    [StatusAgendamento.EM_ATENDIMENTO, 'Paciente já chegou: não há mais o que confirmar.'],
    [StatusAgendamento.REALIZADO, 'Paciente já chegou: não há mais o que confirmar.'],
  ])('%s é bloqueado com "%s"', (status, mensagem) => {
    expect(bloqueioDaConfirmacao(status)?.getResponse()).toMatchObject({ message: mensagem });
  });
});

describe('observacaoDaConfirmacao', () => {
  it('descreve o canal e acrescenta a observação', () => {
    expect(observacaoDaConfirmacao(CanalConfirmacao.TELEFONE)).toBe('Confirmado por telefone');
    expect(observacaoDaConfirmacao(CanalConfirmacao.MENSAGEM, '  falou com a filha ')).toBe(
      'Confirmado por mensagem: falou com a filha',
    );
    expect(observacaoDaConfirmacao(CanalConfirmacao.PRESENCIAL, '   ')).toBe('Confirmado por presencialmente');
  });
});

describe('ConfirmarAgendamentoService', () => {
  const findUnique = vi.fn();
  const transicionar = vi.fn();
  const service = new ConfirmarAgendamentoService(
    { agendamento: { findUnique } } as unknown as PrismaService,
    { transicionar } as unknown as AgendamentoEstadoService,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-05T14:00:00.000-03:00'));
  });

  it('Cenário: confirmação registrada — passa para CONFIRMADO com data, canal e histórico', async () => {
    findUnique.mockResolvedValue({ status: StatusAgendamento.AGENDADO });
    transicionar.mockResolvedValue(detalhado());

    const dto = await service.confirmar(ID, RESPONSAVEL, CanalConfirmacao.TELEFONE);

    expect(transicionar).toHaveBeenCalledWith(
      ID,
      StatusAgendamento.CONFIRMADO,
      RESPONSAVEL,
      'Confirmado por telefone',
      { confirmadoEm: new Date('2026-10-05T14:00:00.000-03:00'), canalConfirmacao: CanalConfirmacao.TELEFONE },
    );
    expect(dto).toMatchObject({
      status: 'CONFIRMADO',
      canalConfirmacao: 'TELEFONE',
      confirmadoEm: '2026-10-05T17:00:00.000Z',
    });
    vi.useRealTimers();
  });

  it('agendamento inexistente vira 404', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.confirmar(ID, RESPONSAVEL, CanalConfirmacao.TELEFONE)).rejects.toThrow(NotFoundException);
    expect(transicionar).not.toHaveBeenCalled();
  });

  it('cancelado não chega à máquina de estados', async () => {
    findUnique.mockResolvedValue({ status: StatusAgendamento.CANCELADO });
    await expect(service.confirmar(ID, RESPONSAVEL, CanalConfirmacao.TELEFONE)).rejects.toThrow(
      'Agendamento cancelado não pode ser confirmado.',
    );
    expect(transicionar).not.toHaveBeenCalled();
  });
});

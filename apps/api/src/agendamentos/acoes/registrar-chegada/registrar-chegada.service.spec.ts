import { ConflictException, NotFoundException } from '@nestjs/common';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diaEmRecife } from '../../../disponibilidades/horario';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { AgendamentoDetalhado } from '../../agendamento-detalhe';
import type { AgendamentoEstadoService } from '../../agendamento-estado.service';
import {
  CODIGO_AGENDAMENTO_NAO_E_HOJE,
  CODIGO_CHEGADA_NAO_PERMITIDA,
  MENSAGEM_NAO_E_HOJE,
  RegistrarChegadaService,
  STATUS_QUE_ACEITAM_CHEGADA,
} from './registrar-chegada.service';

const ID = '00000000-0000-4000-a000-000000000201';
const RESPONSAVEL = '00000000-0000-4000-a000-000000000040';

/** 06/10/2026 às 09:00 em Recife (UTC-3), o agendamento de "Carlos Souza Teste" no Gherkin. */
const INICIO_AGENDAMENTO = new Date('2026-10-06T09:00:00.000-03:00');

function detalhado(extra: Partial<AgendamentoDetalhado> = {}): AgendamentoDetalhado {
  return {
    id: ID,
    slotId: null,
    pacienteId: '00000000-0000-4000-a000-000000000020',
    profissionalId: '00000000-0000-4000-a000-000000000010',
    servicoId: '00000000-0000-4000-a000-000000000002',
    clinicaId: '00000000-0000-4000-a000-000000000001',
    inicio: INICIO_AGENDAMENTO,
    fim: new Date('2026-10-06T09:30:00.000-03:00'),
    tipoAtendimento: TipoAtendimento.CONSULTA,
    modalidade: Modalidade.PRESENCIAL,
    status: StatusAgendamento.CONFIRMADO,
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

describe('RegistrarChegadaService (US-05)', () => {
  let prisma: { agendamento: { findUnique: ReturnType<typeof vi.fn> } };
  let estado: { transicionar: ReturnType<typeof vi.fn> };
  let service: RegistrarChegadaService;

  function agendamentoNoBanco(status: StatusAgendamento, inicio: Date = INICIO_AGENDAMENTO) {
    prisma.agendamento.findUnique.mockResolvedValue({ status, inicio });
  }

  function hojeE(instante: string) {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instante));
  }

  beforeEach(() => {
    prisma = { agendamento: { findUnique: vi.fn() } };
    estado = {
      transicionar: vi.fn(async (_id, _status, _resp, _obs, campos) =>
        detalhado({ status: StatusAgendamento.CHEGOU, chegadaEm: campos.chegadaEm }),
      ),
    };
    service = new RegistrarChegadaService(
      prisma as unknown as PrismaService,
      estado as unknown as AgendamentoEstadoService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('aceita chegada só a partir de AGENDADO e CONFIRMADO (RN08)', () => {
    expect([...STATUS_QUE_ACEITAM_CHEGADA].sort()).toEqual([StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO].sort());
  });

  describe('Cenário: chegada registrada no dia do agendamento', () => {
    it('passa para CHEGOU com a hora da chegada e o responsável', async () => {
      hojeE('2026-10-06T08:50:00.000-03:00');
      agendamentoNoBanco(StatusAgendamento.CONFIRMADO);

      const resultado = await service.registrar(ID, RESPONSAVEL, 'Chegou acompanhado');

      const chegadaEsperada = new Date('2026-10-06T08:50:00.000-03:00');
      expect(estado.transicionar).toHaveBeenCalledWith(ID, StatusAgendamento.CHEGOU, RESPONSAVEL, 'Chegou acompanhado', {
        chegadaEm: chegadaEsperada,
      });
      expect(resultado).toMatchObject({ id: ID, status: StatusAgendamento.CHEGOU, chegadaEm: chegadaEsperada.toISOString() });
    });

    it('também aceita agendamento ainda não confirmado (AGENDADO)', async () => {
      hojeE('2026-10-06T08:50:00.000-03:00');
      agendamentoNoBanco(StatusAgendamento.AGENDADO);

      await expect(service.registrar(ID, RESPONSAVEL)).resolves.toMatchObject({ status: StatusAgendamento.CHEGOU });
    });

    it('aceita chegada depois do horário marcado, no mesmo dia', async () => {
      hojeE('2026-10-06T17:00:00.000-03:00');
      agendamentoNoBanco(StatusAgendamento.CONFIRMADO);

      await expect(service.registrar(ID, RESPONSAVEL)).resolves.toMatchObject({ status: StatusAgendamento.CHEGOU });
    });
  });

  describe('Cenário: falha — chegada em data diferente do agendamento', () => {
    it.each([
      ['no dia anterior', '2026-10-05T10:00:00.000-03:00'],
      ['no dia seguinte', '2026-10-07T08:00:00.000-03:00'],
    ])('bloqueia %s com "O agendamento não é para hoje"', async (_caso, agora) => {
      hojeE(agora);
      agendamentoNoBanco(StatusAgendamento.CONFIRMADO);

      const erro = await service.registrar(ID, RESPONSAVEL).catch((e: unknown) => e);

      expect(erro).toBeInstanceOf(ConflictException);
      expect((erro as ConflictException).getResponse()).toMatchObject({
        message: MENSAGEM_NAO_E_HOJE,
        code: CODIGO_AGENDAMENTO_NAO_E_HOJE,
      });
      expect(estado.transicionar).not.toHaveBeenCalled();
    });

    it('compara o dia em Recife, não em UTC (agendamento às 22:30, chegada às 22:00)', async () => {
      // 22:30 em Recife já é o dia seguinte em UTC.
      hojeE('2026-10-06T22:00:00.000-03:00');
      agendamentoNoBanco(StatusAgendamento.CONFIRMADO, new Date('2026-10-06T22:30:00.000-03:00'));

      await expect(service.registrar(ID, RESPONSAVEL)).resolves.toMatchObject({ status: StatusAgendamento.CHEGOU });
    });

    it('bloqueia quando em UTC é o mesmo dia mas em Recife não (agendamento 07/10 00:30, agora 06/10 22:00)', async () => {
      hojeE('2026-10-06T22:00:00.000-03:00');
      agendamentoNoBanco(StatusAgendamento.CONFIRMADO, new Date('2026-10-07T00:30:00.000-03:00'));

      await expect(service.registrar(ID, RESPONSAVEL)).rejects.toThrow(MENSAGEM_NAO_E_HOJE);
    });
  });

  describe('Cenário: falha — estado que não aceita chegada', () => {
    it.each([
      [StatusAgendamento.CANCELADO, 'Agendamento cancelado não aceita chegada.'],
      [StatusAgendamento.FALTOU, 'Agendamento com falta registrada não aceita chegada.'],
      [StatusAgendamento.REMARCADO, 'Agendamento remarcado não aceita chegada. Registre a chegada no novo agendamento.'],
      [StatusAgendamento.CHEGOU, 'A chegada deste agendamento já foi registrada.'],
      [StatusAgendamento.EM_ATENDIMENTO, 'A chegada deste agendamento já foi registrada.'],
      [StatusAgendamento.REALIZADO, 'A chegada deste agendamento já foi registrada.'],
    ])('bloqueia %s no dia do agendamento', async (status, mensagem) => {
      hojeE('2026-10-06T08:50:00.000-03:00');
      agendamentoNoBanco(status);

      const erro = await service.registrar(ID, RESPONSAVEL).catch((e: unknown) => e);

      expect(erro).toBeInstanceOf(ConflictException);
      expect((erro as ConflictException).getResponse()).toMatchObject({ message: mensagem, code: CODIGO_CHEGADA_NAO_PERMITIDA });
      expect(estado.transicionar).not.toHaveBeenCalled();
    });

    it('o bloqueio pelo estado vem antes do bloqueio pela data', async () => {
      hojeE('2026-10-05T10:00:00.000-03:00');
      agendamentoNoBanco(StatusAgendamento.CANCELADO);

      await expect(service.registrar(ID, RESPONSAVEL)).rejects.toMatchObject({
        response: { code: CODIGO_CHEGADA_NAO_PERMITIDA },
      });
    });
  });

  it('responde 404 quando o agendamento não existe', async () => {
    prisma.agendamento.findUnique.mockResolvedValue(null);

    await expect(service.registrar(ID, RESPONSAVEL)).rejects.toBeInstanceOf(NotFoundException);
    expect(estado.transicionar).not.toHaveBeenCalled();
  });

  it('propaga o conflito da máquina de estados quando outra operação mudou o agendamento no meio', async () => {
    hojeE('2026-10-06T08:50:00.000-03:00');
    agendamentoNoBanco(StatusAgendamento.CONFIRMADO);
    estado.transicionar.mockRejectedValue(new ConflictException('O agendamento foi alterado por outra operação.'));

    await expect(service.registrar(ID, RESPONSAVEL)).rejects.toThrow('O agendamento foi alterado por outra operação.');
  });
});

describe('diaEmRecife', () => {
  it.each([
    ['2026-10-06T02:59:00.000Z', '2026-10-05'],
    ['2026-10-06T03:00:00.000Z', '2026-10-06'],
    ['2026-10-07T02:59:59.999Z', '2026-10-06'],
  ])('%s → %s', (instante, dia) => {
    expect(diaEmRecife(new Date(instante))).toBe(dia);
  });
});

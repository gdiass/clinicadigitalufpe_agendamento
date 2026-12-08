import { BadRequestException, ConflictException } from '@nestjs/common';
import { Modalidade, Prisma, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CadastroProvider } from '../../cadastro/cadastro.provider';
import type { TelessaudeProvider } from '../../telessaude/telessaude.provider';
import { PrismaService } from '../../prisma/prisma.service';
import { INCLUDE_DETALHE } from '../agendamento-detalhe';
import { STATUS_QUE_LIBERAM_SLOT } from '../ocupacao-slot';
import {
  CODIGO_CONFLITO_PACIENTE,
  CODIGO_HORARIO_INDISPONIVEL,
  CODIGO_HORARIO_JA_PASSOU,
  CriarAgendamentoService,
  ehSlotJaOcupadoNoBanco,
  MENSAGEM_MODALIDADE_INDISPONIVEL,
  MAXIMO_DE_SUGESTOES,
  mensagemConflitoPaciente,
} from './criar-agendamento.service';

const PACIENTE_ID = '00000000-0000-4000-a000-000000000020';
const RESPONSAVEL_ID = '00000000-0000-4000-a000-000000000040';
const SLOT = {
  id: 'slot-0900',
  disponibilidadeId: 'disp-1',
  inicio: new Date('2026-10-06T12:00:00.000Z'),
  fim: new Date('2026-10-06T12:30:00.000Z'),
  createdAt: new Date(),
  updatedAt: new Date(),
  disponibilidade: {
    id: 'disp-1',
    profissionalId: 'prof-ana',
    clinicaId: 'clinica-1',
    servicoId: 'servico-fisio',
    modalidade: Modalidade.PRESENCIAL,
  },
};
const DTO = { slotId: SLOT.id, pacienteId: PACIENTE_ID, tipoAtendimento: TipoAtendimento.AVALIACAO };

/** Agendamento como o Prisma devolveria com INCLUDE_DETALHE, para o paraAgendamentoDto. */
function agendamentoCriado() {
  const agora = new Date('2026-10-01T10:00:00.000Z');
  return {
    id: 'ag-novo',
    slotId: SLOT.id,
    pacienteId: PACIENTE_ID,
    profissionalId: 'prof-ana',
    servicoId: 'servico-fisio',
    clinicaId: 'clinica-1',
    inicio: SLOT.inicio,
    fim: SLOT.fim,
    tipoAtendimento: TipoAtendimento.AVALIACAO,
    modalidade: Modalidade.PRESENCIAL,
    status: StatusAgendamento.AGENDADO,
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
    createdAt: agora,
    updatedAt: agora,
    slot: { id: SLOT.id, inicio: SLOT.inicio, fim: SLOT.fim },
    historicoStatus: [
      {
        id: 'h1',
        statusAnterior: null,
        statusNovo: StatusAgendamento.AGENDADO,
        em: agora,
        responsavelId: RESPONSAVEL_ID,
        observacao: null,
      },
    ],
    remarcacoes: [],
  };
}

/** Captura a exceção lançada pela promessa, para inspecionar o corpo que vira ProblemDetails. */
async function capturar(promessa: Promise<unknown>): Promise<any> {
  try {
    await promessa;
  } catch (error) {
    return error;
  }
  throw new Error('A promessa deveria ter falhado.');
}

describe('CriarAgendamentoService', () => {
  let service: CriarAgendamentoService;
  let prisma: any;
  let cadastro: { obterPaciente: ReturnType<typeof vi.fn> };
  let telessaude: { criarSala: ReturnType<typeof vi.fn> };
  let ordemDasChamadas: string[];

  /** "Agora" dos testes: antes do slot de 06/10/2026 09:00 (Recife), que então ainda não passou. */
  const AGORA = new Date('2026-10-01T10:00:00.000Z');

  afterEach(() => {
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(AGORA);
    ordemDasChamadas = [];
    prisma = {
      slot: {
        findUnique: vi.fn().mockResolvedValue(SLOT),
        findMany: vi.fn().mockResolvedValue([]),
      },
      agendamento: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(async () => {
          ordemDasChamadas.push('create');
          return agendamentoCriado();
        }),
      },
      $executeRaw: vi.fn().mockImplementation(async (strings: TemplateStringsArray, ...valores: unknown[]) => {
        ordemDasChamadas.push(`lock:${String(valores[0])}`);
        return 1;
      }),
      $transaction: vi.fn((cb) => cb(prisma)),
    };
    cadastro = { obterPaciente: vi.fn().mockResolvedValue({ id: PACIENTE_ID, nome: 'Carlos Souza Teste' }) };
    telessaude = {
      criarSala: vi.fn().mockImplementation(async ({ agendamentoId }: { agendamentoId: string }) => {
        ordemDasChamadas.push('criarSala');
        return { id: `sala-${agendamentoId}`, link: `https://telessaude.test/sala-${agendamentoId}` };
      }),
    };
    service = new CriarAgendamentoService(
      prisma as unknown as PrismaService,
      cadastro as unknown as CadastroProvider,
      telessaude as unknown as TelessaudeProvider,
    );
  });

  it('cria o agendamento AGENDADO com os dados do slot e o primeiro registro do histórico', async () => {
    const resultado = await service.criar({ ...DTO, motivo: 'Dor lombar' }, RESPONSAVEL_ID);

    expect(prisma.agendamento.create).toHaveBeenCalledWith({
      data: {
        id: expect.any(String),
        slotId: SLOT.id,
        pacienteId: PACIENTE_ID,
        profissionalId: 'prof-ana',
        servicoId: 'servico-fisio',
        clinicaId: 'clinica-1',
        modalidade: Modalidade.PRESENCIAL,
        salaVirtualId: null,
        linkSalaVirtual: null,
        inicio: SLOT.inicio,
        fim: SLOT.fim,
        tipoAtendimento: TipoAtendimento.AVALIACAO,
        motivo: 'Dor lombar',
        origemDemanda: null,
        status: StatusAgendamento.AGENDADO,
        historicoStatus: {
          create: {
            statusAnterior: null,
            statusNovo: StatusAgendamento.AGENDADO,
            em: expect.any(Date),
            responsavelId: RESPONSAVEL_ID,
          },
        },
      },
      include: INCLUDE_DETALHE,
    });
    expect(resultado.status).toBe(StatusAgendamento.AGENDADO);
    expect(resultado.slot).toEqual({ id: SLOT.id, inicio: SLOT.inicio.toISOString(), fim: SLOT.fim.toISOString() });
  });

  it('trava a agenda do profissional, depois a do paciente, antes de checar e criar', async () => {
    await service.criar(DTO, RESPONSAVEL_ID);

    expect(ordemDasChamadas).toEqual(['lock:prof-ana', `lock:paciente:${PACIENTE_ID}`, 'create']);
    const primeiraChecagem = prisma.agendamento.findFirst.mock.invocationCallOrder[0];
    const segundoLock = prisma.$executeRaw.mock.invocationCallOrder[1];
    expect(primeiraChecagem).toBeGreaterThan(segundoLock);
  });

  it('considera ocupado só o slot com agendamento fora de STATUS_QUE_LIBERAM_SLOT', async () => {
    await service.criar(DTO, RESPONSAVEL_ID);

    expect(prisma.agendamento.findFirst).toHaveBeenNthCalledWith(1, {
      where: { slotId: SLOT.id, status: { notIn: STATUS_QUE_LIBERAM_SLOT } },
      select: { id: true },
    });
  });

  it('procura conflito do paciente por sobreposição de horário com qualquer profissional', async () => {
    await service.criar(DTO, RESPONSAVEL_ID);

    expect(prisma.agendamento.findFirst).toHaveBeenNthCalledWith(2, {
      where: {
        pacienteId: PACIENTE_ID,
        status: { notIn: STATUS_QUE_LIBERAM_SLOT },
        inicio: { lt: SLOT.fim },
        fim: { gt: SLOT.inicio },
      },
      orderBy: { inicio: 'asc' },
    });
  });

  it('recusa paciente que não está no Cadastro com 400 no campo pacienteId, sem tocar no banco', async () => {
    cadastro.obterPaciente.mockResolvedValue(null);

    const erro = await capturar(service.criar(DTO, RESPONSAVEL_ID));

    expect(erro).toBeInstanceOf(BadRequestException);
    expect(erro.getResponse().errors).toEqual({ pacienteId: ['Paciente não encontrado no Cadastro.'] });
    expect(prisma.slot.findUnique).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('recusa slot inexistente com 400 no campo slotId', async () => {
    prisma.slot.findUnique.mockResolvedValue(null);

    const erro = await capturar(service.criar(DTO, RESPONSAVEL_ID));

    expect(erro).toBeInstanceOf(BadRequestException);
    expect(erro.getResponse().errors).toEqual({ slotId: ['Horário não encontrado na agenda.'] });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('bloqueia slot ocupado com HORARIO_INDISPONIVEL e sugere os próximos livres do mesmo profissional e serviço', async () => {
    prisma.agendamento.findFirst.mockResolvedValueOnce({ id: 'ag-existente' });
    prisma.slot.findMany.mockResolvedValue([
      { id: 'slot-0930', inicio: new Date('2026-10-06T12:30:00.000Z'), fim: new Date('2026-10-06T13:00:00.000Z') },
    ]);

    const erro = await capturar(service.criar(DTO, RESPONSAVEL_ID));

    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse()).toEqual({
      message: 'Horário indisponível.',
      code: CODIGO_HORARIO_INDISPONIVEL,
      extensions: {
        proximosHorariosLivres: [
          { slotId: 'slot-0930', inicio: '2026-10-06T12:30:00.000Z', fim: '2026-10-06T13:00:00.000Z' },
        ],
      },
    });
    expect(prisma.slot.findMany).toHaveBeenCalledWith({
      where: {
        inicio: { gt: SLOT.inicio },
        disponibilidade: { profissionalId: 'prof-ana', servicoId: 'servico-fisio', modalidade: SLOT.disponibilidade.modalidade },
        agendamentos: { none: { status: { notIn: STATUS_QUE_LIBERAM_SLOT } } },
      },
      orderBy: { inicio: 'asc' },
      take: MAXIMO_DE_SUGESTOES,
    });
    expect(prisma.agendamento.create).not.toHaveBeenCalled();
  });

  it('bloqueia paciente com agendamento sobreposto com CONFLITO_PACIENTE e devolve o agendamento existente', async () => {
    prisma.agendamento.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({
      id: 'ag-paulo',
      status: StatusAgendamento.CONFIRMADO,
      inicio: SLOT.inicio,
      fim: SLOT.fim,
      profissionalId: 'prof-paulo',
    });

    const erro = await capturar(service.criar(DTO, RESPONSAVEL_ID));

    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse()).toEqual({
      message: 'O paciente já tem agendamento em 06/10/2026, das 09:00 às 09:30.',
      code: CODIGO_CONFLITO_PACIENTE,
      extensions: {
        agendamentoConflitante: {
          id: 'ag-paulo',
          status: StatusAgendamento.CONFIRMADO,
          inicio: SLOT.inicio.toISOString(),
          fim: SLOT.fim.toISOString(),
          profissional: { id: 'prof-paulo' },
        },
      },
    });
    expect(prisma.agendamento.create).not.toHaveBeenCalled();
  });

  it('converte a violação do índice único do slot em HORARIO_INDISPONIVEL', async () => {
    prisma.agendamento.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
        meta: { modelName: 'Agendamento', target: ['slot_id'] },
      }),
    );

    const erro = await capturar(service.criar(DTO, RESPONSAVEL_ID));

    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro.getResponse().code).toBe(CODIGO_HORARIO_INDISPONIVEL);
  });

  it('repassa P2002 de outro unique sem mascarar como horário indisponível', async () => {
    const outroUnique = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['paciente_id'] },
    });
    prisma.agendamento.create.mockRejectedValue(outroUnique);

    await expect(service.criar(DTO, RESPONSAVEL_ID)).rejects.toBe(outroUnique);
  });

  it('repassa outros erros do banco sem mascarar como conflito', async () => {
    const falha = new Error('conexão perdida');
    prisma.agendamento.create.mockRejectedValue(falha);

    await expect(service.criar(DTO, RESPONSAVEL_ID)).rejects.toBe(falha);
  });

  describe('atendimento remoto (US-10)', () => {
    const SLOT_REMOTO = { ...SLOT, disponibilidade: { ...SLOT.disponibilidade, modalidade: Modalidade.REMOTO } };

    it('presencial não pede sala ao Telessaúde e grava a sala vazia', async () => {
      await service.criar(DTO, RESPONSAVEL_ID);

      expect(telessaude.criarSala).not.toHaveBeenCalled();
      expect(prisma.agendamento.create.mock.calls[0][0].data).toMatchObject({
        modalidade: Modalidade.PRESENCIAL,
        salaVirtualId: null,
        linkSalaVirtual: null,
      });
    });

    it('em disponibilidade remota cria REMOTO com a sala virtual do Telessaúde, usando o mesmo id do agendamento', async () => {
      prisma.slot.findUnique.mockResolvedValue(SLOT_REMOTO);

      await service.criar({ ...DTO, modalidade: Modalidade.REMOTO }, RESPONSAVEL_ID);

      const dados = prisma.agendamento.create.mock.calls[0][0].data;
      expect(telessaude.criarSala).toHaveBeenCalledWith({
        agendamentoId: dados.id,
        pacienteId: PACIENTE_ID,
        profissionalId: 'prof-ana',
        inicio: SLOT.inicio,
        fim: SLOT.fim,
      });
      expect(dados).toMatchObject({
        modalidade: Modalidade.REMOTO,
        salaVirtualId: `sala-${dados.id}`,
        linkSalaVirtual: `https://telessaude.test/sala-${dados.id}`,
      });
    });

    it('sem modalidade no pedido, vale a da disponibilidade (remota)', async () => {
      prisma.slot.findUnique.mockResolvedValue(SLOT_REMOTO);

      await service.criar(DTO, RESPONSAVEL_ID);

      expect(prisma.agendamento.create.mock.calls[0][0].data.modalidade).toBe(Modalidade.REMOTO);
      expect(telessaude.criarSala).toHaveBeenCalledTimes(1);
    });

    it('cria a sala só depois dos locks e das checagens de conflito', async () => {
      prisma.slot.findUnique.mockResolvedValue(SLOT_REMOTO);

      await service.criar(DTO, RESPONSAVEL_ID);

      expect(ordemDasChamadas).toEqual(['lock:prof-ana', `lock:paciente:${PACIENTE_ID}`, 'criarSala', 'create']);
      const ultimaChecagem = prisma.agendamento.findFirst.mock.invocationCallOrder[1];
      expect(telessaude.criarSala.mock.invocationCallOrder[0]).toBeGreaterThan(ultimaChecagem);
    });

    it('não cria sala quando o horário está ocupado', async () => {
      prisma.slot.findUnique.mockResolvedValue(SLOT_REMOTO);
      prisma.agendamento.findFirst.mockResolvedValueOnce({ id: 'ocupante' });

      await expect(service.criar(DTO, RESPONSAVEL_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(telessaude.criarSala).not.toHaveBeenCalled();
    });

    it('bloqueia REMOTO em disponibilidade só presencial com a mensagem da US-10, sem tocar no banco nem no Telessaúde', async () => {
      const erro = await capturar(service.criar({ ...DTO, modalidade: Modalidade.REMOTO }, RESPONSAVEL_ID));

      expect(erro).toBeInstanceOf(BadRequestException);
      expect(erro.getResponse()).toEqual({
        message: 'Este horário não oferece atendimento remoto.',
        errors: { modalidade: ['Este horário não oferece atendimento remoto.'] },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(telessaude.criarSala).not.toHaveBeenCalled();
    });

    it('bloqueia PRESENCIAL em disponibilidade só remota', async () => {
      prisma.slot.findUnique.mockResolvedValue(SLOT_REMOTO);

      const erro = await capturar(service.criar({ ...DTO, modalidade: Modalidade.PRESENCIAL }, RESPONSAVEL_ID));

      expect(erro).toBeInstanceOf(BadRequestException);
      expect(erro.getResponse().errors).toEqual({ modalidade: [MENSAGEM_MODALIDADE_INDISPONIVEL.PRESENCIAL] });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('repassa a falha do Telessaúde sem criar o agendamento', async () => {
      prisma.slot.findUnique.mockResolvedValue(SLOT_REMOTO);
      telessaude.criarSala.mockRejectedValueOnce(new Error('Telessaúde fora do ar'));

      await expect(service.criar(DTO, RESPONSAVEL_ID)).rejects.toThrow('Telessaúde fora do ar');
      expect(prisma.agendamento.create).not.toHaveBeenCalled();
    });
  });

  describe('horário que já passou', () => {
    it('recusa com 409 HORARIO_JA_PASSOU quando o slot já começou, sem travar nem gravar nada', async () => {
      vi.setSystemTime(new Date('2026-10-06T12:00:00.000Z')); // exatamente no início do slot

      await expect(service.criar(DTO, 'usuario-1')).rejects.toMatchObject({
        response: { code: CODIGO_HORARIO_JA_PASSOU, message: 'Este horário já passou. Escolha um horário futuro.' },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.agendamento.create).not.toHaveBeenCalled();
    });

  });

  it('as sugestões do HORARIO_INDISPONIVEL são só da modalidade do slot escolhido (US-10)', async () => {
    prisma.slot.findUnique.mockResolvedValueOnce({
      ...SLOT,
      disponibilidade: { ...SLOT.disponibilidade, modalidade: Modalidade.REMOTO },
    });
    prisma.agendamento.findFirst.mockResolvedValueOnce({ id: 'ocupante' });

    await expect(service.criar({ ...DTO, modalidade: Modalidade.REMOTO }, RESPONSAVEL_ID)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.slot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          disponibilidade: expect.objectContaining({ modalidade: Modalidade.REMOTO }),
        }),
      }),
    );
  });
});

describe('ehSlotJaOcupadoNoBanco', () => {
  function erroPrisma(code: string, target?: unknown) {
    return new Prisma.PrismaClientKnownRequestError('x', {
      code,
      clientVersion: 'test',
      ...(target === undefined ? {} : { meta: { target } }),
    });
  }

  it.each([
    ['P2002 no slot_id (formato do Prisma 5)', erroPrisma('P2002', ['slot_id']), true],
    ['P2002 com o nome do índice', erroPrisma('P2002', 'agendamentos_slot_ocupado_uma_vez'), true],
    ['P2002 em outra coluna', erroPrisma('P2002', ['paciente_id']), false],
    ['P2002 sem alvo', erroPrisma('P2002'), false],
    ['outro erro do Prisma', erroPrisma('P2003', ['slot_id']), false],
    ['erro comum', new Error('P2002'), false],
  ])('%s', (_caso, erro, esperado) => {
    expect(ehSlotJaOcupadoNoBanco(erro)).toBe(esperado);
  });
});

describe('mensagemConflitoPaciente', () => {
  it('mostra data e horas no fuso de Recife', () => {
    expect(
      mensagemConflitoPaciente(new Date('2026-10-07T02:30:00.000Z'), new Date('2026-10-07T03:00:00.000Z')),
    ).toBe('O paciente já tem agendamento em 06/10/2026, das 23:30 às 00:00.');
  });
});

import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { Modalidade, Prisma, StatusAgendamento } from '@prisma/client';
import { CADASTRO_PROVIDER_TOKEN, type CadastroProvider } from '../../cadastro/cadastro.provider';
import { PrismaService } from '../../prisma/prisma.service';
import { TELESSAUDE_PROVIDER_TOKEN, type TelessaudeProvider } from '../../telessaude/telessaude.provider';
import { INCLUDE_DETALHE, paraAgendamentoDto } from '../agendamento-detalhe';
import { AgendamentoDto } from '../agendamento.dto';
import { STATUS_QUE_LIBERAM_SLOT } from '../ocupacao-slot';
import { travarAgendaDoPaciente, travarAgendaDoProfissional } from '../travas-da-agenda';
import { AgendamentoConflitanteDto, CriarAgendamentoDto, HorarioLivreSugeridoDto } from './criar-agendamento.dto';

export const CODIGO_HORARIO_INDISPONIVEL = 'HORARIO_INDISPONIVEL';
export const CODIGO_CONFLITO_PACIENTE = 'CONFLITO_PACIENTE';
export const CODIGO_HORARIO_JA_PASSOU = 'HORARIO_JA_PASSOU';
export const MENSAGEM_HORARIO_JA_PASSOU = 'Este horário já passou. Escolha um horário futuro.';
export const MAXIMO_DE_SUGESTOES = 3;

const INCLUDE_SLOT_COM_DISPONIBILIDADE = { disponibilidade: true } satisfies Prisma.SlotInclude;

/** Slot escolhido, com a disponibilidade que define profissional, serviço, clínica e modalidade. */
export type SlotEscolhido = Prisma.SlotGetPayload<{ include: typeof INCLUDE_SLOT_COM_DISPONIBILIDADE }>;

const FORMATO_HORA_RECIFE = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Recife',
});

const FORMATO_DATA_RECIFE = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Recife',
});

/** Erro 400 no formato ProblemDetails com o campo em `errors`. */
export function erroDeCampo(campo: string, mensagem: string): BadRequestException {
  return new BadRequestException({ message: mensagem, errors: { [campo]: [mensagem] } });
}

/** Mensagem quando a modalidade pedida não é a que o horário oferece (US-10). */
export const MENSAGEM_MODALIDADE_INDISPONIVEL: Record<Modalidade, string> = {
  [Modalidade.REMOTO]: 'Este horário não oferece atendimento remoto.',
  [Modalidade.PRESENCIAL]: 'Este horário não oferece atendimento presencial.',
};

/** Mensagem do cenário "paciente já agendado no mesmo horário" da US-03, com o horário existente em Recife. */
export function mensagemConflitoPaciente(inicio: Date, fim: Date): string {
  return (
    `O paciente já tem agendamento em ${FORMATO_DATA_RECIFE.format(inicio)}, ` +
    `das ${FORMATO_HORA_RECIFE.format(inicio)} às ${FORMATO_HORA_RECIFE.format(fim)}.`
  );
}

/** Conflito "Horário indisponível" da US-03, com os próximos horários livres para a tela sugerir. */
export function horarioIndisponivel(proximosHorariosLivres: HorarioLivreSugeridoDto[]): ConflictException {
  return new ConflictException({
    message: 'Horário indisponível.',
    code: CODIGO_HORARIO_INDISPONIVEL,
    extensions: { proximosHorariosLivres },
  });
}

/** Conflito do paciente que já tem agendamento no horário, com o agendamento existente. */
export function conflitoDoPaciente(agendamentoConflitante: AgendamentoConflitanteDto): ConflictException {
  return new ConflictException({
    message: mensagemConflitoPaciente(new Date(agendamentoConflitante.inicio), new Date(agendamentoConflitante.fim)),
    code: CODIGO_CONFLITO_PACIENTE,
    extensions: { agendamentoConflitante },
  });
}

/**
 * Diz se o erro é o índice único que impede dois agendamentos ativos no mesmo slot
 * (P2002 com alvo `slot_id`). Outro unique que venha a existir em agendamentos não vira
 * "Horário indisponível".
 */
export function ehSlotJaOcupadoNoBanco(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return false;
  const alvo = error.meta?.target;
  return Array.isArray(alvo) ? alvo.includes('slot_id') : alvo === 'agendamentos_slot_ocupado_uma_vez';
}

/**
 * Marca o paciente no slot (US-03). Trava a agenda do profissional e a do paciente, confere
 * que o slot está livre e que o paciente não tem outro agendamento no horário, e cria o
 * agendamento AGENDADO com o primeiro registro do histórico, tudo na mesma transação.
 *
 * Remoto (US-10): a modalidade é a da disponibilidade; se a tela pedir outra, a API recusa.
 * No REMOTO, o Telessaúde cria a sala virtual depois das checagens de conflito, e o link
 * fica gravado no agendamento.
 */
@Injectable()
export class CriarAgendamentoService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CADASTRO_PROVIDER_TOKEN) private readonly cadastro: CadastroProvider,
    @Inject(TELESSAUDE_PROVIDER_TOKEN) private readonly telessaude: TelessaudeProvider,
  ) {}

  async criar(dto: CriarAgendamentoDto, responsavelId: string): Promise<AgendamentoDto> {
    const paciente = await this.cadastro.obterPaciente(dto.pacienteId);
    if (!paciente) {
      throw erroDeCampo('pacienteId', 'Paciente não encontrado no Cadastro.');
    }

    const slot = await this.prisma.slot.findUnique({
      where: { id: dto.slotId },
      include: INCLUDE_SLOT_COM_DISPONIBILIDADE,
    });
    if (!slot) {
      throw erroDeCampo('slotId', 'Horário não encontrado na agenda.');
    }

    // Não se marca paciente num horário que já começou (a recepção usaria a falta ou o encaixe).
    if (slot.inicio.getTime() <= Date.now()) {
      throw new ConflictException({ message: MENSAGEM_HORARIO_JA_PASSOU, code: CODIGO_HORARIO_JA_PASSOU });
    }

    const modalidade = slot.disponibilidade.modalidade;
    if (dto.modalidade && dto.modalidade !== modalidade) {
      throw erroDeCampo('modalidade', MENSAGEM_MODALIDADE_INDISPONIVEL[dto.modalidade]);
    }

    try {
      const criado = await this.prisma.$transaction(async (tx) => {
        await travarAgendaDoProfissional(tx, slot.disponibilidade.profissionalId);
        await travarAgendaDoPaciente(tx, dto.pacienteId);
        await this.garantirSlotLivre(tx, slot);
        await this.garantirPacienteSemConflito(tx, dto.pacienteId, slot.inicio, slot.fim);

        const id = randomUUID();
        const sala =
          modalidade === Modalidade.REMOTO
            ? await this.telessaude.criarSala({
                agendamentoId: id,
                pacienteId: dto.pacienteId,
                profissionalId: slot.disponibilidade.profissionalId,
                inicio: slot.inicio,
                fim: slot.fim,
              })
            : null;

        return tx.agendamento.create({
          data: {
            id,
            slotId: slot.id,
            pacienteId: dto.pacienteId,
            profissionalId: slot.disponibilidade.profissionalId,
            servicoId: slot.disponibilidade.servicoId,
            clinicaId: slot.disponibilidade.clinicaId,
            modalidade,
            salaVirtualId: sala?.id ?? null,
            linkSalaVirtual: sala?.link ?? null,
            inicio: slot.inicio,
            fim: slot.fim,
            tipoAtendimento: dto.tipoAtendimento,
            motivo: dto.motivo ?? null,
            origemDemanda: dto.origemDemanda ?? null,
            status: StatusAgendamento.AGENDADO,
            historicoStatus: {
              create: {
                statusAnterior: null,
                statusNovo: StatusAgendamento.AGENDADO,
                em: new Date(),
                responsavelId,
              },
            },
          },
          include: INCLUDE_DETALHE,
        });
      });
      return paraAgendamentoDto(criado);
    } catch (error) {
      if (!ehSlotJaOcupadoNoBanco(error)) throw error;
      throw horarioIndisponivel(await this.proximosHorariosLivres(this.prisma, slot));
    }
  }

  private async garantirSlotLivre(tx: Prisma.TransactionClient, slot: SlotEscolhido): Promise<void> {
    const ocupante = await tx.agendamento.findFirst({
      where: { slotId: slot.id, status: { notIn: STATUS_QUE_LIBERAM_SLOT } },
      select: { id: true },
    });
    if (ocupante) {
      throw horarioIndisponivel(await this.proximosHorariosLivres(tx, slot));
    }
  }

  private async garantirPacienteSemConflito(
    tx: Prisma.TransactionClient,
    pacienteId: string,
    inicio: Date,
    fim: Date,
  ): Promise<void> {
    const existente = await tx.agendamento.findFirst({
      where: {
        pacienteId,
        status: { notIn: STATUS_QUE_LIBERAM_SLOT },
        inicio: { lt: fim },
        fim: { gt: inicio },
      },
      orderBy: { inicio: 'asc' },
    });
    if (existente) {
      throw conflitoDoPaciente({
        id: existente.id,
        status: existente.status,
        inicio: existente.inicio.toISOString(),
        fim: existente.fim.toISOString(),
        profissional: { id: existente.profissionalId },
      });
    }
  }

  private async proximosHorariosLivres(
    db: Prisma.TransactionClient,
    slot: SlotEscolhido,
  ): Promise<HorarioLivreSugeridoDto[]> {
    // Sugere só depois do slot escolhido (que já foi conferido como futuro em criar) e na mesma
    // modalidade: com "Remoto" marcado na T03, uma sugestão presencial seria recusada ao clicar.
    const livres = await db.slot.findMany({
      where: {
        inicio: { gt: slot.inicio },
        disponibilidade: {
          profissionalId: slot.disponibilidade.profissionalId,
          servicoId: slot.disponibilidade.servicoId,
          modalidade: slot.disponibilidade.modalidade,
        },
        agendamentos: { none: { status: { notIn: STATUS_QUE_LIBERAM_SLOT } } },
      },
      orderBy: { inicio: 'asc' },
      take: MAXIMO_DE_SUGESTOES,
    });
    return livres.map((livre) => ({
      slotId: livre.id,
      inicio: livre.inicio.toISOString(),
      fim: livre.fim.toISOString(),
    }));
  }
}

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { paraAgendamentoDto } from '../../agendamento-detalhe';
import { AgendamentoEstadoService, TRANSICOES_PERMITIDAS } from '../../agendamento-estado.service';
import { AgendamentoDto } from '../../agendamento.dto';

export const CODIGO_AGENDAMENTO_NAO_E_HOJE = 'AGENDAMENTO_NAO_E_HOJE';
export const CODIGO_CHEGADA_NAO_PERMITIDA = 'CHEGADA_NAO_PERMITIDA';

export const MENSAGEM_NAO_E_HOJE = 'O agendamento não é para hoje.';

/** Estados a partir dos quais a RN08 deixa ir para CHEGOU (hoje: AGENDADO e CONFIRMADO). */
export const STATUS_QUE_ACEITAM_CHEGADA: StatusAgendamento[] = Object.values(StatusAgendamento).filter((status) =>
  TRANSICOES_PERMITIDAS[status].includes(StatusAgendamento.CHEGOU),
);

const MENSAGENS_DE_BLOQUEIO: Partial<Record<StatusAgendamento, string>> = {
  [StatusAgendamento.CANCELADO]: 'Agendamento cancelado não aceita chegada.',
  [StatusAgendamento.FALTOU]: 'Agendamento com falta registrada não aceita chegada.',
  [StatusAgendamento.REMARCADO]: 'Agendamento remarcado não aceita chegada. Registre a chegada no novo agendamento.',
  [StatusAgendamento.CHEGOU]: 'A chegada deste agendamento já foi registrada.',
  [StatusAgendamento.EM_ATENDIMENTO]: 'A chegada deste agendamento já foi registrada.',
  [StatusAgendamento.REALIZADO]: 'A chegada deste agendamento já foi registrada.',
};

/** Dia "AAAA-MM-DD" de um instante no fuso da clínica (America/Recife). */
const FORMATO_DIA_RECIFE = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'America/Recife',
});

export function diaEmRecife(instante: Date): string {
  return FORMATO_DIA_RECIFE.format(instante);
}

/** Mensagem do bloqueio para um estado que não aceita chegada. */
export function mensagemChegadaNaoPermitida(status: StatusAgendamento): string {
  return MENSAGENS_DE_BLOQUEIO[status] ?? `Agendamento em ${status} não aceita chegada.`;
}

/**
 * Registra a chegada do paciente (US-05, RN08): só no dia do agendamento (em Recife) e só a
 * partir de AGENDADO ou CONFIRMADO. Grava CHEGOU, a hora da chegada e o registro no histórico
 * pela máquina de estados, que confere de novo o estado dentro da transação.
 */
@Injectable()
export class RegistrarChegadaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly estado: AgendamentoEstadoService,
  ) {}

  async registrar(agendamentoId: string, responsavelId: string, observacao?: string): Promise<AgendamentoDto> {
    const agendamento = await this.prisma.agendamento.findUnique({
      where: { id: agendamentoId },
      select: { status: true, inicio: true },
    });
    if (!agendamento) {
      throw new NotFoundException('Agendamento não encontrado.');
    }

    if (!STATUS_QUE_ACEITAM_CHEGADA.includes(agendamento.status)) {
      throw new ConflictException({
        message: mensagemChegadaNaoPermitida(agendamento.status),
        code: CODIGO_CHEGADA_NAO_PERMITIDA,
      });
    }

    const agora = new Date();
    if (diaEmRecife(agendamento.inicio) !== diaEmRecife(agora)) {
      throw new ConflictException({ message: MENSAGEM_NAO_E_HOJE, code: CODIGO_AGENDAMENTO_NAO_E_HOJE });
    }

    const atualizado = await this.estado.transicionar(
      agendamentoId,
      StatusAgendamento.CHEGOU,
      responsavelId,
      observacao,
      { chegadaEm: agora },
    );
    return paraAgendamentoDto(atualizado);
  }
}

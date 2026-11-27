import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { paraAgendamentoDto } from '../../agendamento-detalhe';
import { AgendamentoEstadoService } from '../../agendamento-estado.service';
import { AgendamentoDto } from '../../agendamento.dto';

export const CODIGO_CHEGADA_JA_REGISTRADA = 'CHEGADA_JA_REGISTRADA';
export const CODIGO_ANTES_DO_HORARIO = 'ANTES_DO_HORARIO';
export const CODIGO_FALTA_NAO_PERMITIDA = 'FALTA_NAO_PERMITIDA';

export const MENSAGEM_PACIENTE_CHEGOU = 'Paciente com chegada registrada não pode ser marcado como ausente.';

/**
 * Minutos depois do horário marcado a partir dos quais a falta pode ser registrada.
 * [VALIDAR COM CLÍNICA] A tolerância de atraso ainda não foi definida; com 0, a falta
 * libera no horário marcado. Mudar aqui muda também a mensagem de bloqueio.
 */
export const TOLERANCIA_ATRASO_MIN = 0;

const FORMATO_HORA_RECIFE = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Recife',
});

/** Instante a partir do qual a falta do agendamento pode ser registrada. */
export function liberacaoDaFalta(inicio: Date): Date {
  return new Date(inicio.getTime() + TOLERANCIA_ATRASO_MIN * 60 * 1000);
}

export function mensagemAntesDoHorario(liberaEm: Date): string {
  return `A falta só pode ser registrada a partir das ${FORMATO_HORA_RECIFE.format(liberaEm)}.`;
}

const STATUS_COM_CHEGADA: StatusAgendamento[] = [
  StatusAgendamento.CHEGOU,
  StatusAgendamento.EM_ATENDIMENTO,
  StatusAgendamento.REALIZADO,
];

const MENSAGENS_OUTROS_BLOQUEIOS: Partial<Record<StatusAgendamento, string>> = {
  [StatusAgendamento.FALTOU]: 'A falta deste agendamento já foi registrada.',
  [StatusAgendamento.CANCELADO]: 'Agendamento cancelado não pode receber falta.',
  [StatusAgendamento.REMARCADO]: 'Agendamento remarcado não pode receber falta. Use o novo agendamento.',
};

/** Erro para registrar falta a partir de `status`, ou null quando o estado permite (AGENDADO, CONFIRMADO). */
export function bloqueioPorEstado(status: StatusAgendamento): ConflictException | null {
  if (status === StatusAgendamento.AGENDADO || status === StatusAgendamento.CONFIRMADO) return null;
  if (STATUS_COM_CHEGADA.includes(status)) {
    return new ConflictException({ message: MENSAGEM_PACIENTE_CHEGOU, code: CODIGO_CHEGADA_JA_REGISTRADA });
  }
  return new ConflictException({
    message: MENSAGENS_OUTROS_BLOQUEIOS[status] ?? `Agendamento em ${status} não pode receber falta.`,
    code: CODIGO_FALTA_NAO_PERMITIDA,
  });
}

/**
 * Registra a ausência do paciente (US-07, RN05/RN08): só sem chegada registrada e só depois do
 * horário marcado (mais a tolerância). Passa para FALTOU pela máquina de estados, que confere o
 * estado de novo dentro da transação; FALTOU não conta como atendimento realizado para o BPA.
 *
 * [VALIDAR] O motivo vai na observação do histórico, porque o agendamento não tem coluna própria
 * para ele. Se Gestão (indicadores de falta) precisar filtrar por motivo, criar a coluna.
 */
@Injectable()
export class RegistrarFaltaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly estado: AgendamentoEstadoService,
  ) {}

  async registrar(agendamentoId: string, responsavelId: string, motivo?: string): Promise<AgendamentoDto> {
    const agendamento = await this.prisma.agendamento.findUnique({
      where: { id: agendamentoId },
      select: { status: true, inicio: true },
    });
    if (!agendamento) {
      throw new NotFoundException('Agendamento não encontrado.');
    }

    const erro = bloqueioPorEstado(agendamento.status);
    if (erro) throw erro;

    const liberaEm = liberacaoDaFalta(agendamento.inicio);
    if (Date.now() < liberaEm.getTime()) {
      throw new ConflictException({ message: mensagemAntesDoHorario(liberaEm), code: CODIGO_ANTES_DO_HORARIO });
    }

    const atualizado = await this.estado.transicionar(
      agendamentoId,
      StatusAgendamento.FALTOU,
      responsavelId,
      motivo,
    );
    return paraAgendamentoDto(atualizado);
  }
}

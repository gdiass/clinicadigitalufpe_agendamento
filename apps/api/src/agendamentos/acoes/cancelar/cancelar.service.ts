import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { paraAgendamentoDto } from '../../agendamento-detalhe';
import { AgendamentoEstadoService } from '../../agendamento-estado.service';
import { AgendamentoDto } from '../../agendamento.dto';
import { CancelarAgendamentoDto, SolicitanteCancelamento } from './cancelar.dto';

export const CODIGO_CANCELAMENTO_NAO_PERMITIDO = 'CANCELAMENTO_NAO_PERMITIDO';

export const MENSAGEM_SEM_MOTIVO = 'Informe o motivo do cancelamento.';
export const MENSAGEM_SEM_SOLICITANTE = 'Informe a origem do cancelamento.';

const ORIGENS_NO_HISTORICO: Record<SolicitanteCancelamento, string> = {
  [SolicitanteCancelamento.PACIENTE]: 'Cancelado a pedido do paciente.',
  [SolicitanteCancelamento.RECEPCAO]:
    'Cancelado pela recepção, que confirmou com o paciente que ele não vai comparecer.',
};

const MENSAGENS_DE_BLOQUEIO: Partial<Record<StatusAgendamento, string>> = {
  [StatusAgendamento.REALIZADO]: 'Atendimento já realizado não pode ser cancelado.',
  [StatusAgendamento.EM_ATENDIMENTO]: 'Atendimento em andamento não pode ser cancelado.',
  // [VALIDAR] A RN08 não deixa cancelar depois da chegada. Se a clínica precisar (ex.: profissional
  // faltou com o paciente já na recepção), a transição CHEGOU → CANCELADO entra na máquina de estados.
  [StatusAgendamento.CHEGOU]: 'Paciente já chegou: o agendamento não pode mais ser cancelado.',
  [StatusAgendamento.CANCELADO]: 'Este agendamento já foi cancelado.',
  [StatusAgendamento.FALTOU]: 'Agendamento com falta registrada não pode ser cancelado.',
  [StatusAgendamento.REMARCADO]: 'Agendamento remarcado não pode ser cancelado. Cancele o novo agendamento.',
};

function erroDeCampo(campo: string, mensagem: string): BadRequestException {
  return new BadRequestException({ message: mensagem, errors: { [campo]: [mensagem] } });
}

/** Erro para cancelar a partir de `status`, ou null quando pode (AGENDADO, CONFIRMADO). */
export function bloqueioParaCancelar(status: StatusAgendamento): ConflictException | null {
  if (status === StatusAgendamento.AGENDADO || status === StatusAgendamento.CONFIRMADO) return null;
  return new ConflictException({
    message: MENSAGENS_DE_BLOQUEIO[status] ?? `Agendamento em ${status} não pode ser cancelado.`,
    code: CODIGO_CANCELAMENTO_NAO_PERMITIDO,
  });
}

/** Texto gravado no histórico: a origem e o motivo (a US-08 pede os dois no histórico). */
export function observacaoDoCancelamento(solicitante: SolicitanteCancelamento, motivo: string): string {
  return `${ORIGENS_NO_HISTORICO[solicitante]} Motivo: ${motivo}`;
}

/**
 * Cancela o agendamento (US-08; RN03, RN04, RN08). Grava data, motivo e o usuário que cancelou
 * no agendamento e no histórico, na mesma transação da troca de estado. O registro não é apagado,
 * e CANCELADO está em STATUS_QUE_LIBERAM_SLOT, então o horário volta a ficar livre na agenda.
 *
 * Origem (decisão do time): o paciente pede, ou a recepção confirma com o paciente que ele não vai.
 * Recepção e profissional podem registrar; o canal do próprio paciente fica para depois.
 * [VALIDAR] A origem fica só na observação do histórico,
 * porque o agendamento não tem coluna própria. Se Gestão precisar filtrar por isso, criar a coluna.
 * [VALIDAR COM CLÍNICA] Prazo mínimo para cancelar e lista padronizada de motivos.
 */
@Injectable()
export class CancelarAgendamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly estado: AgendamentoEstadoService,
  ) {}

  async cancelar(agendamentoId: string, responsavelId: string, dto: CancelarAgendamentoDto): Promise<AgendamentoDto> {
    const motivo = dto.motivo?.trim();
    if (!motivo) throw erroDeCampo('motivo', MENSAGEM_SEM_MOTIVO);
    if (!dto.solicitante) throw erroDeCampo('solicitante', MENSAGEM_SEM_SOLICITANTE);

    const agendamento = await this.prisma.agendamento.findUnique({
      where: { id: agendamentoId },
      select: { status: true },
    });
    if (!agendamento) {
      throw new NotFoundException('Agendamento não encontrado.');
    }

    const erro = bloqueioParaCancelar(agendamento.status);
    if (erro) throw erro;

    const atualizado = await this.estado.transicionar(
      agendamentoId,
      StatusAgendamento.CANCELADO,
      responsavelId,
      observacaoDoCancelamento(dto.solicitante, motivo),
      { canceladoEm: new Date(), motivoCancelamento: motivo, canceladoPorId: responsavelId },
    );
    return paraAgendamentoDto(atualizado);
  }
}

import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { paraAgendamentoDto } from '../../agendamento-detalhe';
import { AgendamentoEstadoService } from '../../agendamento-estado.service';
import { AgendamentoDto } from '../../agendamento.dto';

export const CODIGO_CHEGADA_NAO_REGISTRADA = 'CHEGADA_NAO_REGISTRADA';
export const CODIGO_ATENDIMENTO_NAO_INICIADO = 'ATENDIMENTO_NAO_INICIADO';
export const CODIGO_ATENDIMENTO_NAO_PERMITIDO = 'ATENDIMENTO_NAO_PERMITIDO';

export const MENSAGEM_SEM_CHEGADA = 'Registre a chegada do paciente antes de iniciar.';
export const MENSAGEM_SEM_INICIO = 'Inicie o atendimento antes de encerrar.';

const MENSAGEM_JA_INICIADO = 'O atendimento já foi iniciado.';
const MENSAGEM_JA_ENCERRADO = 'O atendimento já foi encerrado.';

/** Bloqueios comuns a iniciar e encerrar: estados que encerram o ciclo do agendamento. */
const MENSAGENS_ESTADO_FINAL: Partial<Record<StatusAgendamento, string>> = {
  [StatusAgendamento.CANCELADO]: 'Agendamento cancelado não pode ser atendido.',
  [StatusAgendamento.FALTOU]: 'Agendamento com falta registrada não pode ser atendido.',
  [StatusAgendamento.REMARCADO]: 'Agendamento remarcado não pode ser atendido. Use o novo agendamento.',
  [StatusAgendamento.REALIZADO]: MENSAGEM_JA_ENCERRADO,
};

function bloqueio(message: string, code: string): ConflictException {
  return new ConflictException({ message, code });
}

/**
 * Erro para iniciar a partir de `status`, ou null se pode iniciar.
 * Só CHEGOU inicia (RN06/RN08).
 * [VALIDAR] Atendimento REMOTO ainda exige CHEGOU, como na máquina de estados; se a clínica
 * decidir que remoto vai direto a EM_ATENDIMENTO, a regra muda lá e aqui.
 */
export function bloqueioParaIniciar(status: StatusAgendamento): ConflictException | null {
  if (status === StatusAgendamento.CHEGOU) return null;
  if (status === StatusAgendamento.AGENDADO || status === StatusAgendamento.CONFIRMADO) {
    return bloqueio(MENSAGEM_SEM_CHEGADA, CODIGO_CHEGADA_NAO_REGISTRADA);
  }
  if (status === StatusAgendamento.EM_ATENDIMENTO) {
    return bloqueio(MENSAGEM_JA_INICIADO, CODIGO_ATENDIMENTO_NAO_PERMITIDO);
  }
  return bloqueio(
    MENSAGENS_ESTADO_FINAL[status] ?? `Agendamento em ${status} não pode ser iniciado.`,
    CODIGO_ATENDIMENTO_NAO_PERMITIDO,
  );
}

/** Erro para encerrar a partir de `status`, ou null se pode encerrar. Só EM_ATENDIMENTO encerra. */
export function bloqueioParaEncerrar(status: StatusAgendamento): ConflictException | null {
  if (status === StatusAgendamento.EM_ATENDIMENTO) return null;
  if (
    status === StatusAgendamento.AGENDADO ||
    status === StatusAgendamento.CONFIRMADO ||
    status === StatusAgendamento.CHEGOU
  ) {
    return bloqueio(MENSAGEM_SEM_INICIO, CODIGO_ATENDIMENTO_NAO_INICIADO);
  }
  return bloqueio(
    MENSAGENS_ESTADO_FINAL[status] ?? `Agendamento em ${status} não pode ser encerrado.`,
    CODIGO_ATENDIMENTO_NAO_PERMITIDO,
  );
}

/**
 * Inicia e encerra o atendimento (US-06). Grava o horário (agora) junto com a troca de estado
 * e o registro no histórico, pela máquina de estados, que confere o estado de novo na transação.
 */
@Injectable()
export class AtendimentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly estado: AgendamentoEstadoService,
  ) {}

  async iniciar(agendamentoId: string, responsavelId: string, observacao?: string): Promise<AgendamentoDto> {
    const status = await this.statusAtual(agendamentoId);
    const erro = bloqueioParaIniciar(status);
    if (erro) throw erro;

    const atualizado = await this.estado.transicionar(
      agendamentoId,
      StatusAgendamento.EM_ATENDIMENTO,
      responsavelId,
      observacao,
      { inicioAtendimentoEm: new Date() },
    );
    return paraAgendamentoDto(atualizado);
  }

  async encerrar(agendamentoId: string, responsavelId: string, observacao?: string): Promise<AgendamentoDto> {
    const status = await this.statusAtual(agendamentoId);
    const erro = bloqueioParaEncerrar(status);
    if (erro) throw erro;

    const atualizado = await this.estado.transicionar(
      agendamentoId,
      StatusAgendamento.REALIZADO,
      responsavelId,
      observacao,
      { fimAtendimentoEm: new Date() },
    );
    return paraAgendamentoDto(atualizado);
  }

  private async statusAtual(agendamentoId: string): Promise<StatusAgendamento> {
    const agendamento = await this.prisma.agendamento.findUnique({
      where: { id: agendamentoId },
      select: { status: true },
    });
    if (!agendamento) {
      throw new NotFoundException('Agendamento não encontrado.');
    }
    return agendamento.status;
  }
}

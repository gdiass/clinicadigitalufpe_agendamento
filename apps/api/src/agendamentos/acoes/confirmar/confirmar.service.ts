import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CanalConfirmacao, StatusAgendamento } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { paraAgendamentoDto } from '../../agendamento-detalhe';
import { AgendamentoEstadoService } from '../../agendamento-estado.service';
import { AgendamentoDto } from '../../agendamento.dto';

export const CODIGO_CONFIRMACAO_NAO_PERMITIDA = 'CONFIRMACAO_NAO_PERMITIDA';

/** Texto do canal no histórico ("Confirmado por telefone"). */
export const TEXTO_DO_CANAL: Record<CanalConfirmacao, string> = {
  [CanalConfirmacao.TELEFONE]: 'telefone',
  [CanalConfirmacao.PRESENCIAL]: 'presencialmente',
  [CanalConfirmacao.MENSAGEM]: 'mensagem',
  [CanalConfirmacao.OUTRO]: 'outro canal',
};

const MENSAGENS_DE_BLOQUEIO: Partial<Record<StatusAgendamento, string>> = {
  [StatusAgendamento.CONFIRMADO]: 'Este agendamento já foi confirmado.',
  [StatusAgendamento.CANCELADO]: 'Agendamento cancelado não pode ser confirmado.',
  [StatusAgendamento.REMARCADO]: 'Agendamento remarcado não pode ser confirmado. Use o novo agendamento.',
  [StatusAgendamento.FALTOU]: 'Agendamento com falta registrada não pode ser confirmado.',
};

/** Erro para confirmar a partir de `status`, ou null quando o estado permite (só AGENDADO, US-04). */
export function bloqueioDaConfirmacao(status: StatusAgendamento): ConflictException | null {
  if (status === StatusAgendamento.AGENDADO) return null;
  return new ConflictException({
    message: MENSAGENS_DE_BLOQUEIO[status] ?? 'Paciente já chegou: não há mais o que confirmar.',
    code: CODIGO_CONFIRMACAO_NAO_PERMITIDA,
  });
}

/** Observação gravada no histórico: o canal e, se houver, a observação da atendente. */
export function observacaoDaConfirmacao(canal: CanalConfirmacao, observacao?: string): string {
  const texto = observacao?.trim();
  return `Confirmado por ${TEXTO_DO_CANAL[canal]}${texto ? `: ${texto}` : ''}`;
}

/**
 * Registra a confirmação de presença (US-04, RN08): só de AGENDADO para CONFIRMADO, gravando
 * data/hora e canal no agendamento e a troca no histórico, com o usuário do Shell como responsável.
 *
 * [VALIDAR COM CLÍNICA] A confirmação não é obrigatória antes da chegada: AGENDADO → CHEGOU
 * continua permitido pela máquina de estados.
 */
@Injectable()
export class ConfirmarAgendamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly estado: AgendamentoEstadoService,
  ) {}

  async confirmar(
    agendamentoId: string,
    responsavelId: string,
    canal: CanalConfirmacao,
    observacao?: string,
  ): Promise<AgendamentoDto> {
    const agendamento = await this.prisma.agendamento.findUnique({
      where: { id: agendamentoId },
      select: { status: true },
    });
    if (!agendamento) {
      throw new NotFoundException('Agendamento não encontrado.');
    }

    const erro = bloqueioDaConfirmacao(agendamento.status);
    if (erro) throw erro;

    const atualizado = await this.estado.transicionar(
      agendamentoId,
      StatusAgendamento.CONFIRMADO,
      responsavelId,
      observacaoDaConfirmacao(canal, observacao),
      { confirmadoEm: new Date(), canalConfirmacao: canal },
    );
    return paraAgendamentoDto(atualizado);
  }
}

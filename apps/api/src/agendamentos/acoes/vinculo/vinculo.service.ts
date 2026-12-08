import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { CADASTRO_PROVIDER_TOKEN, type CadastroProvider } from '../../../cadastro/cadastro.provider';
import { PrismaService } from '../../../prisma/prisma.service';
import { INCLUDE_DETALHE, paraAgendamentoDto } from '../../agendamento-detalhe';
import {
  CODIGO_ALTERADO_POR_OUTRA_OPERACAO,
  MENSAGEM_ALTERADO_POR_OUTRA_OPERACAO,
} from '../../agendamento-estado.service';
import { AgendamentoDto } from '../../agendamento.dto';

export const MENSAGEM_SEM_PRECEPTOR = 'É necessário um preceptor responsável';
export const CODIGO_VINCULO_NAO_PERMITIDO = 'VINCULO_NAO_PERMITIDO';
export const MENSAGEM_VINCULO_NAO_PERMITIDO = 'O estudante só pode ser vinculado antes ou no início do atendimento.';

/** Estados em que o vínculo ainda pode mudar: antes ou no início do atendimento (US-11). */
export const STATUS_QUE_ACEITAM_VINCULO: StatusAgendamento[] = [
  StatusAgendamento.AGENDADO,
  StatusAgendamento.CONFIRMADO,
  StatusAgendamento.CHEGOU,
  StatusAgendamento.EM_ATENDIMENTO,
];

function erroDeCampo(campo: string, mensagem: string): BadRequestException {
  return new BadRequestException({ message: mensagem, errors: { [campo]: [mensagem] } });
}

/**
 * Vincula o estudante e o preceptor ao atendimento (US-11, RN10), sem trocar o estado.
 * O estudante exige um preceptor do Cadastro; sem estudante, o vínculo é removido.
 *
 * [VALIDAR COM CLÍNICA] O estudante é guardado pelo nome enquanto o Cadastro não expõe
 * estudantes. Um preceptor pode supervisionar atendimentos simultâneos (não há trava).
 */
@Injectable()
export class VinculoService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CADASTRO_PROVIDER_TOKEN) private readonly cadastro: CadastroProvider,
  ) {}

  async vincular(agendamentoId: string, dados: { estudante?: string | null; preceptorId?: string | null }): Promise<AgendamentoDto> {
    const agendamento = await this.prisma.agendamento.findUnique({
      where: { id: agendamentoId },
      select: { status: true },
    });
    if (!agendamento) {
      throw new NotFoundException('Agendamento não encontrado.');
    }
    if (!STATUS_QUE_ACEITAM_VINCULO.includes(agendamento.status)) {
      throw new ConflictException({ message: MENSAGEM_VINCULO_NAO_PERMITIDO, code: CODIGO_VINCULO_NAO_PERMITIDO });
    }

    const estudante = dados.estudante?.trim() || null;
    const preceptorId = estudante ? (dados.preceptorId ?? null) : null;
    if (estudante && !preceptorId) {
      throw erroDeCampo('preceptorId', MENSAGEM_SEM_PRECEPTOR);
    }
    if (preceptorId && !(await this.cadastro.obterProfissional(preceptorId))) {
      throw erroDeCampo('preceptorId', 'Preceptor não encontrado no Cadastro.');
    }

    // Trava otimista: só grava se o estado ainda permite (ninguém encerrou o atendimento no meio).
    const resultado = await this.prisma.agendamento.updateMany({
      where: { id: agendamentoId, status: { in: STATUS_QUE_ACEITAM_VINCULO } },
      data: { estudante, preceptorId },
    });
    if (resultado.count === 0) {
      throw new ConflictException({ message: MENSAGEM_ALTERADO_POR_OUTRA_OPERACAO, code: CODIGO_ALTERADO_POR_OUTRA_OPERACAO });
    }

    const atualizado = await this.prisma.agendamento.findUniqueOrThrow({ where: { id: agendamentoId }, include: INCLUDE_DETALHE });
    return paraAgendamentoDto(atualizado);
  }
}

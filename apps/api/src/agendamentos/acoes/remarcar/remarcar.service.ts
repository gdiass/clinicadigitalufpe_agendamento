import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { horaEmRecife } from '../../../disponibilidades/horario';
import { PrismaService } from '../../../prisma/prisma.service';
import { paraAgendamentoDto } from '../../agendamento-detalhe';
import {
  CODIGO_ALTERADO_POR_OUTRA_OPERACAO,
  MENSAGEM_ALTERADO_POR_OUTRA_OPERACAO,
} from '../../agendamento-estado.service';
import { AgendamentoDto } from '../../agendamento.dto';
import { CriarAgendamentoService } from '../../criacao/criar-agendamento.service';

export const CODIGO_REMARCACAO_NAO_PERMITIDA = 'REMARCACAO_NAO_PERMITIDA';
export const MENSAGEM_MESMO_HORARIO = 'Escolha um horário diferente do atual.';

const FORMATO_DATA_RECIFE = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Recife',
});

const MENSAGENS_DE_BLOQUEIO: Partial<Record<StatusAgendamento, string>> = {
  [StatusAgendamento.CANCELADO]: 'Agendamento cancelado não pode ser remarcado. Faça um novo agendamento.',
  [StatusAgendamento.REMARCADO]: 'Este agendamento já foi remarcado. Use o novo agendamento.',
  [StatusAgendamento.FALTOU]: 'Agendamento com falta registrada não pode ser remarcado. Faça um novo agendamento.',
};

/** Só AGENDADO e CONFIRMADO podem ser remarcados (RN07, RN08); null quando pode. */
export function bloqueioDaRemarcacao(status: StatusAgendamento): ConflictException | null {
  if (status === StatusAgendamento.AGENDADO || status === StatusAgendamento.CONFIRMADO) return null;
  return new ConflictException({
    message: MENSAGENS_DE_BLOQUEIO[status] ?? 'Paciente já chegou: o agendamento não pode mais ser remarcado.',
    code: CODIGO_REMARCACAO_NAO_PERMITIDA,
  });
}

/** "06/10/2026 às 09:00", no fuso da clínica. */
export function dataHoraEmRecife(instante: Date): string {
  return `${FORMATO_DATA_RECIFE.format(instante)} às ${horaEmRecife(instante)}`;
}

/**
 * Remarca o agendamento (US-09, RN07): cria um novo agendamento AGENDADO no novo slot, ligado ao
 * original por `agendamentoOrigemId`, e passa o original para REMARCADO com o motivo no histórico.
 *
 * Tudo numa transação: o novo horário segue as regras da US-03 (livre, futuro, sem conflito do
 * paciente, modalidade e sala remota). Se ele não estiver livre, ou se o original mudar no meio
 * do caminho, nada é gravado e o original continua como estava.
 */
@Injectable()
export class RemarcarAgendamentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly criacao: CriarAgendamentoService,
  ) {}

  async remarcar(
    agendamentoId: string,
    responsavelId: string,
    dados: { slotId: string; motivo: string; modalidade?: AgendamentoDto['modalidade'] },
  ): Promise<AgendamentoDto> {
    const original = await this.prisma.agendamento.findUnique({ where: { id: agendamentoId } });
    if (!original) {
      throw new NotFoundException('Agendamento não encontrado.');
    }

    const erro = bloqueioDaRemarcacao(original.status);
    if (erro) throw erro;

    if (original.slotId === dados.slotId) {
      throw new BadRequestException({ message: MENSAGEM_MESMO_HORARIO, errors: { slotId: [MENSAGEM_MESMO_HORARIO] } });
    }

    const slot = await this.criacao.slotParaMarcar(dados.slotId, dados.modalidade);
    const motivo = dados.motivo.trim();

    const novo = await this.criacao.emTransacaoDeReserva(slot, async (tx) => {
      const criado = await this.criacao.reservar(
        tx,
        slot,
        {
          pacienteId: original.pacienteId,
          tipoAtendimento: original.tipoAtendimento,
          motivo: original.motivo,
          origemDemanda: original.origemDemanda,
          responsavelId,
          agendamentoOrigemId: original.id,
          observacaoDoHistorico: `Remarcado de ${dataHoraEmRecife(original.inicio)}. Motivo: ${motivo}`,
        },
        original.id,
      );

      // Trava otimista: se o original mudou desde a leitura (cancelado, já remarcado…), desfaz tudo.
      const atualizacao = await tx.agendamento.updateMany({
        where: { id: original.id, status: original.status },
        data: { status: StatusAgendamento.REMARCADO },
      });
      if (atualizacao.count === 0) {
        throw new ConflictException({
          message: MENSAGEM_ALTERADO_POR_OUTRA_OPERACAO,
          code: CODIGO_ALTERADO_POR_OUTRA_OPERACAO,
        });
      }

      await tx.historicoStatus.create({
        data: {
          agendamentoId: original.id,
          statusAnterior: original.status,
          statusNovo: StatusAgendamento.REMARCADO,
          em: new Date(),
          responsavelId,
          observacao: `Remarcado para ${dataHoraEmRecife(criado.inicio)}. Motivo: ${motivo}`,
        },
      });
      return criado;
    });

    return paraAgendamentoDto(novo);
  }
}

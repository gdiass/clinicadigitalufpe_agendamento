import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export const TAMANHO_MAXIMO_MOTIVO_CANCELAMENTO = 500;

/**
 * Origem do cancelamento (US-08, decisão do time):
 * - PACIENTE: o próprio paciente pediu o cancelamento.
 * - RECEPCAO: o paciente não cancelou, mas a recepção confirmou com ele que não vai comparecer.
 * O cancelamento feito pelo próprio paciente, sem passar pela recepção (portal, link no e-mail),
 * fica para um canal futuro e deve usar PACIENTE.
 */
export enum SolicitanteCancelamento {
  PACIENTE = 'PACIENTE',
  RECEPCAO = 'RECEPCAO',
}

/**
 * Corpo de POST /agendamentos/:id/cancelamento.
 * Motivo e solicitante são obrigatórios, mas a obrigatoriedade é conferida no service, para que
 * a resposta traga no `detail` a frase da US-08 ("Informe o motivo do cancelamento."), e não a
 * mensagem genérica de validação. Aqui ficam só tipo, tamanho e valores aceitos.
 */
export class CancelarAgendamentoDto {
  @ApiProperty({
    description: 'Motivo do cancelamento',
    example: 'Paciente com viagem',
    maxLength: TAMANHO_MAXIMO_MOTIVO_CANCELAMENTO,
  })
  @IsOptional()
  @IsString({ message: 'motivo deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_MOTIVO_CANCELAMENTO, {
    message: `motivo deve ter no máximo ${TAMANHO_MAXIMO_MOTIVO_CANCELAMENTO} caracteres.`,
  })
  motivo?: string;

  @ApiProperty({
    description:
      'Origem do cancelamento: PACIENTE (o paciente pediu) ou RECEPCAO (a recepção confirmou com o paciente que ele não vai comparecer)',
    enum: SolicitanteCancelamento,
    enumName: 'SolicitanteCancelamento',
    example: SolicitanteCancelamento.PACIENTE,
  })
  @IsOptional()
  @IsEnum(SolicitanteCancelamento, { message: 'solicitante deve ser PACIENTE ou RECEPCAO.' })
  solicitante?: SolicitanteCancelamento;
}

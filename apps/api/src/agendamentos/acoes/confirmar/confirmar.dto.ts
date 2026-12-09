import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CanalConfirmacao } from '@prisma/client';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export const TAMANHO_MAXIMO_OBSERVACAO_CONFIRMACAO = 500;

/** Corpo de POST /agendamentos/:id/confirmacao (US-04). */
export class ConfirmarAgendamentoDto {
  @ApiProperty({
    description: 'Canal pelo qual o paciente confirmou presença',
    enum: CanalConfirmacao,
    enumName: 'CanalConfirmacao',
    example: CanalConfirmacao.TELEFONE,
  })
  @IsEnum(CanalConfirmacao, {
    message: `canal deve ser um de: ${Object.values(CanalConfirmacao).join(', ')}.`,
  })
  canal!: CanalConfirmacao;

  @ApiPropertyOptional({
    description: 'Observação da confirmação (ex.: falou com a filha). Fica no histórico.',
    maxLength: TAMANHO_MAXIMO_OBSERVACAO_CONFIRMACAO,
  })
  @IsOptional()
  @IsString({ message: 'observacao deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_OBSERVACAO_CONFIRMACAO, {
    message: `observacao deve ter no máximo ${TAMANHO_MAXIMO_OBSERVACAO_CONFIRMACAO} caracteres.`,
  })
  observacao?: string;
}

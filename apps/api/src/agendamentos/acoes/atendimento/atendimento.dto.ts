import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export const TAMANHO_MAXIMO_OBSERVACAO_ATENDIMENTO = 500;

/** Corpo opcional de POST /agendamentos/:id/atendimento/inicio e /fim (US-06). */
export class AcaoDeAtendimentoDto {
  @ApiPropertyOptional({
    description: 'Observação gravada no histórico junto com a troca de estado',
    example: 'Atendimento sem intercorrências',
    maxLength: TAMANHO_MAXIMO_OBSERVACAO_ATENDIMENTO,
  })
  @IsOptional()
  @IsString({ message: 'observacao deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_OBSERVACAO_ATENDIMENTO, {
    message: `observacao deve ter no máximo ${TAMANHO_MAXIMO_OBSERVACAO_ATENDIMENTO} caracteres.`,
  })
  observacao?: string;
}

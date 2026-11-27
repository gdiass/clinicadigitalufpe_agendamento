import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export const TAMANHO_MAXIMO_OBSERVACAO = 500;

/** Corpo opcional de POST /agendamentos/:id/chegada (US-05). */
export class RegistrarChegadaDto {
  @ApiPropertyOptional({
    description: 'Observação gravada no histórico junto com a chegada',
    example: 'Chegou acompanhado',
    maxLength: TAMANHO_MAXIMO_OBSERVACAO,
  })
  @IsOptional()
  @IsString({ message: 'observacao deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_OBSERVACAO, {
    message: `observacao deve ter no máximo ${TAMANHO_MAXIMO_OBSERVACAO} caracteres.`,
  })
  observacao?: string;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export const TAMANHO_MAXIMO_MOTIVO_FALTA = 500;

/** Corpo opcional de POST /agendamentos/:id/falta (US-07). */
export class RegistrarFaltaDto {
  @ApiPropertyOptional({
    description: 'Motivo da ausência, quando conhecido. Fica registrado no histórico do agendamento.',
    example: 'Não informado',
    maxLength: TAMANHO_MAXIMO_MOTIVO_FALTA,
  })
  @IsOptional()
  @IsString({ message: 'motivo deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_MOTIVO_FALTA, {
    message: `motivo deve ter no máximo ${TAMANHO_MAXIMO_MOTIVO_FALTA} caracteres.`,
  })
  motivo?: string;
}

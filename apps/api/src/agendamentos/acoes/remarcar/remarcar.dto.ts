import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Modalidade } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export const TAMANHO_MAXIMO_MOTIVO_REMARCACAO = 500;

/** Corpo de POST /agendamentos/:id/remarcacao (US-09). */
export class RemarcarAgendamentoDto {
  @ApiProperty({ description: 'Novo slot livre (mesmas regras da US-03)', example: '3f0c2a52-8a43-4f61-9a8b-0d3b1f9b2c11' })
  @IsUUID('all', { message: 'slotId deve ser um UUID.' })
  slotId!: string;

  @ApiProperty({
    description: 'Motivo da remarcação. Fica no histórico do agendamento original.',
    example: 'Solicitação do paciente',
    maxLength: TAMANHO_MAXIMO_MOTIVO_REMARCACAO,
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'motivo é obrigatório: informe por que o agendamento foi remarcado.' })
  @IsNotEmpty({ message: 'motivo é obrigatório: informe por que o agendamento foi remarcado.' })
  @MaxLength(TAMANHO_MAXIMO_MOTIVO_REMARCACAO, {
    message: `motivo deve ter no máximo ${TAMANHO_MAXIMO_MOTIVO_REMARCACAO} caracteres.`,
  })
  motivo!: string;

  @ApiPropertyOptional({
    description: 'Modalidade pedida; precisa ser a que o novo horário oferece (US-10).',
    enum: Modalidade,
    enumName: 'Modalidade',
  })
  @IsOptional()
  @IsEnum(Modalidade, { message: `modalidade deve ser um de: ${Object.values(Modalidade).join(', ')}.` })
  modalidade?: Modalidade;
}

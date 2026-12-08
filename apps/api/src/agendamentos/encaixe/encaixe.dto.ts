import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TipoAtendimento } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

const TAMANHO_MAXIMO_TEXTO = 500;
export const DURACAO_PADRAO_ENCAIXE_MIN = 30;

function texto({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Corpo do POST /agendamentos/encaixes (US-13, tela T10). */
export class CriarEncaixeDto {
  @ApiProperty({ description: 'Profissional em cuja agenda do dia o paciente é encaixado' })
  @IsUUID('all', { message: 'profissionalId deve ser um UUID.' })
  profissionalId!: string;

  @ApiProperty({ description: 'Paciente encaixado (id do Cadastro)', example: '00000000-0000-4000-a000-000000000020' })
  @IsUUID('all', { message: 'pacienteId deve ser um UUID.' })
  pacienteId!: string;

  @ApiProperty({ description: 'Dia do encaixe, no calendário de Recife (AAAA-MM-DD)', example: '2026-10-06' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'data deve estar no formato AAAA-MM-DD.' })
  data!: string;

  @ApiProperty({ description: 'Hora de início em Recife (HH:mm)', example: '10:30' })
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'hora deve estar no formato HH:mm.' })
  hora!: string;

  @ApiPropertyOptional({
    description: `Duração em minutos (padrão ${DURACAO_PADRAO_ENCAIXE_MIN})`,
    minimum: 5,
    maximum: 240,
    default: DURACAO_PADRAO_ENCAIXE_MIN,
  })
  @IsOptional()
  @IsInt({ message: 'duracaoMin deve ser um número inteiro.' })
  @Min(5, { message: 'duracaoMin deve ser de pelo menos 5 minutos.' })
  @Max(240, { message: 'duracaoMin deve ser de no máximo 240 minutos.' })
  duracaoMin?: number;

  @ApiPropertyOptional({
    description: 'Serviço; sem ele, vale o serviço da agenda do profissional no dia (obrigatório se houver mais de um)',
  })
  @IsOptional()
  @IsUUID('all', { message: 'servicoId deve ser um UUID.' })
  servicoId?: string;

  @ApiProperty({ description: 'Tipo do atendimento', enum: TipoAtendimento, enumName: 'TipoAtendimento' })
  @IsEnum(TipoAtendimento, { message: `tipoAtendimento deve ser um de: ${Object.values(TipoAtendimento).join(', ')}.` })
  tipoAtendimento!: TipoAtendimento;

  @ApiProperty({
    description: 'Quem autorizou o encaixe (ex.: o próprio profissional). [VALIDAR COM CLÍNICA] quem pode autorizar',
    example: 'Dra. Ana Lima',
    maxLength: 120,
  })
  @Transform(texto)
  @IsString({ message: 'autorizadoPor Informe quem autorizou o encaixe' })
  @IsNotEmpty({ message: 'autorizadoPor Informe quem autorizou o encaixe' })
  @MaxLength(120, { message: 'autorizadoPor deve ter no máximo 120 caracteres.' })
  autorizadoPor!: string;

  @ApiProperty({ description: 'Motivo do encaixe (por que não pode esperar a próxima vaga)', maxLength: TAMANHO_MAXIMO_TEXTO })
  @Transform(texto)
  @IsString({ message: 'motivo Informe o motivo do encaixe' })
  @IsNotEmpty({ message: 'motivo Informe o motivo do encaixe' })
  @MaxLength(TAMANHO_MAXIMO_TEXTO, { message: `motivo deve ter no máximo ${TAMANHO_MAXIMO_TEXTO} caracteres.` })
  motivo!: string;
}

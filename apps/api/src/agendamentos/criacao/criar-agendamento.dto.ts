import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Modalidade, StatusAgendamento, TipoAtendimento } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ProblemDetailsDto } from '../../common/dto/problem-details.dto';
import { ReferenciaCadastroDto } from '../agendamento.dto';

const TAMANHO_MAXIMO_TEXTO = 500;

/** Tira espaços das pontas e troca texto vazio por undefined, para o campo opcional virar null no banco. */
function textoOpcional({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') return value;
  const texto = value.trim();
  return texto === '' ? undefined : texto;
}

/**
 * Corpo do POST /agendamentos: o slot escolhido define profissional, serviço, clínica e horário.
 * A modalidade também vem da disponibilidade do slot; quando a tela manda `modalidade`, a API
 * confere que o horário oferece essa modalidade (US-10).
 */
export class CriarAgendamentoDto {
  @ApiProperty({ description: 'Slot livre escolhido na agenda', example: '3f0c2a52-8a43-4f61-9a8b-0d3b1f9b2c11' })
  @IsUUID('all', { message: 'slotId deve ser um UUID.' })
  slotId!: string;

  @ApiProperty({ description: 'Paciente atendido (id do Cadastro)', example: '00000000-0000-4000-a000-000000000020' })
  @IsUUID('all', { message: 'pacienteId deve ser um UUID.' })
  pacienteId!: string;

  @ApiProperty({ description: 'Tipo do atendimento', enum: TipoAtendimento, enumName: 'TipoAtendimento', example: TipoAtendimento.AVALIACAO })
  @IsEnum(TipoAtendimento, { message: `tipoAtendimento deve ser um de: ${Object.values(TipoAtendimento).join(', ')}.` })
  tipoAtendimento!: TipoAtendimento;

  @ApiPropertyOptional({
    description:
      'Modalidade pedida (US-10). Precisa ser a que a disponibilidade do slot oferece; ' +
      'sem o campo, vale a modalidade da disponibilidade.',
    enum: Modalidade,
    enumName: 'Modalidade',
    example: Modalidade.REMOTO,
  })
  @IsOptional()
  @IsEnum(Modalidade, { message: `modalidade deve ser um de: ${Object.values(Modalidade).join(', ')}.` })
  modalidade?: Modalidade;

  @ApiPropertyOptional({ description: 'Motivo do atendimento', maxLength: TAMANHO_MAXIMO_TEXTO })
  @IsOptional()
  @Transform(textoOpcional)
  @IsString({ message: 'motivo deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_TEXTO, { message: `motivo deve ter no máximo ${TAMANHO_MAXIMO_TEXTO} caracteres.` })
  motivo?: string;

  @ApiPropertyOptional({ description: 'Origem da demanda (ex.: encaminhamento da UBS)', maxLength: TAMANHO_MAXIMO_TEXTO })
  @IsOptional()
  @Transform(textoOpcional)
  @IsString({ message: 'origemDemanda deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_TEXTO, { message: `origemDemanda deve ter no máximo ${TAMANHO_MAXIMO_TEXTO} caracteres.` })
  origemDemanda?: string;
}

/** Horário livre sugerido quando o escolhido já foi ocupado. */
export class HorarioLivreSugeridoDto {
  @ApiProperty({ description: 'Slot livre' })
  slotId!: string;

  @ApiProperty({ description: 'Início do slot (ISO 8601)', example: '2026-10-06T12:30:00.000Z' })
  inicio!: string;

  @ApiProperty({ description: 'Fim do slot (ISO 8601)', example: '2026-10-06T13:00:00.000Z' })
  fim!: string;
}

/** Agendamento do paciente que já ocupa o horário pedido. */
export class AgendamentoConflitanteDto {
  @ApiProperty({ description: 'Identificador do agendamento existente' })
  id!: string;

  @ApiProperty({ description: 'Estado do agendamento existente', enum: StatusAgendamento, enumName: 'StatusAgendamento' })
  status!: StatusAgendamento;

  @ApiProperty({ description: 'Início marcado (ISO 8601)' })
  inicio!: string;

  @ApiProperty({ description: 'Fim marcado (ISO 8601)' })
  fim!: string;

  @ApiProperty({ description: 'Profissional do agendamento existente', type: ReferenciaCadastroDto })
  profissional!: ReferenciaCadastroDto;
}

/**
 * Resposta 409 do POST /agendamentos. `code` diz qual conflito aconteceu:
 * HORARIO_INDISPONIVEL traz `proximosHorariosLivres`; CONFLITO_PACIENTE traz `agendamentoConflitante`.
 */
export class ConflitoAoAgendarProblemDto extends ProblemDetailsDto {
  @ApiPropertyOptional({
    description: 'Até 3 slots livres seguintes do mesmo profissional e serviço (code HORARIO_INDISPONIVEL)',
    type: [HorarioLivreSugeridoDto],
  })
  proximosHorariosLivres?: HorarioLivreSugeridoDto[];

  @ApiPropertyOptional({
    description: 'Agendamento do paciente que se sobrepõe ao horário pedido (code CONFLITO_PACIENTE)',
    type: AgendamentoConflitanteDto,
  })
  agendamentoConflitante?: AgendamentoConflitanteDto;
}

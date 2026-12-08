import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../common/dto/problem-details.dto';
import { CurrentUser } from '../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../agendamento.dto';
import { ConflitoAoAgendarProblemDto } from '../criacao/criar-agendamento.dto';
import { CriarEncaixeDto } from './encaixe.dto';
import { EncaixeService } from './encaixe.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class EncaixeController {
  constructor(private readonly encaixeService: EncaixeService) {}

  @Post('encaixes')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Encaixar paciente na agenda do dia (US-13)',
    description:
      'Cria um agendamento AGENDADO marcado como encaixe, fora dos slots livres, na agenda do dia do ' +
      'profissional, com quem autorizou registrado. Respeita o limite de encaixes por turno, se configurado ' +
      '(ENCAIXE_LIMITE_POR_TURNO), e o paciente não pode ter outro agendamento no mesmo horário.',
  })
  @ApiResponse({ status: 201, description: 'Encaixe criado', type: AgendamentoDto })
  @ApiResponse({
    status: 400,
    description: 'Campos inválidos (ex.: "Informe quem autorizou o encaixe" em errors.autorizadoPor)',
    type: ProblemDetailsDto,
  })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({
    status: 409,
    description:
      'LIMITE_ENCAIXES_TURNO ("Limite de encaixes do turno atingido"), CONFLITO_PACIENTE, ' +
      'PROFISSIONAL_SEM_AGENDA_NO_DIA ou DIA_JA_PASSOU.',
    type: ConflitoAoAgendarProblemDto,
  })
  async criar(@Body() dto: CriarEncaixeDto, @CurrentUser() usuario: ShellUser): Promise<AgendamentoDto> {
    return this.encaixeService.criar(dto, usuario.id);
  }
}

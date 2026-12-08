import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/dto/problem-details.dto';
import { CurrentUser } from '../../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../../agendamento.dto';
import { ConflitoAoAgendarProblemDto } from '../../criacao/criar-agendamento.dto';
import { RemarcarAgendamentoDto } from './remarcar.dto';
import { RemarcarAgendamentoService } from './remarcar.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class RemarcarAgendamentoController {
  constructor(private readonly remarcarService: RemarcarAgendamentoService) {}

  @Post(':id/remarcacao')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Remarcar agendamento (US-09)',
    description:
      'Cria um novo agendamento AGENDADO no slot escolhido (mesmas regras do POST /agendamentos), ligado ao ' +
      'original por agendamentoOrigemId, e passa o original para REMARCADO com o motivo no histórico. ' +
      'Responde com o novo agendamento. Se o novo horário não estiver livre, nada muda.',
  })
  @ApiResponse({ status: 201, description: 'Novo agendamento criado; o original ficou REMARCADO', type: AgendamentoDto })
  @ApiResponse({
    status: 400,
    description: 'Motivo ausente, slot inexistente, o mesmo horário atual ou modalidade que o horário não oferece',
    type: ProblemDetailsDto,
  })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 404, description: 'Agendamento não encontrado', type: ProblemDetailsDto })
  @ApiResponse({
    status: 409,
    description:
      'HORARIO_INDISPONIVEL (com proximosHorariosLivres), CONFLITO_PACIENTE, HORARIO_JA_PASSOU, ' +
      'REMARCACAO_NAO_PERMITIDA (só AGENDADO e CONFIRMADO) ou AGENDAMENTO_ALTERADO_POR_OUTRA_OPERACAO.',
    type: ConflitoAoAgendarProblemDto,
  })
  async remarcar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RemarcarAgendamentoDto,
    @CurrentUser() usuario: ShellUser,
  ): Promise<AgendamentoDto> {
    return this.remarcarService.remarcar(id, usuario.id, dto);
  }
}

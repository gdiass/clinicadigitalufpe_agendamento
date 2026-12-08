import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/dto/problem-details.dto';
import { CurrentUser } from '../../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../../agendamento.dto';
import { ConfirmarAgendamentoDto } from './confirmar.dto';
import { ConfirmarAgendamentoService } from './confirmar.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class ConfirmarAgendamentoController {
  constructor(private readonly confirmarService: ConfirmarAgendamentoService) {}

  @Post(':id/confirmacao')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Confirmar agendamento (US-04)',
    description:
      'Registra que o paciente confirmou presença: passa de AGENDADO para CONFIRMADO, grava data/hora ' +
      'e canal da confirmação e registra a troca no histórico, com o usuário do Shell como responsável.',
  })
  @ApiResponse({ status: 200, description: 'Confirmação registrada', type: AgendamentoDto })
  @ApiResponse({ status: 400, description: 'Id, canal ou observação inválidos', type: ProblemDetailsDto })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 404, description: 'Agendamento não encontrado', type: ProblemDetailsDto })
  @ApiResponse({
    status: 409,
    description:
      'CONFIRMACAO_NAO_PERMITIDA: só AGENDADO pode ser confirmado ' +
      '(ex.: "Agendamento cancelado não pode ser confirmado.").',
    type: ProblemDetailsDto,
  })
  async confirmar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmarAgendamentoDto,
    @CurrentUser() usuario: ShellUser,
  ): Promise<AgendamentoDto> {
    return this.confirmarService.confirmar(id, usuario.id, dto.canal, dto.observacao);
  }
}

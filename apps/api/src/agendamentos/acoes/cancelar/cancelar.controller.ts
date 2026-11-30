import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/dto/problem-details.dto';
import { CurrentUser } from '../../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../../agendamento.dto';
import { CancelarAgendamentoDto } from './cancelar.dto';
import { CancelarAgendamentoService } from './cancelar.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class CancelarAgendamentoController {
  constructor(private readonly cancelarService: CancelarAgendamentoService) {}

  @Post(':id/cancelamento')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancelar agendamento (US-08)',
    description:
      'Passa o agendamento para CANCELADO, grava data, motivo e o usuário do Shell que cancelou, e ' +
      'registra no histórico a origem (o paciente pediu, ou a recepção confirmou com ele) e o motivo. O horário volta a ficar livre; o registro não é apagado. ' +
      'Só vale a partir de AGENDADO ou CONFIRMADO.',
  })
  @ApiResponse({ status: 200, description: 'Agendamento cancelado', type: AgendamentoDto })
  @ApiResponse({
    status: 400,
    description: 'Id inválido, motivo ausente ("Informe o motivo do cancelamento."), solicitante ausente ou inválido',
    type: ProblemDetailsDto,
  })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 404, description: 'Agendamento não encontrado', type: ProblemDetailsDto })
  @ApiResponse({
    status: 409,
    description:
      'CANCELAMENTO_NAO_PERMITIDO: realizado, em atendimento, paciente já chegou, já cancelado, falta ou remarcado.',
    type: ProblemDetailsDto,
  })
  async cancelar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelarAgendamentoDto,
    @CurrentUser() usuario: ShellUser,
  ): Promise<AgendamentoDto> {
    return this.cancelarService.cancelar(id, usuario.id, dto ?? {});
  }
}

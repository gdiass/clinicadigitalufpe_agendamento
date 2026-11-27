import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/dto/problem-details.dto';
import { CurrentUser } from '../../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../../agendamento.dto';
import { RegistrarFaltaDto } from './registrar-falta.dto';
import { RegistrarFaltaService } from './registrar-falta.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class RegistrarFaltaController {
  constructor(private readonly registrarFaltaService: RegistrarFaltaService) {}

  @Post(':id/falta')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Registrar ausência do paciente (US-07)',
    description:
      'Passa o agendamento para FALTOU e registra a troca no histórico, com o motivo (opcional) como ' +
      'observação e o usuário do Shell como responsável. Só vale a partir de AGENDADO ou CONFIRMADO ' +
      '(sem chegada) e depois do horário marcado.',
  })
  @ApiResponse({ status: 200, description: 'Falta registrada', type: AgendamentoDto })
  @ApiResponse({ status: 400, description: 'Id inválido ou motivo inválido', type: ProblemDetailsDto })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 404, description: 'Agendamento não encontrado', type: ProblemDetailsDto })
  @ApiResponse({
    status: 409,
    description:
      'CHEGADA_JA_REGISTRADA: o paciente já chegou. ANTES_DO_HORARIO: o horário marcado ainda não passou. ' +
      'FALTA_NAO_PERMITIDA: falta já registrada, agendamento cancelado ou remarcado.',
    type: ProblemDetailsDto,
  })
  async registrar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegistrarFaltaDto,
    @CurrentUser() usuario: ShellUser,
  ): Promise<AgendamentoDto> {
    return this.registrarFaltaService.registrar(id, usuario.id, dto?.motivo);
  }
}

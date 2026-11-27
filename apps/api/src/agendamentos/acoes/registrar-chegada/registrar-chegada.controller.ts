import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/dto/problem-details.dto';
import { CurrentUser } from '../../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../../agendamento.dto';
import { RegistrarChegadaDto } from './registrar-chegada.dto';
import { RegistrarChegadaService } from './registrar-chegada.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class RegistrarChegadaController {
  constructor(private readonly registrarChegadaService: RegistrarChegadaService) {}

  @Post(':id/chegada')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Registrar chegada do paciente (US-05)',
    description:
      'Passa o agendamento para CHEGOU com a hora da chegada (agora) e registra a troca no histórico, ' +
      'com o usuário do Shell como responsável. Só vale no dia do agendamento (America/Recife) ' +
      'e a partir de AGENDADO ou CONFIRMADO.',
  })
  @ApiResponse({ status: 200, description: 'Chegada registrada', type: AgendamentoDto })
  @ApiResponse({ status: 400, description: 'Id inválido ou observação inválida', type: ProblemDetailsDto })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 404, description: 'Agendamento não encontrado', type: ProblemDetailsDto })
  @ApiResponse({
    status: 409,
    description:
      'AGENDAMENTO_NAO_E_HOJE: o agendamento é de outro dia. ' +
      'CHEGADA_NAO_PERMITIDA: o estado atual não aceita chegada (CANCELADO, FALTOU, REMARCADO ou chegada já registrada).',
    type: ProblemDetailsDto,
  })
  async registrar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegistrarChegadaDto,
    @CurrentUser() usuario: ShellUser,
  ): Promise<AgendamentoDto> {
    return this.registrarChegadaService.registrar(id, usuario.id, dto?.observacao);
  }
}

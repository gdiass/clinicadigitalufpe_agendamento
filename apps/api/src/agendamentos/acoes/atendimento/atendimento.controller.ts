import { applyDecorators, Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/dto/problem-details.dto';
import { CurrentUser } from '../../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../../agendamento.dto';
import { AcaoDeAtendimentoDto } from './atendimento.dto';
import { AtendimentoService } from './atendimento.service';

function comRespostasComuns() {
  return applyDecorators(
    ApiResponse({ status: 400, description: 'Id inválido ou observação inválida', type: ProblemDetailsDto }),
    ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto }),
    ApiResponse({ status: 404, description: 'Agendamento não encontrado', type: ProblemDetailsDto }),
  );
}

@ApiTags('agendamentos')
@Controller('agendamentos')
export class AtendimentoController {
  constructor(private readonly atendimentoService: AtendimentoService) {}

  @Post(':id/atendimento/inicio')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Iniciar atendimento (US-06)',
    description:
      'Passa o agendamento de CHEGOU para EM_ATENDIMENTO, grava o início do atendimento (agora) ' +
      'e registra a troca no histórico, com o usuário do Shell como responsável.',
  })
  @ApiResponse({ status: 200, description: 'Atendimento iniciado', type: AgendamentoDto })
  @comRespostasComuns()
  @ApiResponse({
    status: 409,
    description:
      'CHEGADA_NAO_REGISTRADA: o paciente ainda não chegou. ' +
      'ATENDIMENTO_NAO_PERMITIDO: já iniciado, já encerrado, cancelado, falta ou remarcado.',
    type: ProblemDetailsDto,
  })
  async iniciar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcaoDeAtendimentoDto,
    @CurrentUser() usuario: ShellUser,
  ): Promise<AgendamentoDto> {
    return this.atendimentoService.iniciar(id, usuario.id, dto?.observacao);
  }

  @Post(':id/atendimento/fim')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Encerrar atendimento (US-06)',
    description:
      'Passa o agendamento de EM_ATENDIMENTO para REALIZADO, grava o fim do atendimento (agora) ' +
      'e registra a troca no histórico, com o usuário do Shell como responsável.',
  })
  @ApiResponse({ status: 200, description: 'Atendimento encerrado', type: AgendamentoDto })
  @comRespostasComuns()
  @ApiResponse({
    status: 409,
    description:
      'ATENDIMENTO_NAO_INICIADO: o atendimento ainda não foi iniciado. ' +
      'ATENDIMENTO_NAO_PERMITIDO: já encerrado, cancelado, falta ou remarcado.',
    type: ProblemDetailsDto,
  })
  async encerrar(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcaoDeAtendimentoDto,
    @CurrentUser() usuario: ShellUser,
  ): Promise<AgendamentoDto> {
    return this.atendimentoService.encerrar(id, usuario.id, dto?.observacao);
  }
}

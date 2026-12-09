import { Body, Controller, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../../common/dto/problem-details.dto';
import { AgendamentoDto } from '../../agendamento.dto';
import { VincularEstudanteDto } from './vinculo.dto';
import { VinculoService } from './vinculo.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class VinculoController {
  constructor(private readonly vinculoService: VinculoService) {}

  @Put(':id/vinculo')
  @ApiOperation({
    summary: 'Vincular estudante e preceptor ao atendimento (US-11)',
    description:
      'Registra o estudante que participa do atendimento e o preceptor responsável, sem trocar o estado. ' +
      'Estudante exige preceptor ("É necessário um preceptor responsável"). Sem estudante, o vínculo é ' +
      'removido. Só antes ou no início do atendimento (AGENDADO, CONFIRMADO, CHEGOU, EM_ATENDIMENTO).',
  })
  @ApiResponse({ status: 200, description: 'Vínculo registrado', type: AgendamentoDto })
  @ApiResponse({ status: 400, description: 'Sem preceptor, preceptor fora do Cadastro ou campos inválidos', type: ProblemDetailsDto })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 404, description: 'Agendamento não encontrado', type: ProblemDetailsDto })
  @ApiResponse({ status: 409, description: 'VINCULO_NAO_PERMITIDO: atendimento já encerrado, cancelado, remarcado ou com falta', type: ProblemDetailsDto })
  async vincular(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VincularEstudanteDto): Promise<AgendamentoDto> {
    return this.vinculoService.vincular(id, dto);
  }
}

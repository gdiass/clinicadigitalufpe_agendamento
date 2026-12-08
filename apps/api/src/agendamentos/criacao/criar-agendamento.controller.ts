import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../../common/dto/problem-details.dto';
import { CurrentUser } from '../../shell-auth/shell-auth.decorators';
import type { ShellUser } from '../../shell-auth/shell-auth.types';
import { AgendamentoDto } from '../agendamento.dto';
import { ConflitoAoAgendarProblemDto, CriarAgendamentoDto } from './criar-agendamento.dto';
import { CriarAgendamentoService } from './criar-agendamento.service';

@ApiTags('agendamentos')
@Controller('agendamentos')
export class CriarAgendamentoController {
  constructor(private readonly criarAgendamentoService: CriarAgendamentoService) {}

  @Post()
  @ApiOperation({
    summary: 'Agendar atendimento em horário livre (US-03, US-10)',
    description:
      'Marca o paciente no slot escolhido. Profissional, serviço, clínica, modalidade e horário vêm do slot. ' +
      'Se o corpo trouxer modalidade, ela precisa ser a que o horário oferece. No REMOTO, o Telessaúde cria a ' +
      'sala virtual e o link sai em salaVirtual. O agendamento nasce AGENDADO, com o usuário do Shell como ' +
      'responsável no histórico.',
  })
  @ApiResponse({ status: 201, description: 'Agendamento criado', type: AgendamentoDto })
  @ApiResponse({
    status: 400,
    description: 'Dados inválidos, slot inexistente, paciente fora do Cadastro ou modalidade que o horário não oferece',
    type: ProblemDetailsDto,
  })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({
    status: 409,
    description:
      'HORARIO_INDISPONIVEL: o slot já tem agendamento ativo (traz os próximos horários livres). ' +
      'CONFLITO_PACIENTE: o paciente já tem agendamento que se sobrepõe ao horário (traz o agendamento existente). ' +
      'HORARIO_JA_PASSOU: o horário escolhido já começou.',
    type: ConflitoAoAgendarProblemDto,
  })
  async criar(@Body() dto: CriarAgendamentoDto, @CurrentUser() usuario: ShellUser): Promise<AgendamentoDto> {
    return this.criarAgendamentoService.criar(dto, usuario.id);
  }
}

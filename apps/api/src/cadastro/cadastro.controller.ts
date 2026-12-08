import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ProblemDetailsDto } from '../common/dto/problem-details.dto';
import { BuscarPacientesQueryDto, CadastrarPacienteDto, ClinicaDto, PacienteDto, ProfissionalDto, ServicoDto } from './cadastro.dto';
import { CADASTRO_PROVIDER_TOKEN } from './cadastro.provider';
import type { CadastroProvider } from './cadastro.provider';

@ApiTags('cadastro')
@Controller('cadastro')
export class CadastroController {
  constructor(
    @Inject(CADASTRO_PROVIDER_TOKEN)
    private readonly cadastro: CadastroProvider,
  ) {}
  
  @Get('pacientes')
  @ApiOperation({
    summary: 'Pesquisar pacientes (US-02)',
    description: 'Busca pacientes no Cadastro por parte do nome ou pelo número do CNS. Devolve lista vazia quando ninguém combina. A Agenda não cria paciente.',
  })
  @ApiResponse({ status: 200, description: 'Pacientes encontrados (lista vazia se nenhum combina)', type: PacienteDto, isArray: true })
  @ApiResponse({ status: 400, description: 'Termo ausente ou curto demais', type: ProblemDetailsDto })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 501, description: 'Integração com o Cadastro ainda não implementada (CADASTRO_PROVIDER=http)', type: ProblemDetailsDto })
  async buscarPacientes(@Query() query: BuscarPacientesQueryDto): Promise<PacienteDto[]> {
    const termo = query.busca ?? query.termo;
    return termo ? this.cadastro.buscarPacientes(termo) : this.cadastro.listarPacientes();
  }

  @Post('pacientes')
  @HttpCode(201)
  @ApiOperation({
    summary: 'Cadastrar paciente',
    description:
      'Cadastro rápido de paciente pela recepção. No modo simulado (CADASTRO_PROVIDER=mock) o paciente ' +
      'fica em memória e some quando a API reinicia. [VALIDAR COM TIME 01] contrato do Cadastro real.',
  })
  @ApiResponse({ status: 201, description: 'Paciente cadastrado', type: PacienteDto })
  @ApiResponse({ status: 400, description: 'Dados inválidos', type: ProblemDetailsDto })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 501, description: 'Integração com o Cadastro ainda não implementada (CADASTRO_PROVIDER=http)', type: ProblemDetailsDto })
  async cadastrarPaciente(@Body() dto: CadastrarPacienteDto): Promise<PacienteDto> {
    return this.cadastro.cadastrarPaciente(dto);
  }

  @Get('profissionais')
  @ApiOperation({
    summary: 'Listar profissionais',
    description: 'Lista os profissionais do Cadastro, usada nos filtros das telas da Agenda.',
  })
  @ApiResponse({ status: 200, description: 'Lista de profissionais', type: ProfissionalDto, isArray: true })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 501, description: 'Integração com o Cadastro ainda não implementada (CADASTRO_PROVIDER=http)', type: ProblemDetailsDto })
  async listarProfissionais(): Promise<ProfissionalDto[]> {
    return this.cadastro.listarProfissionais();
  }

  @Get('servicos')
  @ApiOperation({
    summary: 'Listar serviços',
    description: 'Lista os serviços do Cadastro, usada nos filtros das telas da Agenda.',
  })
  @ApiResponse({ status: 200, description: 'Lista de serviços', type: ServicoDto, isArray: true })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 501, description: 'Integração com o Cadastro ainda não implementada (CADASTRO_PROVIDER=http)', type: ProblemDetailsDto })
  async listarServicos(): Promise<ServicoDto[]> {
    return this.cadastro.listarServicos();
  }

  @Get('clinicas')
  @ApiOperation({
    summary: 'Listar clínicas',
    description: 'Lista as clínicas do Cadastro, usada nos filtros das telas da Agenda.',
  })
  @ApiResponse({ status: 200, description: 'Lista de clínicas', type: ClinicaDto, isArray: true })
  @ApiResponse({ status: 401, description: 'Não autenticado', type: ProblemDetailsDto })
  @ApiResponse({ status: 501, description: 'Integração com o Cadastro ainda não implementada (CADASTRO_PROVIDER=http)', type: ProblemDetailsDto })
  async listarClinicas(): Promise<ClinicaDto[]> {
    return this.cadastro.listarClinicas();
  }
}
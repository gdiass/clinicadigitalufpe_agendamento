import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class ClinicaDto {
  @ApiProperty({ description: 'Identificador da clínica (id do Cadastro)', example: '00000000-0000-4000-a000-000000000001' })
  id!: string;

  @ApiProperty({ description: 'Nome da clínica', example: 'Clínica Digital UFPE' })
  nome!: string;
}

export class ProfissionalDto {
  @ApiProperty({ description: 'Identificador do profissional (id do Cadastro)', example: '00000000-0000-4000-a000-000000000010' })
  id!: string;

  @ApiProperty({ description: 'Nome do profissional', example: 'Dra. Ana Lima' })
  nome!: string;
}

export class ServicoDto {
  @ApiProperty({ description: 'Identificador do serviço (id do Cadastro)', example: '00000000-0000-4000-a000-000000000002' })
  id!: string;

  @ApiProperty({ description: 'Nome do serviço', example: 'Fisioterapia' })
  nome!: string;
}

export class BuscarPacientesQueryDto {
  @ApiProperty({ description: 'Parte do nome ou número do CNS do paciente', example: 'Carlos Sou', minLength: 2 })
  @IsString({ message: 'termo deve ser um texto.' })
  @MinLength(2, { message: 'termo deve ter no mínimo 2 caracteres.' })
  termo!: string;
}

export class PacienteDto {
  @ApiProperty({ description: 'Identificador do paciente (id do Cadastro)', example: '00000000-0000-4000-a000-000000000020' })
  id!: string;

  @ApiProperty({ description: 'Nome do paciente', example: 'Carlos Souza Teste' })
  nome!: string;

  @ApiProperty({ description: 'Data de nascimento (AAAA-MM-DD), usada para distinguir homônimos', example: '1985-03-12' })
  dataNascimento!: string;

  @ApiPropertyOptional({ description: 'Número do Cartão Nacional de Saúde (CNS), quando o paciente tem', example: '700000000000001' })
  cns?: string;
}
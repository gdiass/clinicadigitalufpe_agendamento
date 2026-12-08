import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MinLength, IsString, ValidateBy, IsOptional, IsNotEmpty, MaxLength, Matches, IsEmail } from 'class-validator';
import { diaEmRecife, ehDataValida } from '../disponibilidades/horario';
import { Transform } from 'class-transformer';

const FORMATO_DATA = /^\d{4}-\d{2}-\d{2}$/;
const TAMANHO_MAXIMO_NOME = 200;

/** Dia que existe no calendário (recusa 2023-02-30) e não está no futuro, pelo fuso da clínica. */
function DataDeNascimentoValida() {
  return ValidateBy(
    {
      name: 'dataDeNascimentoValida',
      validator: {
        validate: (valor: unknown) =>
          typeof valor === 'string' && ehDataValida(valor) && valor <= diaEmRecife(new Date()),
      },
    },
    { message: 'dataNascimento deve ser uma data válida e não pode estar no futuro.' },
  );
}

/** Tira espaços das pontas; texto vazio vira undefined, para o campo opcional ser ignorado. */
function texto({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') return value;
  const limpo = value.trim();
  return limpo === '' ? undefined : limpo;
}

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
  @IsOptional()
  @Transform(texto)
  @IsString({ message: 'termo deve ser um texto.' })
  @MinLength(2, { message: 'termo deve ter no mínimo 2 caracteres.' })
  termo?: string;

  @ApiPropertyOptional({ description: 'Alias de termo usado pela listagem paginada e pelo frontend', example: 'Luana', minLength: 2 })
  @IsOptional()
  @Transform(texto)
  @IsString({ message: 'busca deve ser um texto.' })
  @MinLength(2, { message: 'busca deve ter no mínimo 2 caracteres.' })
  busca?: string;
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

export class ListarPacientesQueryDto {
  @ApiPropertyOptional({ description: 'Parte do nome (sem diferenciar acentos e maiúsculas). Sem o campo, lista todos.', example: 'carl' })
  @IsOptional()
  @Transform(texto)
  @IsString({ message: 'busca deve ser um texto.' })
  busca?: string;
}

/** Corpo do POST /cadastro/pacientes: cadastro rápido feito pela recepção. [VALIDAR COM TIME 01] */
export class CadastrarPacienteDto {
  @ApiProperty({ description: 'Nome civil', example: 'Joana Pereira', maxLength: TAMANHO_MAXIMO_NOME })
  @Transform(texto)
  @IsNotEmpty({ message: 'nomeCivil é obrigatório.' })
  @IsString({ message: 'nomeCivil deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_NOME, { message: `nomeCivil deve ter no máximo ${TAMANHO_MAXIMO_NOME} caracteres.` })
  nomeCivil!: string;

  @ApiPropertyOptional({ description: 'Nome social; quando informado, é o nome exibido', maxLength: TAMANHO_MAXIMO_NOME })
  @IsOptional()
  @Transform(texto)
  @IsString({ message: 'nomeSocial deve ser um texto.' })
  @MaxLength(TAMANHO_MAXIMO_NOME, { message: `nomeSocial deve ter no máximo ${TAMANHO_MAXIMO_NOME} caracteres.` })
  nomeSocial?: string;

  @ApiProperty({ description: 'Data de nascimento (AAAA-MM-DD)', example: '1990-05-12' })
  @IsNotEmpty({ message: 'dataNascimento é obrigatória.' })
  @Matches(FORMATO_DATA, { message: 'dataNascimento deve estar no formato AAAA-MM-DD.' })
  @DataDeNascimentoValida()
  dataNascimento!: string;

  @ApiProperty({ description: 'Telefone de contato', example: '(81) 99999-0000', maxLength: 30 })
  @Transform(texto)
  @IsNotEmpty({ message: 'telefone é obrigatório.' })
  @IsString({ message: 'telefone deve ser um texto.' })
  @MaxLength(30, { message: 'telefone deve ter no máximo 30 caracteres.' })
  telefone!: string;

  @ApiPropertyOptional({ description: 'E-mail de contato', example: 'joana@example.com' })
  @IsOptional()
  @Transform(texto)
  @IsEmail({}, { message: 'email deve ser um e-mail válido.' })
  email?: string;
}

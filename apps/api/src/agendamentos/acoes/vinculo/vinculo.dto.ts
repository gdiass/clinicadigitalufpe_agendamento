import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** Corpo de PUT /agendamentos/:id/vinculo (US-11). Sem estudante (null ou vazio), o vínculo é removido. */
export class VincularEstudanteDto {
  @ApiPropertyOptional({
    description: 'Nome do estudante que participa do atendimento; null ou vazio remove o vínculo',
    example: 'João Aluno Teste',
    maxLength: 120,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsString({ message: 'estudante deve ser um texto.' })
  @MaxLength(120, { message: 'estudante deve ter no máximo 120 caracteres.' })
  estudante?: string | null;

  @ApiPropertyOptional({
    description: 'Profissional preceptor responsável pelo estudante (id do Cadastro); obrigatório com estudante',
    example: '00000000-0000-4000-a000-000000000010',
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsUUID('all', { message: 'preceptorId deve ser um UUID.' })
  preceptorId?: string | null;
}

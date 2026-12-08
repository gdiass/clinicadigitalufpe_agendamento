import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CadastroProvider } from '../../../cadastro/cadastro.provider';
import type { PrismaService } from '../../../prisma/prisma.service';
import {
  CODIGO_VINCULO_NAO_PERMITIDO,
  MENSAGEM_SEM_PRECEPTOR,
  STATUS_QUE_ACEITAM_VINCULO,
  VinculoService,
} from './vinculo.service';

const ID = '00000000-0000-4000-a000-000000000201';
const DRA_ANA = '00000000-0000-4000-a000-000000000010';

describe('VinculoService (US-11, RN10)', () => {
  const findUnique = vi.fn();
  const updateMany = vi.fn();
  const findUniqueOrThrow = vi.fn();
  const obterProfissional = vi.fn();
  const service = new VinculoService(
    { agendamento: { findUnique, updateMany, findUniqueOrThrow } } as unknown as PrismaService,
    { obterProfissional } as unknown as CadastroProvider,
  );

  beforeEach(() => {
    vi.clearAllMocks();
    findUnique.mockResolvedValue({ status: StatusAgendamento.AGENDADO });
    obterProfissional.mockResolvedValue({ id: DRA_ANA, nome: 'Dra. Ana Lima' });
    updateMany.mockResolvedValue({ count: 1 });
  });

  it('só antes ou no início do atendimento', () => {
    expect(STATUS_QUE_ACEITAM_VINCULO).toEqual([
      StatusAgendamento.AGENDADO,
      StatusAgendamento.CONFIRMADO,
      StatusAgendamento.CHEGOU,
      StatusAgendamento.EM_ATENDIMENTO,
    ]);
  });

  it('Cenário: falha — estudante sem preceptor dá a mensagem do Gherkin e não grava', async () => {
    const erro = await service.vincular(ID, { estudante: 'João Aluno Teste' }).catch((e) => e);
    expect(erro).toBeInstanceOf(BadRequestException);
    expect(erro.getResponse()).toMatchObject({
      message: MENSAGEM_SEM_PRECEPTOR,
      errors: { preceptorId: ['É necessário um preceptor responsável'] },
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('preceptor fora do Cadastro é recusado', async () => {
    obterProfissional.mockResolvedValue(null);
    await expect(service.vincular(ID, { estudante: 'João', preceptorId: DRA_ANA })).rejects.toThrow(
      'Preceptor não encontrado no Cadastro.',
    );
  });

  it('sem estudante, remove o vínculo (e ignora o preceptor)', async () => {
    findUniqueOrThrow.mockResolvedValue(undefined);
    await service.vincular(ID, { estudante: '   ', preceptorId: DRA_ANA }).catch(() => undefined);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { estudante: null, preceptorId: null } }),
    );
    expect(obterProfissional).not.toHaveBeenCalled();
  });

  it.each([StatusAgendamento.REALIZADO, StatusAgendamento.CANCELADO, StatusAgendamento.FALTOU, StatusAgendamento.REMARCADO])(
    '%s não aceita vínculo (409)',
    async (status) => {
      findUnique.mockResolvedValue({ status });
      const erro = await service.vincular(ID, { estudante: 'João', preceptorId: DRA_ANA }).catch((e) => e);
      expect(erro).toBeInstanceOf(ConflictException);
      expect(erro.getResponse()).toMatchObject({ code: CODIGO_VINCULO_NAO_PERMITIDO });
    },
  );

  it('agendamento inexistente vira 404', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.vincular(ID, {})).rejects.toThrow(NotFoundException);
  });
});

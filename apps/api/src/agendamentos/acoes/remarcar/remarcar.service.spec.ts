import { ConflictException, NotFoundException } from '@nestjs/common';
import { StatusAgendamento } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../prisma/prisma.service';
import { TRANSICOES_PERMITIDAS } from '../../agendamento-estado.service';
import type { CriarAgendamentoService } from '../../criacao/criar-agendamento.service';
import {
  bloqueioDaRemarcacao,
  CODIGO_REMARCACAO_NAO_PERMITIDA,
  dataHoraEmRecife,
  MENSAGEM_MESMO_HORARIO,
  RemarcarAgendamentoService,
} from './remarcar.service';

describe('bloqueioDaRemarcacao (RN07, RN08)', () => {
  it('só AGENDADO e CONFIRMADO podem ser remarcados, e a máquina de estados concorda', () => {
    const liberados = Object.values(StatusAgendamento).filter((s) => bloqueioDaRemarcacao(s) === null);
    expect(liberados.sort()).toEqual([StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO]);
    for (const status of liberados) {
      expect(TRANSICOES_PERMITIDAS[status]).toContain(StatusAgendamento.REMARCADO);
    }
  });

  it.each([
    [StatusAgendamento.CANCELADO, 'Agendamento cancelado não pode ser remarcado. Faça um novo agendamento.'],
    [StatusAgendamento.REMARCADO, 'Este agendamento já foi remarcado. Use o novo agendamento.'],
    [StatusAgendamento.CHEGOU, 'Paciente já chegou: o agendamento não pode mais ser remarcado.'],
  ])('%s responde 409 com "%s"', (status, mensagem) => {
    const erro = bloqueioDaRemarcacao(status);
    expect(erro).toBeInstanceOf(ConflictException);
    expect(erro?.getResponse()).toMatchObject({ message: mensagem, code: CODIGO_REMARCACAO_NAO_PERMITIDA });
  });
});

describe('dataHoraEmRecife', () => {
  it('formata no fuso da clínica', () => {
    expect(dataHoraEmRecife(new Date('2026-10-08T13:00:00.000Z'))).toBe('08/10/2026 às 10:00');
  });
});

describe('RemarcarAgendamentoService — validações antes da transação', () => {
  const findUnique = vi.fn();
  const slotParaMarcar = vi.fn();
  const service = new RemarcarAgendamentoService(
    { agendamento: { findUnique } } as unknown as PrismaService,
    { slotParaMarcar } as unknown as CriarAgendamentoService,
  );

  it('agendamento inexistente vira 404', async () => {
    findUnique.mockResolvedValueOnce(null);
    await expect(service.remarcar('id', 'resp', { slotId: 's', motivo: 'x' })).rejects.toThrow(NotFoundException);
  });

  it('o mesmo slot do original vira 400 sem tocar na agenda', async () => {
    findUnique.mockResolvedValueOnce({ id: 'id', status: StatusAgendamento.AGENDADO, slotId: 's' });
    await expect(service.remarcar('id', 'resp', { slotId: 's', motivo: 'x' })).rejects.toThrow(MENSAGEM_MESMO_HORARIO);
    expect(slotParaMarcar).not.toHaveBeenCalled();
  });
});

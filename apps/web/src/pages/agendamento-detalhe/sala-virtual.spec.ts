import { describe, expect, it } from 'vitest';
import type { StatusAgendamento } from '@/lib/api-client/models';
import { salaVirtualAberta } from './sala-virtual';

describe('salaVirtualAberta', () => {
  it.each<StatusAgendamento>(['AGENDADO', 'CONFIRMADO', 'CHEGOU', 'EM_ATENDIMENTO'])('%s: sala aberta', (status) => {
    expect(salaVirtualAberta(status)).toBe(true);
  });

  it.each<StatusAgendamento>(['REALIZADO', 'CANCELADO', 'FALTOU', 'REMARCADO'])('%s: sala encerrada', (status) => {
    expect(salaVirtualAberta(status)).toBe(false);
  });
});

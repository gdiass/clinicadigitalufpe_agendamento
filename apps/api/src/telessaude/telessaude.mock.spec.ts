import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { BASE_LINK_SALA_MOCK, TelessaudeMockProvider } from './telessaude.mock';
import { TelessaudeModule } from './telessaude.module';
import { TELESSAUDE_PROVIDER_TOKEN } from './telessaude.provider';

const PEDIDO = {
  agendamentoId: '7a1d3c55-0000-4000-a000-000000000001',
  pacienteId: '00000000-0000-4000-a000-000000000020',
  profissionalId: '00000000-0000-4000-a000-000000000010',
  inicio: new Date('2026-10-07T17:00:00.000Z'),
  fim: new Date('2026-10-07T17:30:00.000Z'),
};

describe('TelessaudeMockProvider', () => {
  it('cria a sala com id e link derivados do agendamento', async () => {
    const sala = await new TelessaudeMockProvider().criarSala(PEDIDO);
    expect(sala).toEqual({
      id: `sala-${PEDIDO.agendamentoId}`,
      link: `${BASE_LINK_SALA_MOCK}/sala-${PEDIDO.agendamentoId}`,
    });
  });

  it('devolve a mesma sala para o mesmo agendamento e salas diferentes para agendamentos diferentes', async () => {
    const mock = new TelessaudeMockProvider();
    const primeira = await mock.criarSala(PEDIDO);
    const repetida = await mock.criarSala(PEDIDO);
    const outra = await mock.criarSala({ ...PEDIDO, agendamentoId: '7a1d3c55-0000-4000-a000-000000000002' });
    expect(repetida).toEqual(primeira);
    expect(outra.link).not.toBe(primeira.link);
  });

  it('gera um link HTTPS válido', async () => {
    const { link } = await new TelessaudeMockProvider().criarSala(PEDIDO);
    expect(new URL(link).protocol).toBe('https:');
  });
});

describe('TelessaudeModule', () => {
  const original = process.env.TELESSAUDE_PROVIDER;

  afterEach(() => {
    if (original === undefined) delete process.env.TELESSAUDE_PROVIDER;
    else process.env.TELESSAUDE_PROVIDER = original;
  });

  it('usa o mock por padrão', async () => {
    delete process.env.TELESSAUDE_PROVIDER;
    const moduleRef = await Test.createTestingModule({ imports: [TelessaudeModule] }).compile();
    expect(moduleRef.get(TELESSAUDE_PROVIDER_TOKEN)).toBeInstanceOf(TelessaudeMockProvider);
  });

  it('recusa um modo desconhecido', async () => {
    process.env.TELESSAUDE_PROVIDER = 'http';
    await expect(Test.createTestingModule({ imports: [TelessaudeModule] }).compile()).rejects.toThrow(
      'TELESSAUDE_PROVIDER inválido',
    );
  });
});

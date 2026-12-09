import { ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it } from 'vitest';
import { MOCK_PROF_ANA_UUID, MockPerfilProvider } from './mock-perfil.provider';
import { ShellPerfilProvider } from './shell-perfil.provider';

// ─── Usuários de mock ─────────────────────────────────────────────────────────

const userBase = { id: 'user-1', name: 'Ada', email: 'ada@example.com', cargos: [] as string[] };

const userUser = { ...userBase, role: 'USER' };
const userAdmin = { ...userBase, role: 'ADMIN' };
const userRecepcao = { ...userBase, role: 'RECEPCAO' };
const userProfissional = { ...userBase, role: 'PROFISSIONAL' };
const comCargos = (...cargos: string[]) => ({ ...userBase, role: 'USER', cargos });

// ─── MockPerfilProvider ───────────────────────────────────────────────────────

describe('MockPerfilProvider', () => {
  describe('em desenvolvimento', () => {
    let provider: MockPerfilProvider;

    beforeEach(() => {
      provider = new MockPerfilProvider('development');
    });

    it('retorna RECEPCAO quando não há cabeçalho', () => {
      expect(provider.obterPerfil(userUser)).toEqual({ perfil: 'RECEPCAO' });
    });

    it('retorna RECEPCAO quando o cabeçalho está ausente no ctx', () => {
      expect(provider.obterPerfil(userUser, {})).toEqual({ perfil: 'RECEPCAO' });
    });

    it('retorna RECEPCAO com X-Dev-Perfil=RECEPCAO', () => {
      expect(provider.obterPerfil(userUser, { devPerfil: 'RECEPCAO' })).toEqual({ perfil: 'RECEPCAO' });
    });

    it('retorna PROFISSIONAL com UUID da Dra. Ana Lima quando X-Dev-Perfil=PROFISSIONAL', () => {
      const result = provider.obterPerfil(userUser, { devPerfil: 'PROFISSIONAL' });
      expect(result).toEqual({
        perfil: 'PROFISSIONAL',
        profissionalId: MOCK_PROF_ANA_UUID,
      });
    });

    it('aceita o cabeçalho em letras minúsculas (case-insensitive)', () => {
      expect(provider.obterPerfil(userUser, { devPerfil: 'profissional' })).toEqual({
        perfil: 'PROFISSIONAL',
        profissionalId: MOCK_PROF_ANA_UUID,
      });
    });

    it('aceita o cabeçalho com espaços ao redor (trim)', () => {
      expect(provider.obterPerfil(userUser, { devPerfil: '  Profissional  ' })).toEqual({
        perfil: 'PROFISSIONAL',
        profissionalId: MOCK_PROF_ANA_UUID,
      });
    });

    it('retorna RECEPCAO com valor inválido no cabeçalho', () => {
      expect(provider.obterPerfil(userUser, { devPerfil: 'INVALIDO' })).toEqual({ perfil: 'RECEPCAO' });
    });

    it('retorna RECEPCAO com cabeçalho vazio', () => {
      expect(provider.obterPerfil(userUser, { devPerfil: '' })).toEqual({ perfil: 'RECEPCAO' });
    });
  });

  describe('em produção', () => {
    let provider: MockPerfilProvider;

    beforeEach(() => {
      provider = new MockPerfilProvider('production');
    });

    it('lança ForbiddenException ao tentar obter perfil em produção', () => {
      expect(() => provider.obterPerfil(userUser, { devPerfil: 'PROFISSIONAL' })).toThrow(
        ForbiddenException,
      );
      expect(() => provider.obterPerfil(userAdmin, { devPerfil: 'RECEPCAO' })).toThrow(
        ForbiddenException,
      );
      expect(() => provider.obterPerfil(userAdmin, {})).toThrow(ForbiddenException);
    });
  });

  describe('em test', () => {
    it('funciona como development e respeita o cabeçalho', () => {
      const provider = new MockPerfilProvider('test');
      expect(provider.obterPerfil(userUser, { devPerfil: 'PROFISSIONAL' })).toEqual({
        perfil: 'PROFISSIONAL',
        profissionalId: MOCK_PROF_ANA_UUID,
      });
    });
  });
});

// ─── ShellPerfilProvider ──────────────────────────────────────────────────────

describe('ShellPerfilProvider', () => {
  let provider: ShellPerfilProvider;

  beforeEach(() => {
    provider = new ShellPerfilProvider();
  });

  it.each(['CLINICA_MEDICO', 'CLINICA_PROFISSIONAL_SAUDE', 'CLINICA_MEDICO_TELESAUDE', 'CLINICA_ALUNO_SAUDE'])(
    'cargo %s vira perfil PROFISSIONAL (sem profissionalId por ora)',
    (cargo) => {
      const result = provider.obterPerfil(comCargos('user', cargo));
      expect(result.perfil).toBe('PROFISSIONAL');
      // [VALIDAR] profissionalId será preenchido pela integração com DS-63 (Cadastro).
      expect(result.profissionalId).toBeUndefined();
    },
  );

  it.each(['CLINICA_RECEPCAO', 'CLINICA_ESTAGIARIO_ADM', 'CLINICA_GESTOR', 'NUTES_GESTOR'])(
    'cargo %s vira perfil RECEPCAO',
    (cargo) => {
      expect(provider.obterPerfil(comCargos('user', cargo))).toEqual({ perfil: 'RECEPCAO' });
    },
  );

  it.each([
    ['CLINICA_MEDICO', 'PROFISSIONAL'],
    ['CLINICA_PROFISSIONAL_SAUDE', 'PROFISSIONAL'],
    ['CLINICA_MEDICO_TELESAUDE', 'PROFISSIONAL'],
    ['CLINICA_ALUNO_SAUDE', 'PROFISSIONAL'],
    ['CLINICA_RECEPCAO', 'RECEPCAO'],
    ['CLINICA_ESTAGIARIO_ADM', 'RECEPCAO'],
    ['CLINICA_GESTOR', 'RECEPCAO'],
    ['NUTES_GESTOR', 'RECEPCAO'],
  ])('cargo %s no campo role vira perfil %s', (role, perfil) => {
    expect(provider.obterPerfil({ ...userBase, role }).perfil).toBe(perfil);
  });

  it('com cargos dos dois perfis, vale o de profissional (médico que também é gestor)', () => {
    expect(provider.obterPerfil(comCargos('CLINICA_GESTOR', 'CLINICA_MEDICO')).perfil).toBe('PROFISSIONAL');
  });

  it('aplica a precedência também quando os cargos vêm de cargos e role', () => {
    expect(
      provider.obterPerfil({ ...userBase, role: 'CLINICA_MEDICO', cargos: ['CLINICA_GESTOR'] }).perfil,
    ).toBe('PROFISSIONAL');
  });

  it('compara o nome do cargo sem diferenciar maiúsculas', () => {
    expect(provider.obterPerfil(comCargos('clinica_medico')).perfil).toBe('PROFISSIONAL');
  });

  it('ignora o papel USER/ADMIN quando os cargos decidem', () => {
    expect(provider.obterPerfil({ ...userAdmin, cargos: ['CLINICA_GESTOR'] })).toEqual({ perfil: 'RECEPCAO' });
  });

  it('continua aceitando os papéis antigos RECEPCAO e PROFISSIONAL no campo role', () => {
    expect(provider.obterPerfil(userRecepcao)).toEqual({ perfil: 'RECEPCAO' });
    expect(provider.obterPerfil(userProfissional).perfil).toBe('PROFISSIONAL');
  });

  it('lança ForbiddenException para USER e ADMIN sem cargo da Agenda', () => {
    expect(() => provider.obterPerfil(userUser)).toThrow(ForbiddenException);
    expect(() => provider.obterPerfil(userAdmin)).toThrow(ForbiddenException);
  });

  it('lança ForbiddenException para cargos de outros módulos (estoque, finanças)', () => {
    expect(() =>
      provider.obterPerfil(comCargos('user', 'CLINICA_OPERADOR_ESTOQUE', 'NUTES_ANALISTA_FINANCAS')),
    ).toThrow(ForbiddenException);
  });

  it('a mensagem do 403 lista os cargos recebidos e os que dão acesso', () => {
    expect(() => provider.obterPerfil(comCargos('CLINICA_OPERADOR_ESTOQUE'))).toThrow(/CLINICA_OPERADOR_ESTOQUE/);
    expect(() => provider.obterPerfil(userUser)).toThrow(/nenhum/);
    expect(() => provider.obterPerfil(userUser)).toThrow(/CLINICA_MEDICO/);
  });
});

// ─── Seleção de provider pela factory do PerfilModule ─────────────────────────

describe('Seleção de provider pela factory do PerfilModule', () => {
  /**
   * Replica a lógica da factory do perfil.module.ts sem depender de NestJS,
   * para verificar os casos de mock/shell/mock+production.
   */
  function criarProvider(config: { perfilProvider: 'mock' | 'shell'; nodeEnv: string }) {
    const isMock = config.perfilProvider === 'mock';
    const isProd = config.nodeEnv === 'production';
    if (isMock && isProd) {
      return new ShellPerfilProvider();
    }
    if (isMock) {
      return new MockPerfilProvider(config.nodeEnv);
    }
    return new ShellPerfilProvider();
  }

  it('usa MockPerfilProvider quando perfilProvider=mock e nodeEnv=development', () => {
    const provider = criarProvider({ perfilProvider: 'mock', nodeEnv: 'development' });
    expect(provider).toBeInstanceOf(MockPerfilProvider);
  });

  it('usa ShellPerfilProvider quando perfilProvider=shell', () => {
    const provider = criarProvider({ perfilProvider: 'shell', nodeEnv: 'development' });
    expect(provider).toBeInstanceOf(ShellPerfilProvider);
  });

  it('usa ShellPerfilProvider quando perfilProvider=mock mas nodeEnv=production (mock ignorado)', () => {
    const provider = criarProvider({ perfilProvider: 'mock', nodeEnv: 'production' });
    expect(provider).toBeInstanceOf(ShellPerfilProvider);
  });

  it('usa ShellPerfilProvider quando perfilProvider=shell e nodeEnv=production', () => {
    const provider = criarProvider({ perfilProvider: 'shell', nodeEnv: 'production' });
    expect(provider).toBeInstanceOf(ShellPerfilProvider);
  });
});

// ─── PerfilController ─────────────────────────────────────────────────────────

describe('PerfilController (unitário)', () => {
  /**
   * Testa o controller diretamente, sem subir o módulo NestJS completo.
   */
  it('retorna PerfilDto com os dados do provider', async () => {
    // Importação dinâmica para evitar dependência de ciclo em testes
    const { PerfilController } = await import('./perfil.controller');

    const mockProvider: { obterPerfil: ReturnType<typeof vi.fn> } = {
      obterPerfil: vi.fn().mockResolvedValue({ perfil: 'RECEPCAO' }),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const controller = new PerfilController(mockProvider as any);
    const user = userUser;

    const result = await controller.me(user, 'RECEPCAO');

    expect(result.perfil).toBe('RECEPCAO');
    expect(result.profissionalId).toBeUndefined();
    expect(mockProvider.obterPerfil).toHaveBeenCalledWith(user, { devPerfil: 'RECEPCAO' });
  });

  it('repassa profissionalId quando o provider retorna PROFISSIONAL', async () => {
    const { PerfilController } = await import('./perfil.controller');

    const mockProvider = {
      obterPerfil: vi.fn().mockResolvedValue({
        perfil: 'PROFISSIONAL',
        profissionalId: MOCK_PROF_ANA_UUID,
      }),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const controller = new PerfilController(mockProvider as any);

    const result = await controller.me(userUser, 'PROFISSIONAL');

    expect(result.perfil).toBe('PROFISSIONAL');
    expect(result.profissionalId).toBe(MOCK_PROF_ANA_UUID);
  });
});

// vi necessário para o último bloco
import { vi } from 'vitest';

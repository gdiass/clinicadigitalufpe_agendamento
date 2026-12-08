import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter } from '@/lib/api-client';
import type { StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste, ID_DE_TESTE } from '../agendamento-de-teste';
import { AgendamentoDetalhePage } from '../agendamento-detalhe-page';
import { ACOES_DO_DETALHE } from './index';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  registrarChegadaControllerRegistrar: vi.fn(),
  registrarFaltaControllerRegistrar: vi.fn(),
  cancelarAgendamentoControllerCancelar: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [] }),
}));

function renderizar(extra: Parameters<typeof agendamentoDeTeste>[0]) {
  vi.mocked(agendamentosControllerObter).mockResolvedValue({
    status: 200,
    data: agendamentoDeTeste(extra),
    headers: new Headers(),
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/schedules/appointments/${ID_DE_TESTE}`]}>
        <Routes>
          <Route path="/schedules/appointments/:id" element={<AgendamentoDetalhePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('T05 — Remarcar (US-09)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('está registrada na lista de ações da T05', () => {
    expect(ACOES_DO_DETALHE.map((acao) => acao.id)).toContain('remarcar');
  });

  it.each<StatusAgendamento>(['AGENDADO', 'CONFIRMADO'])('%s mostra "Remarcar" levando à T03 em modo remarcação', async (status) => {
    renderizar({ status });
    const link = await screen.findByRole('link', { name: 'Remarcar' });
    expect(link.getAttribute('href')).toMatch(new RegExp(`^/schedules/new\\?remarcar=${ID_DE_TESTE}&`));
  });

  it.each<StatusAgendamento>(['CHEGOU', 'EM_ATENDIMENTO', 'REALIZADO', 'CANCELADO', 'FALTOU', 'REMARCADO'])(
    '%s não mostra "Remarcar"',
    async (status) => {
      renderizar({ status });
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('link', { name: 'Remarcar' })).not.toBeInTheDocument();
    },
  );

  it('o original remarcado mostra o link para o novo agendamento', async () => {
    renderizar({ status: 'REMARCADO', remarcadoParaId: 'novo-1' });
    expect(await screen.findByRole('link', { name: 'novo agendamento' })).toHaveAttribute(
      'href',
      '/schedules/appointments/novo-1',
    );
  });

  it('o novo agendamento mostra o link para o original', async () => {
    renderizar({ status: 'AGENDADO', agendamentoOrigemId: 'original-1' });
    expect(await screen.findByRole('link', { name: 'agendamento original' })).toHaveAttribute(
      'href',
      '/schedules/appointments/original-1',
    );
  });
});

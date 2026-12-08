import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter } from '@/lib/api-client';
import { agendamentoDeTeste, ID_DE_TESTE } from './agendamento-de-teste';
import { AgendamentoDetalhePage } from './agendamento-detalhe-page';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: '00000000-0000-4000-a000-000000000010', nome: 'Dra. Ana Lima' }],
  }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [] }),
}));

describe('T05 com estudante vinculado (US-11)', () => {
  it('mostra o estudante e o nome do preceptor', async () => {
    vi.mocked(agendamentosControllerObter).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({
        estudante: 'João Aluno Teste',
        preceptor: { id: '00000000-0000-4000-a000-000000000010' },
      }),
      headers: new Headers(),
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/schedules/appointments/${ID_DE_TESTE}`]}>
          <Routes>
            <Route path="/schedules/appointments/:id" element={<AgendamentoDetalhePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('João Aluno Teste · preceptor: Dra. Ana Lima')).toBeInTheDocument();
  });
});

import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter } from '@/lib/api-client';
import { agendamentoDeTeste, ID_DE_TESTE } from '../agendamento-detalhe/agendamento-de-teste';
import { AgendamentoDetalhePage } from '../agendamento-detalhe/agendamento-detalhe-page';
import { MENSAGEM_CAMPOS_OBRIGATORIOS, MENSAGEM_SEM_AUTORIZACAO, validarEncaixe } from './janela-encaixe';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [] }),
}));

describe('validarEncaixe (T10)', () => {
  const completo = {
    pacienteId: 'p',
    profissionalId: 'r',
    data: '2026-10-06',
    hora: '10:30',
    motivo: 'Dor aguda',
    autorizadoPor: 'Dra. Ana Lima',
  };

  it('aceita o encaixe completo', () => {
    expect(validarEncaixe(completo)).toBeNull();
  });

  it('pede quem autorizou com a mensagem do Gherkin', () => {
    expect(validarEncaixe({ ...completo, autorizadoPor: '  ' })).toBe(MENSAGEM_SEM_AUTORIZACAO);
    expect(MENSAGEM_SEM_AUTORIZACAO).toBe('Informe quem autorizou o encaixe');
  });

  it.each(['pacienteId', 'profissionalId', 'data', 'hora', 'motivo'] as const)('sem %s pede os campos obrigatórios', (campo) => {
    expect(validarEncaixe({ ...completo, [campo]: '' })).toBe(MENSAGEM_CAMPOS_OBRIGATORIOS);
  });
});

describe('T05 de um encaixe', () => {
  it('mostra que é encaixe e quem autorizou', async () => {
    vi.mocked(agendamentosControllerObter).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ encaixe: true, encaixeAutorizadoPor: 'Dra. Ana Lima', slot: null }),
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

    expect(await screen.findByText('Autorizado por Dra. Ana Lima')).toBeInTheDocument();
  });
});

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter, confirmarAgendamentoControllerConfirmar } from '@/lib/api-client';
import type { StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste, ID_DE_TESTE } from '../agendamento-de-teste';
import { AgendamentoDetalhePage } from '../agendamento-detalhe-page';
import { ACOES_DO_DETALHE } from './index';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  confirmarAgendamentoControllerConfirmar: vi.fn(),
  registrarChegadaControllerRegistrar: vi.fn(),
  registrarFaltaControllerRegistrar: vi.fn(),
  cancelarAgendamentoControllerCancelar: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [] }),
}));

const AGENDADO = { status: 'AGENDADO' as const, confirmadoEm: null, canalConfirmacao: null };

function comAgendamento(extra: Parameters<typeof agendamentoDeTeste>[0]) {
  vi.mocked(agendamentosControllerObter).mockResolvedValue({
    status: 200,
    data: agendamentoDeTeste(extra),
    headers: new Headers(),
  });
}

function renderizar() {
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

async function abrirJanela() {
  await screen.findByRole('heading', { level: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
  return screen.getByRole('dialog', { name: 'Confirmar presença?' });
}

describe('T05 — Confirmar agendamento (US-04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('está registrada na lista de ações da T05, antes das outras', () => {
    expect(ACOES_DO_DETALHE[0].id).toBe('confirmar');
  });

  it('Cenário: confirmação registrada pelo canal Telefone — estado, data/hora e canal aparecem na tela', async () => {
    comAgendamento(AGENDADO);
    vi.mocked(confirmarAgendamentoControllerConfirmar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({
        status: 'CONFIRMADO',
        confirmadoEm: '2026-10-05T17:00:00.000Z',
        canalConfirmacao: 'TELEFONE',
      }),
      headers: new Headers(),
    });
    renderizar();

    const janela = await abrirJanela();
    expect(within(janela).getByRole('combobox')).toHaveValue('TELEFONE');
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar presença' }));

    expect(await screen.findByText('Presença confirmada.')).toBeInTheDocument();
    expect(confirmarAgendamentoControllerConfirmar).toHaveBeenCalledWith(ID_DE_TESTE, {
      canal: 'TELEFONE',
      observacao: undefined,
    });
    expect(screen.getByLabelText('Estado: Confirmado')).toBeInTheDocument();
    expect(screen.getByText('05/10/2026, 14:00 · Telefone')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
  });

  it('envia o canal escolhido e a observação sem espaços nas pontas', async () => {
    comAgendamento(AGENDADO);
    vi.mocked(confirmarAgendamentoControllerConfirmar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ status: 'CONFIRMADO', canalConfirmacao: 'MENSAGEM' }),
      headers: new Headers(),
    });
    renderizar();

    const janela = await abrirJanela();
    fireEvent.change(within(janela).getByRole('combobox'), { target: { value: 'MENSAGEM' } });
    fireEvent.change(within(janela).getByRole('textbox'), { target: { value: '  respondeu no WhatsApp  ' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar presença' }));

    await waitFor(() =>
      expect(confirmarAgendamentoControllerConfirmar).toHaveBeenCalledWith(ID_DE_TESTE, {
        canal: 'MENSAGEM',
        observacao: 'respondeu no WhatsApp',
      }),
    );
  });

  it.each<StatusAgendamento>(['CONFIRMADO', 'CHEGOU', 'EM_ATENDIMENTO', 'REALIZADO', 'CANCELADO', 'FALTOU', 'REMARCADO'])(
    'não aparece para agendamento %s',
    async (status) => {
      comAgendamento({ status });
      renderizar();
      await screen.findByRole('heading', { level: 1 });
      expect(screen.queryByRole('button', { name: 'Confirmar' })).not.toBeInTheDocument();
    },
  );

  it('Cenário: falha — cancelado em outra tela mostra a mensagem da API e recarrega o agendamento', async () => {
    comAgendamento(AGENDADO);
    vi.mocked(confirmarAgendamentoControllerConfirmar).mockResolvedValue({
      status: 409,
      data: { detail: 'Agendamento cancelado não pode ser confirmado.' } as never,
      headers: new Headers(),
    });
    renderizar();

    const janela = await abrirJanela();
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar presença' }));

    expect(await screen.findByText('Agendamento cancelado não pode ser confirmado.')).toBeInTheDocument();
    await waitFor(() => expect(agendamentosControllerObter).toHaveBeenCalledTimes(2));
  });
});

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter, cancelarAgendamentoControllerCancelar } from '@/lib/api-client';
import type { StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste, ID_DE_TESTE } from '../agendamento-de-teste';
import { AgendamentoDetalhePage } from '../agendamento-detalhe-page';
import { validarCancelamento } from './cancelar';
import { ACOES_DO_DETALHE } from './index';

vi.mock('@/context/auth-context', () => ({
  useAuth: () => ({ user: { id: 'u1', name: 'Joana Recepção', email: 'j@example.com', role: 'USER' } }),
}));

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  registrarChegadaControllerRegistrar: vi.fn(),
  registrarFaltaControllerRegistrar: vi.fn(),
  cancelarAgendamentoControllerCancelar: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [] }),
}));

function comStatus(status: StatusAgendamento) {
  vi.mocked(agendamentosControllerObter).mockResolvedValue({
    status: 200,
    data: agendamentoDeTeste({ status }),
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

async function botaoCancelar() {
  await screen.findByRole('heading', { level: 1 });
  return screen.queryByRole('button', { name: /cancelar agendamento/i });
}

async function abrirJanela() {
  fireEvent.click((await botaoCancelar())!);
  return screen.getByRole('dialog', { name: 'Cancelar agendamento?' });
}

describe('validarCancelamento', () => {
  it('exige motivo antes da origem (mensagem do Gherkin)', () => {
    expect(validarCancelamento('', '', '')).toEqual({ erro: 'Informe o motivo do cancelamento.' });
    expect(validarCancelamento('Outro', '   ', 'PACIENTE')).toEqual({ erro: 'Informe o motivo do cancelamento.' });
    expect(validarCancelamento('Paciente com viagem', '', '')).toEqual({ erro: 'Informe a origem do cancelamento.' });
  });

  it('usa a descrição quando o motivo é "Outro"', () => {
    expect(validarCancelamento('Outro', '  Chuva  ', 'RECEPCAO')).toEqual({
      dados: { motivo: 'Chuva', solicitante: 'RECEPCAO' },
    });
  });
});

describe('T06 — Cancelar agendamento (US-08)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-05T15:00:00.000-03:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('está registrada na lista de ações da T05', () => {
    expect(ACOES_DO_DETALHE.map((acao) => acao.id)).toContain('cancelar');
  });

  it('Cenário: cancelamento com motivo — o paciente pediu, e a tela passa para Cancelado', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(cancelarAgendamentoControllerCancelar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({
        status: 'CANCELADO',
        canceladoEm: '2026-10-05T18:00:00.000Z',
        motivoCancelamento: 'Paciente com viagem',
      }),
      headers: new Headers(),
    });
    renderizar();

    const janela = await abrirJanela();
    // Responsável e data aparecem como automáticos.
    expect(within(janela).getByText(/Registrado por Joana Recepção em 05\/10\/2026, 15:00 \(automático\)/)).toBeInTheDocument();
    fireEvent.click(within(janela).getByLabelText('Paciente pediu'));
    fireEvent.change(within(janela).getByRole('combobox'), { target: { value: 'Paciente com viagem' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(await screen.findByLabelText('Estado: Cancelado')).toBeInTheDocument();
    expect(cancelarAgendamentoControllerCancelar).toHaveBeenCalledWith(ID_DE_TESTE, {
      motivo: 'Paciente com viagem',
      solicitante: 'PACIENTE',
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Agendamento cancelado. O horário voltou a ficar livre.');
    expect(screen.getByText('Paciente com viagem')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cancelar agendamento/i })).not.toBeInTheDocument();
  });

  it('Cenário: falha — cancelar sem motivo mostra "Informe o motivo do cancelamento." e não chama a API', async () => {
    comStatus('CONFIRMADO');
    renderizar();

    const janela = await abrirJanela();
    fireEvent.click(within(janela).getByLabelText('Recepção confirmou que o paciente não vai'));
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(within(janela).getByRole('alert')).toHaveTextContent('Informe o motivo do cancelamento.');
    expect(cancelarAgendamentoControllerCancelar).not.toHaveBeenCalled();
  });

  it('exige a origem do cancelamento', async () => {
    comStatus('AGENDADO');
    renderizar();

    const janela = await abrirJanela();
    fireEvent.change(within(janela).getByRole('combobox'), { target: { value: 'Imprevisto pessoal' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(within(janela).getByRole('alert')).toHaveTextContent('Informe a origem do cancelamento.');
    expect(cancelarAgendamentoControllerCancelar).not.toHaveBeenCalled();
  });

  it('a recepção cancela depois de confirmar com o paciente, com motivo "Outro" descrito', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(cancelarAgendamentoControllerCancelar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ status: 'CANCELADO' }),
      headers: new Headers(),
    });
    renderizar();

    const janela = await abrirJanela();
    fireEvent.click(within(janela).getByLabelText('Recepção confirmou que o paciente não vai'));
    fireEvent.change(within(janela).getByRole('combobox'), { target: { value: 'Outro' } });
    fireEvent.change(within(janela).getByRole('textbox'), { target: { value: '  Congresso médico  ' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar cancelamento' }));

    await waitFor(() =>
      expect(cancelarAgendamentoControllerCancelar).toHaveBeenCalledWith(ID_DE_TESTE, {
        motivo: 'Congresso médico',
        solicitante: 'RECEPCAO',
      }),
    );
  });

  it.each<StatusAgendamento>(['REALIZADO', 'EM_ATENDIMENTO', 'CHEGOU', 'CANCELADO', 'FALTOU', 'REMARCADO'])(
    'Cenário: falha — não oferece cancelar agendamento %s',
    async (status) => {
      comStatus(status);
      renderizar();

      expect(await botaoCancelar()).not.toBeInTheDocument();
    },
  );

  it('mostra a mensagem da API e recarrega quando o backend recusa (ex.: atendido em outra tela)', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(cancelarAgendamentoControllerCancelar).mockRejectedValue({
      status: 409,
      code: 'CANCELAMENTO_NAO_PERMITIDO',
      detail: 'Atendimento já realizado não pode ser cancelado.',
    });
    renderizar();

    const janela = await abrirJanela();
    fireEvent.click(within(janela).getByLabelText('Paciente pediu'));
    fireEvent.change(within(janela).getByRole('combobox'), { target: { value: 'Imprevisto pessoal' } });
    comStatus('REALIZADO');
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Atendimento já realizado não pode ser cancelado.');
    expect(await screen.findByLabelText('Estado: Realizado')).toBeInTheDocument();
  });
});

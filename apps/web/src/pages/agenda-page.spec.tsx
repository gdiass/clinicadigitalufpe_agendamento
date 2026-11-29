import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agendaControllerObter, cancelarAgendamentoControllerCancelar } from '@/lib/api-client';
import { emModoStandalone } from '@/lib/query-client';
import { AgendaPage } from './agenda-page';

vi.mock('@/lib/query-client', () => ({ emModoStandalone: vi.fn(() => false) }));

function renderizarAgenda() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AgendaPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

function respostaDaAgenda(data: Record<string, unknown>) {
  return { status: 200 as const, data: data as never, headers: new Headers() };
}

vi.mock('@/hooks/use-perfil', () => ({
  usePerfil: () => ({
    perfil: 'RECEPCAO',
    profissionalId: undefined,
    isLoading: false,
    isError: false,
    error: undefined,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/lib/api-client', () => ({
  agendaControllerObter: vi.fn().mockResolvedValue({
    status: 200,
    data: {
      data: '2026-11-23',
      temDisponibilidade: true,
      horarios: [
        {
          inicio: '2026-11-23T11:00:00.000Z',
          fim: '2026-11-23T11:30:00.000Z',
          profissional: { id: 'prof-1' },
          servico: { id: 'service-1' },
          clinica: { id: 'clinic-1' },
          modalidade: 'PRESENCIAL',
          slotId: 'slot-1',
          agendamento: {
            id: 'appointment-1',
            status: 'AGENDADO',
            paciente: { id: '00000000-0000-4000-a000-000000000020' },
            tipoAtendimento: 'CONSULTA',
          },
        },
        {
          inicio: '2026-11-23T12:00:00.000Z',
          fim: '2026-11-23T12:30:00.000Z',
          profissional: { id: 'prof-1' },
          servico: { id: 'service-1' },
          clinica: { id: 'clinic-1' },
          modalidade: 'PRESENCIAL',
          slotId: 'slot-2',
          agendamento: null,
        },
      ],
    },
  }),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: 'prof-1', nome: 'Dra. Camila Andrade Rocha' }],
  }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: 'service-1', nome: 'Fisioterapia' }],
  }),
  agendamentosControllerObter: vi.fn().mockResolvedValue({
    status: 200,
  }),
  cancelarAgendamentoControllerCancelar: vi.fn(),
}));

describe('AgendaPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(emModoStandalone).mockReturnValue(false);
  });

  it('fecha o aviso de demonstração manualmente e automaticamente após dez segundos (modo standalone)', () => {
    vi.mocked(emModoStandalone).mockReturnValue(true);
    vi.useFakeTimers();
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });

    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Dados de demonstração carregados/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
    expect(screen.queryByText(/Dados de demonstração carregados/i)).not.toBeInTheDocument();

    unmount();

    vi.useFakeTimers();
    render(
      <QueryClientProvider
        client={new QueryClient({
          defaultOptions: {
            queries: {
              retry: false,
              gcTime: 0,
            },
          },
        })}
      >
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText(/Dados de demonstração carregados/i)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.queryByText(/Dados de demonstração carregados/i)).not.toBeInTheDocument();
  });

  it('mostra a grade da agenda e permite confirmar um agendamento', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('heading', { name: 'Agenda de atendimentos' })).toBeInTheDocument();
    expect(await screen.findByText('Carlos Souza Teste')).toBeInTheDocument();
    expect(screen.getByText('Disponível para agendamento')).toBeInTheDocument();
    expect(screen.getAllByText('Dra. Camila Andrade Rocha').length).toBeGreaterThanOrEqual(1);

    // Com dados reais não há aviso de demonstração.
    expect(screen.queryByText(/Dados de demonstração carregados/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pelo paciente' }));
    expect(screen.getByText('Confirmado')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Agendamento confirmado pelo paciente.');
  });

  it('abre o modal de novo encaixe e exige o motivo antes de confirmar', () => {
    const showPicker = vi.fn();
    Object.defineProperty(HTMLInputElement.prototype, 'showPicker', {
      configurable: true,
      value: showPicker,
    });

    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fazer encaixe' }));
    expect(screen.getByRole('dialog', { name: 'Novo encaixe' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Larissa Fernandes')).toBeInTheDocument();
    expect(screen.getByLabelText('Data do encaixe')).toHaveAttribute('type', 'date');

    fireEvent.click(screen.getByLabelText('Data do encaixe'));
    expect(showPicker).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('Horário do encaixe'), {
      target: { value: '14:30' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar encaixe' }));
    expect(screen.getByText('Preencha todos os campos obrigatórios.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Motivo do encaixe'), {
      target: { value: 'Paciente chegou fora do horário habitual.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar encaixe' }));
    expect(screen.queryByRole('dialog', { name: 'Novo encaixe' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Encaixe confirmado.');
  });

  it('abre o modal de cancelamento e exige descrição apenas para Outro', async () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          gcTime: 0,
        },
      },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const botoesCancelar = await screen.findAllByRole('button', { name: 'Cancelar' });
    fireEvent.click(botoesCancelar[0]);
    expect(screen.getByRole('dialog', { name: 'Cancelar consulta?' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Motivo do cancelamento'), {
      target: { value: 'Outro' },
    });
    expect(screen.getByLabelText('Descreva o motivo')).toBeInTheDocument();

    expect(screen.getByLabelText('Descreva o motivo')).toHaveAttribute('maxLength', '500');

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    // Mesma mensagem do Gherkin e da janela T06.
    expect(screen.getByText('Informe o motivo do cancelamento.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Descreva o motivo'), {
      target: { value: 'Paciente mudou o plano de viagem.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    // A origem é obrigatória (US-08).
    expect(screen.getByText('Informe a origem do cancelamento.')).toBeInTheDocument();
    expect(cancelarAgendamentoControllerCancelar).not.toHaveBeenCalled();

    vi.mocked(cancelarAgendamentoControllerCancelar).mockResolvedValue({
      status: 200,
      data: { id: 'appointment-1', status: 'CANCELADO' } as never,
      headers: new Headers(),
    });
    fireEvent.click(screen.getByLabelText('Paciente pediu'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Agendamento cancelado.');
    expect(screen.queryByRole('dialog', { name: 'Cancelar consulta?' })).not.toBeInTheDocument();
    // Cancela de verdade na API, e não só na tela.
    expect(cancelarAgendamentoControllerCancelar).toHaveBeenCalledWith('appointment-1', {
      motivo: 'Paciente mudou o plano de viagem.',
      solicitante: 'PACIENTE',
    });
  });

  it('mantém o modal aberto e mostra a mensagem da API quando o cancelamento é recusado', async () => {
    vi.mocked(cancelarAgendamentoControllerCancelar).mockRejectedValue({
      status: 409,
      code: 'CANCELAMENTO_NAO_PERMITIDO',
      detail: 'Paciente já chegou: o agendamento não pode mais ser cancelado.',
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.click((await screen.findAllByRole('button', { name: 'Cancelar' }))[0]);
    fireEvent.click(screen.getByLabelText('Recepção confirmou que o paciente não vai'));
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento'), { target: { value: 'Conflito de horário' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(await screen.findByText('Paciente já chegou: o agendamento não pode mais ser cancelado.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Cancelar consulta?' })).toBeInTheDocument();
  });

  it('mostra agendamentos reais mesmo num dia sem disponibilidade cadastrada (encaixe sem slot)', async () => {
    vi.mocked(agendaControllerObter).mockResolvedValueOnce({
      status: 200,
      data: {
        data: '2026-11-23',
        temDisponibilidade: false,
        horarios: [
          {
            inicio: '2026-11-23T14:00:00.000Z',
            fim: '2026-11-23T14:30:00.000Z',
            profissional: { id: 'prof-1' },
            servico: { id: 'service-1' },
            clinica: { id: 'clinic-1' },
            modalidade: 'PRESENCIAL',
            slotId: null,
            agendamento: {
              id: '00000000-0000-4000-a000-0000000009aa',
              status: 'CONFIRMADO',
              paciente: { id: '00000000-0000-4000-a000-000000000021' },
              tipoAtendimento: 'CONSULTA',
              linkSalaVirtual: null,
            },
          },
        ],
      },
      headers: new Headers(),
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <AgendaPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('link', { name: 'Luana Teste Silva' })).toHaveAttribute(
      'href',
      '/schedules/appointments/00000000-0000-4000-a000-0000000009aa',
    );
    expect(screen.queryByText('Maya Oliveira')).not.toBeInTheDocument();
    expect(screen.queryByText('Nenhuma disponibilidade cadastrada')).not.toBeInTheDocument();
  });

  it('dia real sem disponibilidade e sem agendamentos mostra o estado vazio, e não a agenda de demonstração', async () => {
    vi.mocked(agendaControllerObter).mockResolvedValueOnce(
      respostaDaAgenda({ data: '2026-11-23', temDisponibilidade: false, horarios: [] }),
    );
    renderizarAgenda();

    expect(await screen.findByText('Nenhuma disponibilidade cadastrada para este dia')).toBeInTheDocument();
    expect(screen.queryByText('Maya Oliveira')).not.toBeInTheDocument();
    expect(screen.queryByText('Ana Paula Mendes')).not.toBeInTheDocument();
    expect(screen.queryByText(/Dados de demonstração carregados/i)).not.toBeInTheDocument();
    // O filtro de profissional continua listando os profissionais reais do Cadastro.
    const filtro = screen.getByRole('combobox', { name: 'Profissional' });
    expect(await within(filtro).findByRole('option', { name: 'Dra. Camila Andrade Rocha' })).toHaveValue('prof-1');
    expect(within(filtro).queryByRole('option', { name: /demo/i })).not.toBeInTheDocument();
  });

  it('filtro que zera a lista num dia com disponibilidade mostra "Nenhum horário encontrado"', async () => {
    vi.mocked(agendaControllerObter).mockResolvedValueOnce(
      respostaDaAgenda({ data: '2026-11-23', temDisponibilidade: true, horarios: [] }),
    );
    renderizarAgenda();

    expect(await screen.findByText('Nenhum horário encontrado')).toBeInTheDocument();
    expect(screen.queryByText('Maya Oliveira')).not.toBeInTheDocument();
  });

  it('erro da API mostra o erro com "tentar de novo", e não a agenda de demonstração', async () => {
    vi.mocked(agendaControllerObter).mockRejectedValueOnce({ status: 500, detail: 'Erro interno.' });
    renderizarAgenda();

    expect(await screen.findByText('Não foi possível carregar a agenda')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
    expect(screen.queryByText('Maya Oliveira')).not.toBeInTheDocument();
  });

  it('não deixa fechar o modal de cancelamento enquanto envia, e mostra o 409 que chegar depois', async () => {
    let recusar: (erro: unknown) => void = () => {};
    vi.mocked(cancelarAgendamentoControllerCancelar).mockReturnValueOnce(
      new Promise((_, reject) => {
        recusar = reject;
      }),
    );
    renderizarAgenda();

    fireEvent.click((await screen.findAllByRole('button', { name: 'Cancelar' }))[0]);
    fireEvent.click(screen.getByLabelText('Paciente pediu'));
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento'), { target: { value: 'Imprevisto pessoal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));

    const dialogo = await screen.findByRole('dialog', { name: 'Cancelar consulta?' });
    expect(await screen.findByRole('button', { name: 'Cancelando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Voltar sem cancelar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Fechar modal de cancelamento' })).toBeDisabled();

    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.mouseDown(dialogo.parentElement as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Voltar sem cancelar' }));
    expect(screen.getByRole('dialog', { name: 'Cancelar consulta?' })).toBeInTheDocument();

    await act(async () => {
      recusar({ status: 409, code: 'CANCELAMENTO_NAO_PERMITIDO', detail: 'Paciente já chegou.' });
    });

    expect(await screen.findByText('Paciente já chegou.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Cancelar consulta?' })).toBeInTheDocument();
    // Depois da resposta, o modal volta a fechar normalmente.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Cancelar consulta?' })).not.toBeInTheDocument();
  });

  it('abre no dia de Recife mesmo perto da meia-noite (22:30 em Recife já é o dia seguinte em UTC)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-06T22:30:00.000-03:00'));
    vi.mocked(agendaControllerObter).mockClear();
    renderizarAgenda();

    await screen.findByText('Carlos Souza Teste');
    expect(agendaControllerObter).toHaveBeenCalledWith({ data: '2026-10-06', profissionalId: undefined });
  });

  it('cancelar depois de "Confirmar pelo paciente" mostra Cancelado, e não o status só de tela', async () => {
    vi.mocked(cancelarAgendamentoControllerCancelar).mockResolvedValueOnce({
      status: 200,
      data: { id: 'appointment-1', status: 'CANCELADO' } as never,
      headers: new Headers(),
    });
    renderizarAgenda();

    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pelo paciente' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByLabelText('Paciente pediu'));
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento'), { target: { value: 'Imprevisto pessoal' } });
    // O refetch não volta: vale o estado devolvido pelo cancelamento.
    vi.mocked(agendaControllerObter).mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));

    expect(await screen.findByText('Cancelado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
  });

  it('mostra o sábado como "SÁB." no cabeçalho do dia', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-10T10:00:00.000-03:00'));
    renderizarAgenda();

    expect(await screen.findByText('SÁB. 10 DE OUT')).toBeInTheDocument();
  });
});

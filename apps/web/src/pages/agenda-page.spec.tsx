import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agendaControllerObter, cancelarAgendamentoControllerCancelar } from '@/lib/api-client';
import { AgendaPage } from './agenda-page';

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
  });

  it('fecha o aviso de demonstração manualmente e automaticamente após dez segundos', () => {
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

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pelo paciente' }));
    expect(screen.getByText('✓ Confirmada')).toBeInTheDocument();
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

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelamento' }));
    expect(screen.getByText('Descreva o motivo do cancelamento.')).toBeInTheDocument();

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
});

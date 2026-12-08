import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  agendaControllerObter,
  agendamentosControllerObter,
  criarAgendamentoControllerCriar,
  remarcarAgendamentoControllerRemarcar,
} from '@/lib/api-client';
import type { HorarioDaAgendaDto, StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste } from './agendamento-detalhe/agendamento-de-teste';
import { linkDeRemarcacao } from './agendamento-detalhe/acoes/remarcar';
import { NovoAgendamentoPage } from './novo-agendamento-page';

const PROF_ANA = '00000000-0000-4000-a000-000000000010';
const CARLOS = '00000000-0000-4000-a000-000000000020';
const LUANA = '00000000-0000-4000-a000-000000000021';
const ORIGINAL = '00000000-0000-4000-a000-000000000201';
const DIA = '2026-10-08';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({
    status: 200,
    data: [
      { id: '00000000-0000-4000-a000-000000000020', nome: 'Carlos Souza Teste', dataNascimento: '1985-03-12' },
      { id: '00000000-0000-4000-a000-000000000021', nome: 'Luana Teste Silva', dataNascimento: '1992-07-25' },
    ],
  }),
  agendaControllerObter: vi.fn(),
  agendamentosControllerObter: vi.fn(),
  criarAgendamentoControllerCriar: vi.fn(),
  remarcarAgendamentoControllerRemarcar: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: '00000000-0000-4000-a000-000000000010', nome: 'Dra. Ana Lima' }],
  }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [{ id: 'serv-1', nome: 'Fisioterapia' }] }),
}));

function horario(hora: string, agendamento: HorarioDaAgendaDto['agendamento'] = null): HorarioDaAgendaDto {
  const [h, m] = hora.split(':').map(Number);
  const fim = `${String(m === 30 ? h + 1 : h).padStart(2, '0')}:${m === 30 ? '00' : '30'}`;
  return {
    inicio: new Date(`${DIA}T${hora}:00.000-03:00`).toISOString(),
    fim: new Date(`${DIA}T${fim}:00.000-03:00`).toISOString(),
    profissional: { id: PROF_ANA },
    servico: { id: 'serv-1' },
    clinica: { id: 'clin-1' },
    modalidade: 'PRESENCIAL',
    slotId: `slot-${hora}`,
    agendamento,
  };
}

/** Original de Carlos às 09:00 do dia; o 10:00 está livre e o 10:30 ocupado pela Luana. */
function cenario(status: StatusAgendamento = 'AGENDADO') {
  const original = agendamentoDeTeste({
    id: ORIGINAL,
    status,
    inicio: new Date(`${DIA}T09:00:00.000-03:00`).toISOString(),
    fim: new Date(`${DIA}T09:30:00.000-03:00`).toISOString(),
    profissional: { id: PROF_ANA },
    paciente: { id: CARLOS },
  });
  vi.mocked(agendamentosControllerObter).mockResolvedValue({ status: 200, data: original, headers: new Headers() });
  vi.mocked(agendaControllerObter).mockResolvedValue({
    status: 200,
    data: {
      data: DIA,
      temDisponibilidade: true,
      horarios: [
        horario('09:00', { id: ORIGINAL, status, paciente: { id: CARLOS }, tipoAtendimento: 'CONSULTA', linkSalaVirtual: null, encaixe: false, estudante: null }),
        horario('10:00'),
        horario('10:30', { id: 'ag-luana', status: 'AGENDADO', paciente: { id: LUANA }, tipoAtendimento: 'CONSULTA', linkSalaVirtual: null, encaixe: false, estudante: null }),
      ],
    },
    headers: new Headers(),
  });
  return original;
}

function renderizar(url: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <NovoAgendamentoPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const botaoRemarcar = () => screen.getByRole('button', { name: 'Confirmar remarcação' });

describe('T03 em modo remarcação (US-09)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T12:00:00.000Z'));
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('o link da T05 já leva paciente, profissional, dia e modalidade do original', () => {
    const original = cenario();
    expect(linkDeRemarcacao(original)).toBe(
      `/schedules/new?remarcar=${ORIGINAL}&paciente=${CARLOS}&profissional=${PROF_ANA}&data=${DIA}&modalidade=PRESENCIAL`,
    );
  });

  it('mostra o agendamento atual, trava o paciente e marca o horário atual', async () => {
    const original = cenario();
    renderizar(linkDeRemarcacao(original));

    expect(await screen.findByRole('heading', { name: 'Remarcar agendamento' })).toBeInTheDocument();
    expect(await screen.findByText(/Agendamento atual:/)).toHaveTextContent('Carlos Souza Teste em 08/10/2026 às 09:00');
    await waitFor(() => expect(screen.getByLabelText('Paciente')).toHaveValue(CARLOS));
    expect(screen.getByLabelText('Paciente')).toBeDisabled();
    expect(await screen.findByRole('button', { name: /09:00 Presencial horário atual/ })).toBeDisabled();
    expect(screen.queryByLabelText('Tipo de atendimento')).not.toBeInTheDocument();
  });

  it('Cenário: remarcação para horário livre — exige o motivo e mostra o link do novo agendamento', async () => {
    const original = cenario();
    vi.mocked(remarcarAgendamentoControllerRemarcar).mockResolvedValue({
      status: 201,
      data: agendamentoDeTeste({
        id: 'novo-1',
        status: 'AGENDADO',
        inicio: new Date(`${DIA}T10:00:00.000-03:00`).toISOString(),
        agendamentoOrigemId: ORIGINAL,
      }),
      headers: new Headers(),
    });
    renderizar(linkDeRemarcacao(original));

    fireEvent.click(await screen.findByRole('button', { name: /10:00 Presencial livre/ }));
    expect(botaoRemarcar()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Motivo da remarcação'), { target: { value: 'Solicitação do paciente' } });
    expect(botaoRemarcar()).toBeEnabled();
    fireEvent.click(botaoRemarcar());

    expect(await screen.findByText(/Agendamento remarcado para Carlos Souza Teste em 08\/10\/2026 às 10:00/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver novo agendamento' })).toHaveAttribute('href', '/schedules/appointments/novo-1');
    expect(remarcarAgendamentoControllerRemarcar).toHaveBeenCalledWith(ORIGINAL, {
      slotId: 'slot-10:00',
      motivo: 'Solicitação do paciente',
      modalidade: 'PRESENCIAL',
    });
    expect(criarAgendamentoControllerCriar).not.toHaveBeenCalled();
    expect(botaoRemarcar()).toBeDisabled();
  });

  it('motivo "Outro" exige a descrição', async () => {
    const original = cenario();
    renderizar(linkDeRemarcacao(original));

    fireEvent.click(await screen.findByRole('button', { name: /10:00 Presencial livre/ }));
    fireEvent.change(screen.getByLabelText('Motivo da remarcação'), { target: { value: 'Outro' } });
    expect(botaoRemarcar()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Descreva o motivo'), { target: { value: 'Chuva forte' } });
    expect(botaoRemarcar()).toBeEnabled();
  });

  it('Cenário: falha — horário ocupado mostra o erro da API e as sugestões', async () => {
    const original = cenario();
    vi.mocked(remarcarAgendamentoControllerRemarcar).mockResolvedValue({
      status: 409,
      data: {
        detail: 'Horário indisponível.',
        code: 'HORARIO_INDISPONIVEL',
        proximosHorariosLivres: [
          { slotId: 'slot-11:00', inicio: new Date(`${DIA}T11:00:00.000-03:00`).toISOString(), fim: '' },
        ],
      } as never,
      headers: new Headers(),
    });
    renderizar(linkDeRemarcacao(original));

    fireEvent.click(await screen.findByRole('button', { name: /10:00 Presencial livre/ }));
    fireEvent.change(screen.getByLabelText('Motivo da remarcação'), { target: { value: 'Solicitação do paciente' } });
    fireEvent.click(botaoRemarcar());

    expect(await screen.findByRole('alert')).toHaveTextContent('Horário indisponível.');
    expect(screen.getByRole('button', { name: '08/10/2026 11:00' })).toBeInTheDocument();
  });

  it('original que não pode mais ser remarcado mostra o aviso e não deixa confirmar', async () => {
    const original = cenario('CANCELADO');
    renderizar(linkDeRemarcacao(original));

    expect(await screen.findByText(/está como “Cancelado” e não pode mais ser remarcado/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /10:00 Presencial livre/ }));
    fireEvent.change(screen.getByLabelText('Motivo da remarcação'), { target: { value: 'Solicitação do paciente' } });
    expect(botaoRemarcar()).toBeDisabled();
  });
});

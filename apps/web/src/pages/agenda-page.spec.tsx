import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  agendaControllerObter,
  cadastroControllerListarPacientes,
  cadastroControllerListarServicos,
  cancelarAgendamentoControllerCancelar,
  confirmarAgendamentoControllerConfirmar,
  encaixeControllerCriar,
} from '@/lib/api-client';
import { emModoStandalone } from '@/lib/query-client';
import { AgendaPage, duracaoDaConsulta } from './agenda-page';
import type { HorarioDaAgendaDto } from '@/lib/api-client/models';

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

const perfilDoTeste = vi.hoisted(() => ({
  perfil: 'RECEPCAO' as 'RECEPCAO' | 'PROFISSIONAL',
  profissionalId: undefined as string | undefined,
}));

vi.mock('@/hooks/use-perfil', () => ({
  usePerfil: () => ({
    perfil: perfilDoTeste.perfil,
    profissionalId: perfilDoTeste.profissionalId,
    isLoading: false,
    isError: false,
    error: undefined,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  confirmarAgendamentoControllerConfirmar: vi.fn(),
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
  encaixeControllerCriar: vi.fn(),
}));

describe('AgendaPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(emModoStandalone).mockReturnValue(false);
    perfilDoTeste.perfil = 'RECEPCAO';
    perfilDoTeste.profissionalId = undefined;
  });

  describe('US-12 — Visualizar agenda do dia (DS-15)', () => {
    const FISIO = 'service-1';
    const AVALIACAO = 'service-2';

    function linha(hora: string, servico: string, agendamento: Record<string, unknown> | null) {
      const inicio = new Date(`2026-10-06T${hora}:00.000-03:00`);
      return {
        inicio: inicio.toISOString(),
        fim: new Date(inicio.getTime() + 30 * 60 * 1000).toISOString(),
        profissional: { id: 'prof-1' },
        servico: { id: servico },
        clinica: { id: 'clinic-1' },
        modalidade: 'PRESENCIAL',
        slotId: `slot-${hora}`,
        agendamento,
      };
    }

    afterEach(() => {
      vi.mocked(cadastroControllerListarServicos).mockResolvedValue({
        status: 200,
        data: [{ id: 'service-1', nome: 'Fisioterapia' }],
      } as never);
    });

    it('Cenário: profissional com duas agendas no dia — todas juntas, ordenadas, com serviço e estado', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-06T07:00:00.000-03:00'));
      vi.mocked(cadastroControllerListarServicos).mockResolvedValue({
        status: 200,
        data: [
          { id: FISIO, nome: 'Fisioterapia' },
          { id: AVALIACAO, nome: 'Avaliação Funcional' },
        ],
      } as never);
      vi.mocked(agendaControllerObter).mockResolvedValueOnce(
        respostaDaAgenda({
          data: '2026-10-06',
          temDisponibilidade: true,
          horarios: [
            linha('08:00', FISIO, {
              id: 'ag-carlos',
              status: 'CHEGOU',
              paciente: { id: '00000000-0000-4000-a000-000000000020' },
              tipoAtendimento: 'CONSULTA',
              linkSalaVirtual: null,
            }),
            linha('08:30', FISIO, null),
            linha('14:00', AVALIACAO, {
              id: 'ag-luana',
              status: 'AGENDADO',
              paciente: { id: '00000000-0000-4000-a000-000000000021' },
              tipoAtendimento: 'AVALIACAO',
              linkSalaVirtual: null,
            }),
          ],
        }),
      );
      renderizarAgenda();

      const titulo = await screen.findByRole('heading', { level: 2, name: /Dra\. Camila Andrade Rocha/ });
      expect(titulo).toHaveTextContent('Fisioterapia · Avaliação Funcional');

      const carlos = screen.getByText('Carlos Souza Teste').closest('article')!;
      expect(carlos).toHaveTextContent('Fisioterapia · Primeira consulta');
      expect(within(carlos).getByText('Chegou')).toBeInTheDocument();

      const luana = screen.getByText('Luana Teste Silva').closest('article')!;
      expect(luana).toHaveTextContent('Avaliação Funcional · Avaliação');
      expect(within(luana).getByText('Aguardando confirmação')).toBeInTheDocument();

      // Ordem do dia: 08:00 (Fisioterapia), 08:30 livre (Fisioterapia), 14:00 (Avaliação Funcional).
      const inicios = [...document.querySelectorAll('.agenda-time-column p:first-child')].map((p) => p.textContent);
      expect(inicios).toEqual(['08:00', '08:30', '14:00']);
      expect(screen.getByText('Disponível para agendamento').parentElement).toHaveTextContent('Fisioterapia');
    });

    it('com um só serviço, o serviço fica só no cabeçalho', async () => {
      renderizarAgenda();
      const carlos = (await screen.findByText('Carlos Souza Teste')).closest('article')!;
      expect(carlos).toHaveTextContent('Primeira consulta');
      expect(carlos).not.toHaveTextContent('Fisioterapia ·');
    });

    it('Cenário: falha — dia sem disponibilidade mostra mensagem clara', async () => {
      vi.mocked(agendaControllerObter).mockResolvedValueOnce(
        respostaDaAgenda({ data: '2026-10-11', temDisponibilidade: false, horarios: [] }),
      );
      renderizarAgenda();
      expect(await screen.findByText('Nenhuma disponibilidade cadastrada para este dia')).toBeInTheDocument();
    });
  });

  it('US-01: o atalho "Disponibilidade" leva para a T09', () => {
    renderizarAgenda();
    expect(screen.getByRole('link', { name: 'Disponibilidade' })).toHaveAttribute('href', '/schedules/availability');
  });

  it('o profissional só pede a própria agenda, desde a primeira busca', async () => {
    perfilDoTeste.perfil = 'PROFISSIONAL';
    perfilDoTeste.profissionalId = 'prof-1';
    vi.mocked(agendaControllerObter).mockClear();
    renderizarAgenda();

    await screen.findByText('Carlos Souza Teste');
    expect(agendaControllerObter).toHaveBeenCalledWith(expect.objectContaining({ profissionalId: 'prof-1' }));
    expect(agendaControllerObter).not.toHaveBeenCalledWith(expect.objectContaining({ profissionalId: undefined }));
  });

  it('profissional sem profissionalId vinculado vê o estado vazio e não busca a agenda de todos', async () => {
    perfilDoTeste.perfil = 'PROFISSIONAL';
    perfilDoTeste.profissionalId = undefined;
    vi.mocked(agendaControllerObter).mockClear();
    renderizarAgenda();

    expect(await screen.findByText('Usuário sem profissional vinculado')).toBeInTheDocument();
    expect(agendaControllerObter).not.toHaveBeenCalled();
  });

  it('apagar a data no seletor mantém o dia atual', async () => {
    renderizarAgenda();
    await screen.findByText('Carlos Souza Teste');
    const antes = (screen.getByLabelText('Data da agenda') as HTMLInputElement).value;

    fireEvent.change(screen.getByLabelText('Data da agenda'), { target: { value: '' } });

    expect(screen.getByLabelText('Data da agenda')).toHaveValue(antes);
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

  it('mostra a grade da agenda real, com o horário livre e o link para agendar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T10:00:00.000-03:00')); // antes dos horários do mock (23/11)
    renderizarAgenda();

    expect(screen.getByRole('heading', { name: 'Agenda de atendimentos' })).toBeInTheDocument();
    expect(await screen.findByText('Carlos Souza Teste')).toBeInTheDocument();
    expect(screen.getByText('Disponível para agendamento')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agendar neste horário' })).toBeInTheDocument();
    expect(screen.getAllByText('Dra. Camila Andrade Rocha').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/consultas de 30 minutos/)).toBeInTheDocument();

    // Com dados reais não há aviso de demonstração.
    expect(screen.queryByText(/Dados de demonstração carregados/i)).not.toBeInTheDocument();
  });

  it('horário livre que já passou aparece como encerrado, sem o link para agendar', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-23T10:00:00.000-03:00')); // depois do livre das 09:00 (Recife)
    renderizarAgenda();

    expect(await screen.findByText('Horário encerrado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Agendar neste horário' })).not.toBeInTheDocument();
  });

  it('US-04: "Confirmar presença" de agendamento real abre a janela e grava na API com o canal', async () => {
    vi.mocked(confirmarAgendamentoControllerConfirmar).mockResolvedValue({
      status: 200,
      data: { id: 'appointment-1', status: 'CONFIRMADO' } as never,
      headers: new Headers(),
    });
    renderizarAgenda();

    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar presença' }));
    const janela = screen.getByRole('dialog', { name: 'Confirmar presença?' });
    expect(within(janela).getByRole('combobox')).toHaveValue('TELEFONE');
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar presença' }));

    expect(await screen.findByText('Presença confirmada.')).toBeInTheDocument();
    expect(confirmarAgendamentoControllerConfirmar).toHaveBeenCalledWith('appointment-1', {
      canal: 'TELEFONE',
      observacao: undefined,
    });
    expect(screen.queryByRole('dialog', { name: 'Confirmar presença?' })).not.toBeInTheDocument();
  });

  it('US-04: erro da API (ex.: agendamento cancelado em outra tela) aparece na janela', async () => {
    vi.mocked(confirmarAgendamentoControllerConfirmar).mockResolvedValue({
      status: 409,
      data: { detail: 'Agendamento cancelado não pode ser confirmado.' } as never,
      headers: new Headers(),
    });
    renderizarAgenda();

    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar presença' }));
    const janela = screen.getByRole('dialog', { name: 'Confirmar presença?' });
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar presença' }));

    expect(await within(janela).findByRole('alert')).toHaveTextContent('Agendamento cancelado não pode ser confirmado.');
  });

  it('DS-42: "Só aguardando confirmação" esconde horários livres e mostra só os AGENDADO', async () => {
    renderizarAgenda();
    expect(await screen.findByText('Carlos Souza Teste')).toBeInTheDocument();
    expect(screen.getByText('Horário encerrado')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Só aguardando confirmação' }));

    expect(screen.getByText('Carlos Souza Teste')).toBeInTheDocument();
    expect(screen.queryByText('Horário encerrado')).not.toBeInTheDocument();
  });

  it('na demonstração, "Confirmar presença" muda o status só na tela', () => {
    vi.mocked(emModoStandalone).mockReturnValue(true);
    vi.mocked(confirmarAgendamentoControllerConfirmar).mockClear();
    renderizarAgenda();

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar presença' }));
    expect(screen.getAllByText('Confirmado').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('status')).toHaveTextContent('Presença confirmada.');
    expect(confirmarAgendamentoControllerConfirmar).not.toHaveBeenCalled();
  });

  describe('T10 — Encaixe (US-13)', () => {
    async function abrirEncaixe() {
      renderizarAgenda();
      await screen.findByText('Carlos Souza Teste');
      fireEvent.click(screen.getByRole('button', { name: 'Fazer encaixe' }));
      return screen.getByRole('dialog', { name: 'Novo encaixe' });
    }

    async function preencher(janela: HTMLElement, campos: { autorizadoPor?: string } = {}) {
      await within(janela).findByRole('option', { name: /Carlos Souza Teste/ });
      fireEvent.change(within(janela).getByLabelText('Paciente do encaixe'), {
        target: { value: '00000000-0000-4000-a000-000000000020' },
      });
      fireEvent.change(within(janela).getByLabelText('Horário do encaixe'), { target: { value: '10:30' } });
      fireEvent.change(within(janela).getByLabelText('Motivo do encaixe'), { target: { value: 'Dor aguda' } });
      if (campos.autorizadoPor !== undefined) {
        fireEvent.change(within(janela).getByLabelText('Quem autorizou o encaixe'), {
          target: { value: campos.autorizadoPor },
        });
      }
    }

    beforeEach(() => {
      vi.mocked(encaixeControllerCriar).mockReset();
      vi.mocked(cadastroControllerListarPacientes).mockResolvedValue({
        status: 200,
        data: [{ id: '00000000-0000-4000-a000-000000000020', nome: 'Carlos Souza Teste', dataNascimento: '1985-03-12' }],
        headers: new Headers(),
      } as never);
    });

    it('com dados reais, "Fazer encaixe" está habilitado e abre a T10 no profissional e dia da agenda', async () => {
      perfilDoTeste.perfil = 'PROFISSIONAL';
      perfilDoTeste.profissionalId = 'prof-1';
      const janela = await abrirEncaixe();

      expect(within(janela).getByLabelText('Profissional do encaixe')).toHaveValue('prof-1');
      expect(within(janela).getByLabelText('Profissional do encaixe')).toBeDisabled();
      expect(within(janela).getByLabelText('Data do encaixe')).toHaveAttribute('type', 'date');
    });

    it('Cenário: falha — sem informar quem autorizou, não chama a API e mostra a mensagem do Gherkin', async () => {
      const janela = await abrirEncaixe();
      fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar encaixe' }));
      expect(within(janela).getByRole('alert')).toHaveTextContent('Preencha paciente, profissional, data, horário e motivo.');

      await preencher(janela, { autorizadoPor: '   ' });
      fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar encaixe' }));

      expect(within(janela).getByRole('alert')).toHaveTextContent('Informe quem autorizou o encaixe');
      expect(encaixeControllerCriar).not.toHaveBeenCalled();
    });

    it('Cenário: encaixe autorizado — grava na API, fecha a janela e atualiza a agenda', async () => {
      vi.mocked(encaixeControllerCriar).mockResolvedValue({
        status: 201,
        data: { id: 'encaixe-1', encaixe: true } as never,
        headers: new Headers(),
      });
      const janela = await abrirEncaixe();
      fireEvent.change(within(janela).getByLabelText('Profissional do encaixe'), { target: { value: 'prof-1' } });
      await preencher(janela, { autorizadoPor: '  Dra. Camila  ' });
      fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar encaixe' }));

      expect(await screen.findByText('Encaixe registrado.')).toBeInTheDocument();
      expect(encaixeControllerCriar).toHaveBeenCalledWith({
        pacienteId: '00000000-0000-4000-a000-000000000020',
        profissionalId: 'prof-1',
        data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        hora: '10:30',
        tipoAtendimento: 'CONSULTA',
        autorizadoPor: 'Dra. Camila',
        motivo: 'Dor aguda',
      });
      expect(screen.queryByRole('dialog', { name: 'Novo encaixe' })).not.toBeInTheDocument();
    });

    it('Cenário: falha — limite do turno atingido mostra a mensagem da API na janela', async () => {
      vi.mocked(encaixeControllerCriar).mockResolvedValue({
        status: 409,
        data: { detail: 'Limite de encaixes do turno atingido', code: 'LIMITE_ENCAIXES_TURNO' } as never,
        headers: new Headers(),
      });
      const janela = await abrirEncaixe();
      fireEvent.change(within(janela).getByLabelText('Profissional do encaixe'), { target: { value: 'prof-1' } });
      await preencher(janela, { autorizadoPor: 'Dra. Camila' });
      fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar encaixe' }));

      expect(await within(janela).findByRole('alert')).toHaveTextContent('Limite de encaixes do turno atingido');
      expect(screen.getByRole('dialog', { name: 'Novo encaixe' })).toBeInTheDocument();
    });

    it('agendamento de encaixe aparece com o selo ENCAIXE na linha', async () => {
      vi.mocked(agendaControllerObter).mockResolvedValueOnce(
        respostaDaAgenda({
          data: '2026-11-23',
          temDisponibilidade: true,
          horarios: [
            {
              inicio: '2026-11-23T13:30:00.000Z',
              fim: '2026-11-23T14:00:00.000Z',
              profissional: { id: 'prof-1' },
              servico: { id: 'service-1' },
              clinica: { id: 'clinic-1' },
              modalidade: 'PRESENCIAL',
              slotId: null,
              agendamento: {
                id: 'encaixe-1',
                status: 'AGENDADO',
                paciente: { id: '00000000-0000-4000-a000-000000000020' },
                tipoAtendimento: 'CONSULTA',
                linkSalaVirtual: null,
                encaixe: true,
              },
            },
          ],
        }),
      );
      renderizarAgenda();

      const linha = (await screen.findByText('Carlos Souza Teste')).closest('article')!;
      expect(within(linha).getByText('ENCAIXE')).toBeInTheDocument();
    });

    it('na demonstração, valida e fecha sem chamar a API', async () => {
      vi.mocked(emModoStandalone).mockReturnValue(true);
      renderizarAgenda();
      fireEvent.click(screen.getByRole('button', { name: 'Fazer encaixe' }));
      const janela = screen.getByRole('dialog', { name: 'Novo encaixe' });
      await preencher(janela, { autorizadoPor: 'Dra. Camila' });
      fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar encaixe' }));

      expect(screen.queryByRole('dialog', { name: 'Novo encaixe' })).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Encaixe registrado.');
      expect(encaixeControllerCriar).not.toHaveBeenCalled();
    });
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
              estudante: null,
              encaixe: false,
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

  it('identifica o paciente que escolheu o remoto, com o selo e o link da sala (US-10)', async () => {
    const base = {
      fim: '2026-11-23T17:30:00.000Z',
      profissional: { id: 'prof-1' },
      servico: { id: 'service-1' },
      clinica: { id: 'clinic-1' },
      tipoAtendimento: 'CONSULTA',
    };
    vi.mocked(agendaControllerObter).mockResolvedValueOnce({
      status: 200,
      data: {
        data: '2026-11-23',
        temDisponibilidade: true,
        horarios: [
          {
            ...base,
            inicio: '2026-11-23T17:00:00.000Z',
            modalidade: 'REMOTO',
            slotId: 'slot-remoto',
            agendamento: {
              id: '00000000-0000-4000-a000-0000000009b1',
              status: 'AGENDADO',
              paciente: { id: '00000000-0000-4000-a000-000000000021' },
              tipoAtendimento: 'CONSULTA',
              linkSalaVirtual: 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-9',
              estudante: null,
              encaixe: false,
            },
          },
          {
            ...base,
            inicio: '2026-11-23T12:00:00.000Z',
            fim: '2026-11-23T12:30:00.000Z',
            modalidade: 'PRESENCIAL',
            slotId: 'slot-presencial',
            agendamento: {
              id: '00000000-0000-4000-a000-0000000009b2',
              status: 'AGENDADO',
              paciente: { id: '00000000-0000-4000-a000-000000000022' },
              tipoAtendimento: 'CONSULTA',
              linkSalaVirtual: null,
              estudante: null,
              encaixe: false,
            },
          },
        ],
      },
      headers: new Headers(),
    });
    renderizarAgenda();

    const remoto = (await screen.findByRole('link', { name: 'Luana Teste Silva' })).closest('article') as HTMLElement;
    expect(within(remoto).getByText('Remoto')).toBeInTheDocument();
    expect(within(remoto).getByRole('link', { name: /Entrar na sala virtual/ })).toHaveAttribute(
      'href',
      'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-9',
    );
    const presenciais = screen.getAllByRole('article').filter((a) => a !== remoto);
    expect(presenciais).toHaveLength(1);
    expect(within(presenciais[0]).queryByText('Remoto')).not.toBeInTheDocument();
    expect(within(presenciais[0]).queryByRole('link', { name: /Entrar na sala/ })).not.toBeInTheDocument();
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

  it('mostra o sábado como "SÁB." no cabeçalho do dia', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-10T10:00:00.000-03:00'));
    renderizarAgenda();

    expect(await screen.findByText('SÁB. 10 DE OUT')).toBeInTheDocument();
  });
});

describe('duracaoDaConsulta', () => {
  const slot = (inicio: string, fim: string, slotId: string | null = 's') =>
    ({ inicio, fim, slotId }) as unknown as HorarioDaAgendaDto;

  it('uma duração só', () => {
    expect(duracaoDaConsulta([slot('2026-11-23T11:00:00Z', '2026-11-23T11:30:00Z')])).toBe('30');
  });

  it('dia com durações misturadas mostra todas, não só a do primeiro slot', () => {
    expect(
      duracaoDaConsulta([
        slot('2026-11-23T11:00:00Z', '2026-11-23T11:30:00Z'),
        slot('2026-11-23T12:00:00Z', '2026-11-23T12:50:00Z'),
        slot('2026-11-23T13:00:00Z', '2026-11-23T13:30:00Z'),
      ]),
    ).toBe('30 e 50');
  });

  it('encaixe (sem slot) não conta; sem slot nenhum, null', () => {
    expect(duracaoDaConsulta([slot('2026-11-23T11:00:00Z', '2026-11-23T11:20:00Z', null)])).toBeNull();
  });
});

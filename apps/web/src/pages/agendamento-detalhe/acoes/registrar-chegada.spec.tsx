import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter, registrarChegadaControllerRegistrar } from '@/lib/api-client';
import type { StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste, ID_DE_TESTE } from '../agendamento-de-teste';
import { AgendamentoDetalhePage } from '../agendamento-detalhe-page';
import { ACOES_DO_DETALHE } from './index';
import { DICA_REMOTO, MOTIVO_FORA_DO_DIA } from './registrar-chegada';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  registrarChegadaControllerRegistrar: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [] }),
}));

/** O Gherkin da US-05: hoje é 06/10/2026 e o agendamento é às 09:00 (Recife). */
const HOJE_08_50 = new Date('2026-10-06T08:50:00.000-03:00');

function comStatus(status: StatusAgendamento, extra = {}) {
  vi.mocked(agendamentosControllerObter).mockResolvedValue({
    status: 200,
    data: agendamentoDeTeste({ status, ...extra }),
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

async function botaoRegistrarChegada() {
  await screen.findByRole('heading', { level: 1 });
  return screen.queryByRole('button', { name: /registrar chegada/i });
}

describe('Ação Registrar chegada na T05 (US-05)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(HOJE_08_50);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(registrarChegadaControllerRegistrar).mockReset();
  });

  it('está registrada na lista de ações da T05', () => {
    expect(ACOES_DO_DETALHE.map((acao) => acao.id)).toContain('registrar-chegada');
  });

  it('Cenário: registra a chegada no dia do agendamento e a tela passa para "Chegou"', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(registrarChegadaControllerRegistrar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({
        status: 'CHEGOU',
        chegadaEm: '2026-10-06T11:50:00.000Z',
        historico: [
          ...agendamentoDeTeste().historico,
          {
            id: 'h3',
            statusAnterior: 'CONFIRMADO',
            statusNovo: 'CHEGOU',
            em: '2026-10-06T11:50:00.000Z',
            responsavelId: '00000000-0000-4000-a000-000000000040',
            observacao: null,
          },
        ],
      }),
      headers: new Headers(),
    });
    renderizar();

    const botao = await botaoRegistrarChegada();
    expect(botao).toBeEnabled();
    fireEvent.click(botao!);

    expect(await screen.findByLabelText('Estado: Chegou')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Chegada registrada às 08:50.');
    expect(screen.getByText('Confirmado → Chegou')).toBeInTheDocument();
    expect(registrarChegadaControllerRegistrar).toHaveBeenCalledWith(ID_DE_TESTE, {});
    // Depois da chegada, o botão some: CHEGOU não aceita outra chegada.
    expect(screen.queryByRole('button', { name: /registrar chegada/i })).not.toBeInTheDocument();
  });

  it('fica liberado também para agendamento ainda não confirmado (AGENDADO)', async () => {
    comStatus('AGENDADO');
    renderizar();

    expect(await botaoRegistrarChegada()).toBeEnabled();
  });

  it('Cenário: fica desabilitado, com o motivo, quando o agendamento não é para hoje', async () => {
    vi.setSystemTime(new Date('2026-10-05T10:00:00.000-03:00'));
    comStatus('CONFIRMADO');
    renderizar();

    const botao = await botaoRegistrarChegada();
    expect(botao).toBeDisabled();
    expect(botao).toHaveAccessibleDescription(MOTIVO_FORA_DO_DIA);
  });

  it.each<StatusAgendamento>(['CANCELADO', 'FALTOU', 'REMARCADO', 'CHEGOU', 'EM_ATENDIMENTO', 'REALIZADO'])(
    'Cenário: não aparece para agendamento %s',
    async (status) => {
      comStatus(status);
      renderizar();

      expect(await botaoRegistrarChegada()).not.toBeInTheDocument();
    },
  );

  it('mostra a mensagem da API quando o backend bloqueia (ex.: cancelado em outra aba)', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(registrarChegadaControllerRegistrar).mockRejectedValue({
      status: 409,
      code: 'CHEGADA_NAO_PERMITIDA',
      detail: 'Agendamento cancelado não aceita chegada.',
    });
    renderizar();
    await botaoRegistrarChegada();

    // A segunda leitura (depois do erro) traz o estado real: foi cancelado em outra aba.
    comStatus('CANCELADO');
    fireEvent.click((await botaoRegistrarChegada())!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Agendamento cancelado não aceita chegada.');
    expect(await screen.findByLabelText('Estado: Cancelado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /registrar chegada/i })).not.toBeInTheDocument();
  });

  it('mostra mensagem genérica quando a falha não traz detalhe', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(registrarChegadaControllerRegistrar).mockRejectedValue(new TypeError('Failed to fetch'));
    renderizar();

    fireEvent.click((await botaoRegistrarChegada())!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível completar a ação. Tente novamente.');
  });

  describe('atendimento remoto (US-10): a chegada é a entrada na sessão', () => {
    it('mostra "Registrar entrada na sessão" com a dica do remoto', async () => {
      comStatus('CONFIRMADO', { modalidade: 'REMOTO' });
      renderizar();

      await screen.findByRole('heading', { level: 1 });
      expect(screen.getByRole('button', { name: /registrar entrada na sessão/i })).toBeEnabled();
      expect(screen.queryByRole('button', { name: /registrar chegada/i })).not.toBeInTheDocument();
      expect(screen.getByText(DICA_REMOTO)).toBeInTheDocument();
    });

    it('registra pela mesma rota de chegada e confirma "Entrada na sessão registrada"', async () => {
      comStatus('CONFIRMADO', { modalidade: 'REMOTO' });
      vi.mocked(registrarChegadaControllerRegistrar).mockResolvedValue({
        status: 200,
        data: agendamentoDeTeste({ status: 'CHEGOU', modalidade: 'REMOTO', chegadaEm: '2026-10-06T11:50:00.000Z' }),
        headers: new Headers(),
      });
      renderizar();

      fireEvent.click(await screen.findByRole('button', { name: /registrar entrada na sessão/i }));

      expect(await screen.findByText('Entrada na sessão registrada às 08:50.')).toBeInTheDocument();
      expect(registrarChegadaControllerRegistrar).toHaveBeenCalledWith(ID_DE_TESTE, {});
    });

    it('presencial continua "Registrar chegada", sem a dica do remoto', async () => {
      comStatus('CONFIRMADO');
      renderizar();

      expect(await botaoRegistrarChegada()).toBeEnabled();
      expect(screen.queryByText(DICA_REMOTO)).not.toBeInTheDocument();
    });
  });
});

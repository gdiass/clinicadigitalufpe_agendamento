import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter, registrarFaltaControllerRegistrar } from '@/lib/api-client';
import type { StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste, ID_DE_TESTE } from '../agendamento-de-teste';
import { AgendamentoDetalhePage } from '../agendamento-detalhe-page';
import { ACOES_DO_DETALHE } from './index';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  registrarChegadaControllerRegistrar: vi.fn(),
  registrarFaltaControllerRegistrar: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({ status: 200, data: [] }),
}));

/** Gherkin da US-07: agendamento CONFIRMADO hoje às 09:00 (Recife). */
const DEPOIS_DO_HORARIO = new Date('2026-10-06T09:20:00.000-03:00');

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

async function botaoRegistrarFalta() {
  await screen.findByRole('heading', { level: 1 });
  return screen.queryByRole('button', { name: /registrar falta/i });
}

async function abrirJanela() {
  fireEvent.click((await botaoRegistrarFalta())!);
  return screen.getByRole('dialog', { name: 'Registrar falta?' });
}

describe('T07 — Registrar falta (US-07)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(DEPOIS_DO_HORARIO);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('está registrada na lista de ações da T05', () => {
    expect(ACOES_DO_DETALHE.map((acao) => acao.id)).toContain('registrar-falta');
  });

  it('Cenário: paciente não compareceu — registra com motivo "Não informado" e a tela passa para Faltou', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(registrarFaltaControllerRegistrar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ status: 'FALTOU' }),
      headers: new Headers(),
    });
    renderizar();

    const janela = await abrirJanela();
    expect(within(janela).getByRole('combobox')).toHaveValue('Não informado');
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar falta' }));

    expect(await screen.findByLabelText('Estado: Faltou')).toBeInTheDocument();
    expect(registrarFaltaControllerRegistrar).toHaveBeenCalledWith(ID_DE_TESTE, { motivo: 'Não informado' });
    expect(screen.getByRole('alert')).toHaveTextContent('Falta registrada.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /registrar falta/i })).not.toBeInTheDocument();
  });

  it('com "Outro", exige a descrição e envia o texto digitado', async () => {
    comStatus('AGENDADO');
    vi.mocked(registrarFaltaControllerRegistrar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ status: 'FALTOU' }),
      headers: new Headers(),
    });
    renderizar();

    const janela = await abrirJanela();
    fireEvent.change(within(janela).getByRole('combobox'), { target: { value: 'Outro' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar falta' }));
    expect(within(janela).getByRole('alert')).toHaveTextContent('Descreva o motivo da ausência.');
    expect(registrarFaltaControllerRegistrar).not.toHaveBeenCalled();

    fireEvent.change(within(janela).getByRole('textbox'), { target: { value: '  Chuva forte  ' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar falta' }));

    await waitFor(() =>
      expect(registrarFaltaControllerRegistrar).toHaveBeenCalledWith(ID_DE_TESTE, { motivo: 'Chuva forte' }),
    );
  });

  it('fica desabilitado antes do horário marcado, com a hora em que libera', async () => {
    vi.setSystemTime(new Date('2026-10-06T08:30:00.000-03:00'));
    comStatus('CONFIRMADO');
    renderizar();

    const botao = await botaoRegistrarFalta();
    expect(botao).toBeDisabled();
    expect(botao).toHaveAccessibleDescription('Disponível a partir das 09:00.');
  });

  it('mostra a data junto da hora quando o agendamento é de outro dia', async () => {
    vi.setSystemTime(new Date('2026-10-05T15:00:00.000-03:00'));
    comStatus('CONFIRMADO');
    renderizar();

    const botao = await botaoRegistrarFalta();
    expect(botao).toBeDisabled();
    expect(botao).toHaveAccessibleDescription('Disponível a partir de 06/10/2026, às 09:00.');
  });

  it('libera sozinho quando o horário chega, sem recarregar a tela', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2026-10-06T08:59:50.000-03:00'));
    comStatus('CONFIRMADO');
    renderizar();

    // A consulta resolve em microtarefas; espera a tela sem avançar o relógio.
    await act(async () => {
      await Promise.resolve();
    });
    const botao = await botaoRegistrarFalta();
    expect(botao).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });

    expect(screen.getByRole('button', { name: /registrar falta/i })).toBeEnabled();
  });

  it.each<StatusAgendamento>(['CHEGOU', 'EM_ATENDIMENTO', 'REALIZADO', 'FALTOU', 'CANCELADO', 'REMARCADO'])(
    'não aparece para agendamento %s',
    async (status) => {
      comStatus(status);
      renderizar();

      expect(await botaoRegistrarFalta()).not.toBeInTheDocument();
    },
  );

  it('Cenário: falha — mostra a mensagem da API quando o paciente chegou em outra tela', async () => {
    comStatus('CONFIRMADO');
    vi.mocked(registrarFaltaControllerRegistrar).mockRejectedValue({
      status: 409,
      code: 'CHEGADA_JA_REGISTRADA',
      detail: 'Paciente com chegada registrada não pode ser marcado como ausente.',
    });
    renderizar();

    const janela = await abrirJanela();
    comStatus('CHEGOU');
    fireEvent.click(within(janela).getByRole('button', { name: 'Confirmar falta' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Paciente com chegada registrada não pode ser marcado como ausente.',
    );
    expect(await screen.findByLabelText('Estado: Chegou')).toBeInTheDocument();
  });

  it('fecha a janela com Voltar e com Esc, sem registrar nada', async () => {
    comStatus('CONFIRMADO');
    renderizar();

    const janela = await abrirJanela();
    fireEvent.click(within(janela).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await abrirJanela();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(registrarFaltaControllerRegistrar).not.toHaveBeenCalled();
  });

  it('não tira o cursor de quem está digitando quando o relógio da tela atualiza', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(DEPOIS_DO_HORARIO);
    comStatus('CONFIRMADO');
    renderizar();
    await act(async () => {
      await Promise.resolve();
    });

    const janela = await abrirJanela();
    fireEvent.change(within(janela).getByRole('combobox'), { target: { value: 'Outro' } });
    const descricao = within(janela).getByRole('textbox');
    descricao.focus();

    // O botão "Registrar falta" se redesenha a cada 30 s (useAgora); o foco tem que ficar na descrição.
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });

    expect(descricao).toHaveFocus();
  });
});

import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { agendamentosControllerObter } from '@/lib/api-client';
import type { AcaoDoDetalhe, AcaoDoDetalheProps } from './acoes';
import { AgendamentoDetalhePage } from './agendamento-detalhe-page';
import { agendamentoDeTeste, ID_DE_TESTE as ID } from './agendamento-de-teste';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendamentosControllerObter: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: 'prof-1', nome: 'Dra. Ana Lima' }],
  }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: 'serv-1', nome: 'Fisioterapia' }],
  }),
}));

function renderizar(acoes: AcaoDoDetalhe[] = [], id = ID) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/schedules/appointments/${id}`]}>
        <Routes>
          <Route path="/schedules/appointments/:id" element={<AgendamentoDetalhePage acoes={acoes} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

describe('AgendamentoDetalhePage (T05)', () => {
  beforeEach(() => {
    vi.mocked(agendamentosControllerObter).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste(),
      headers: new Headers(),
    });
  });

  it('mostra paciente, estado e dados do agendamento', async () => {
    renderizar();

    expect(await screen.findByRole('heading', { level: 1, name: 'Carlos Souza Teste' })).toBeInTheDocument();
    expect(screen.getByLabelText('Estado: Confirmado')).toBeInTheDocument();
    expect(await screen.findByText('Dra. Ana Lima')).toBeInTheDocument();
    expect(await screen.findByText('Fisioterapia')).toBeInTheDocument();
    expect(screen.getByText('09:00 – 09:30')).toBeInTheDocument();
    expect(screen.getByText('Dor lombar')).toBeInTheDocument();
    expect(agendamentosControllerObter).toHaveBeenCalledWith(ID);
  });

  it('mostra o histórico de status em ordem, com observação', async () => {
    renderizar();

    const historico = await screen.findByRole('list', { name: 'Histórico de status' });
    const itens = within(historico).getAllByRole('listitem');
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent('Criado como Aguardando confirmação');
    expect(itens[1]).toHaveTextContent('Aguardando confirmação → Confirmado');
    expect(itens[1]).toHaveTextContent('Confirmado por telefone');
  });

  it('mostra a área de ações vazia quando nenhuma ação está registrada', async () => {
    renderizar();

    expect(await screen.findByText('Nenhuma ação disponível.')).toBeInTheDocument();
  });

  it('renderiza cada ação registrada e atualiza a tela com o agendamento devolvido', async () => {
    function AcaoFalsa({ agendamento, onConcluida }: AcaoDoDetalheProps) {
      return (
        <button type="button" onClick={() => onConcluida({ ...agendamento, status: 'CHEGOU' }, 'Ação feita.')}>
          Ação falsa
        </button>
      );
    }
    const queryClient = renderizar([{ id: 'falsa', Componente: AcaoFalsa }]);
    const invalidar = vi.spyOn(queryClient, 'invalidateQueries');

    fireEvent.click(await screen.findByRole('button', { name: 'Ação falsa' }));

    expect(await screen.findByLabelText('Estado: Chegou')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Ação feita.');
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['agenda'] });
  });

  it('mostra a mensagem de erro que a ação reportar', async () => {
    function AcaoQueFalha({ onErro }: AcaoDoDetalheProps) {
      return (
        <button type="button" onClick={() => onErro('Deu errado.')}>
          Falhar
        </button>
      );
    }
    renderizar([{ id: 'falha', Componente: AcaoQueFalha }]);

    fireEvent.click(await screen.findByRole('button', { name: 'Falhar' }));

    expect(screen.getByRole('alert')).toHaveTextContent('Deu errado.');
  });

  it('mostra "Agendamento não encontrado" no 404, sem botão de tentar de novo', async () => {
    vi.mocked(agendamentosControllerObter).mockRejectedValue({ status: 404, detail: 'Agendamento não encontrado.' });

    renderizar();

    expect(await screen.findByText('Agendamento não encontrado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tentar novamente/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /voltar para a agenda/i })).toHaveAttribute('href', '/schedules/home');
  });

  it('oferece tentar de novo em erro inesperado', async () => {
    vi.mocked(agendamentosControllerObter).mockRejectedValue({ status: 500, detail: 'Erro interno.' });

    renderizar();

    expect(await screen.findByText('Não foi possível carregar o agendamento')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
  });

  it('mostra hora de chegada e link para o agendamento original quando existem', async () => {
    vi.mocked(agendamentosControllerObter).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({
        status: 'CHEGOU',
        chegadaEm: '2026-10-06T11:50:00.000Z',
        agendamentoOrigemId: '00000000-0000-4000-a000-000000000999',
      }),
      headers: new Headers(),
    });

    renderizar();

    expect(await screen.findByText('06/10/2026, 08:50')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'agendamento original' })).toHaveAttribute(
      'href',
      '/schedules/appointments/00000000-0000-4000-a000-000000000999',
    );
  });

  it('não leva o feedback da ação para outro agendamento ao seguir o link do agendamento original', async () => {
    const ORIGINAL = '00000000-0000-4000-a000-000000000999';
    vi.mocked(agendamentosControllerObter).mockImplementation(async (idPedido: string) => ({
      status: 200,
      data:
        idPedido === ORIGINAL
          ? agendamentoDeTeste({ id: ORIGINAL, status: 'REMARCADO' })
          : agendamentoDeTeste({ agendamentoOrigemId: ORIGINAL }),
      headers: new Headers(),
    }));
    function AcaoFalsa({ agendamento, onConcluida }: AcaoDoDetalheProps) {
      return (
        <button type="button" onClick={() => onConcluida({ ...agendamento, status: 'CHEGOU' }, 'Chegada registrada às 08:50.')}>
          Ação falsa
        </button>
      );
    }
    renderizar([{ id: 'falsa', Componente: AcaoFalsa }]);

    fireEvent.click(await screen.findByRole('button', { name: 'Ação falsa' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Chegada registrada às 08:50.');

    fireEvent.click(screen.getByRole('link', { name: 'agendamento original' }));

    expect(await screen.findByLabelText('Estado: Remarcado')).toBeInTheDocument();
    expect(screen.queryByText('Chegada registrada às 08:50.')).not.toBeInTheDocument();
  });

  describe('atendimento remoto (US-10)', () => {
    it('mostra a modalidade Remoto e o link da sala virtual, que abre em nova aba', async () => {
      vi.mocked(agendamentosControllerObter).mockResolvedValue({
        status: 200,
        data: agendamentoDeTeste({ modalidade: 'REMOTO', salaVirtual: { id: 'sala-1', link: 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-1' } }),
        headers: new Headers(),
      });
      renderizar();

      expect(await screen.findByText(/atendimento remoto/)).toBeInTheDocument();
      expect(screen.getByText('Remoto')).toBeInTheDocument();
      const link = screen.getByRole('link', { name: /Entrar na sala virtual/ });
      expect(link).toHaveAttribute('href', 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-1');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it.each(['REALIZADO', 'CANCELADO', 'FALTOU'] as const)('agendamento %s não oferece entrar na sala', async (status) => {
      vi.mocked(agendamentosControllerObter).mockResolvedValue({
        status: 200,
        data: agendamentoDeTeste({
          status,
          modalidade: 'REMOTO',
          salaVirtual: { id: 'sala-1', link: 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-1' },
        }),
        headers: new Headers(),
      });
      renderizar();

      expect(await screen.findByText(/Sala encerrada/)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /Entrar na sala virtual/ })).not.toBeInTheDocument();
    });

    it('presencial não mostra sala virtual', async () => {
      renderizar();

      expect(await screen.findByText('Presencial')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /sala virtual/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/atendimento remoto/)).not.toBeInTheDocument();
    });
  });
});

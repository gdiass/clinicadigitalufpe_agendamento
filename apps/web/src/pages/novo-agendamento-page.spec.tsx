import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cadastroControllerBuscarPacientes } from '@/lib/api-client';
import { NovoAgendamentoPage } from './novo-agendamento-page';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({
    status: 200,
    data: [
      { id: '00000000-0000-4000-a000-000000000020', nome: 'Carlos Souza Teste', dataNascimento: '1985-03-12' },
      { id: '00000000-0000-4000-a000-000000000021', nome: 'Luana Teste Silva', dataNascimento: '1992-07-25' },
      { id: '00000000-0000-4000-a000-000000000022', nome: 'Maria Teste Oliveira', dataNascimento: '1978-11-03' },
    ],
  }),
  agendaControllerObter: vi.fn(),
  criarAgendamentoControllerCriar: vi.fn(),
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({
    status: 200,
    data: [
      { id: '00000000-0000-4000-a000-000000000010', nome: 'Dra. Ana Lima' },
      { id: '00000000-0000-4000-a000-000000000011', nome: 'Dr. Rui Costa' },
    ],
  }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: 'serv-1', nome: 'Fisioterapia' }],
  }),
  cadastroControllerBuscarPacientes: vi.fn(),
}));

const CARLOS = {
  id: '00000000-0000-4000-a000-000000000020',
  nome: 'Carlos Souza Teste',
  dataNascimento: '1985-03-12',
  cns: '700000000000001',
};

const MARIA_1 = {
  id: '00000000-0000-4000-a000-000000000022',
  nome: 'Maria Teste Oliveira',
  dataNascimento: '1978-11-03',
  cns: '700000000000003',
};

const MARIA_2 = {
  id: '00000000-0000-4000-a000-000000000023',
  nome: 'Maria Teste Oliveira',
  dataNascimento: '2001-02-18',
};

const ESPERA = { timeout: 2000 };

// O "as never" evita ter que montar o objeto Headers que o tipo real exige.
function responderBusca(pacientes: unknown[]) {
  vi.mocked(cadastroControllerBuscarPacientes).mockResolvedValue({
    status: 200,
    data: pacientes,
  } as never);
}

function renderizarPagina() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        gcTime: 0,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/schedules/new']}>
        <NovoAgendamentoPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function pesquisar(termo: string) {
  fireEvent.change(screen.getByLabelText('Pesquisar paciente'), {
    target: { value: termo },
  });
}

describe('NovoAgendamentoPage', () => {
  beforeEach(() => {
    vi.mocked(cadastroControllerBuscarPacientes).mockReset();
  });

  it('renderiza a página e permite selecionar um horário', async () => {
    responderBusca([CARLOS]);
    renderizarPagina();

    pesquisar('Carlos Sou');
    fireEvent.click(await screen.findByRole('button', { name: /Carlos Souza Teste/ }, ESPERA));

    const horario = await screen.findByRole('button', { name: /09:00/ });
    fireEvent.click(horario);
const confirmar = () => screen.getByRole('button', { name: 'Confirmar agendamento' });

/** A T03 não escolhe paciente por conta própria: o teste escolhe, como a recepção faria. */
async function escolherPaciente(id = CARLOS) {
  await screen.findByRole('option', { name: 'Carlos Souza Teste' });
  fireEvent.change(screen.getByLabelText('Paciente'), { target: { value: id } });
}

describe('NovoAgendamentoPage (T03)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('abre o cadastro rápido e cadastra um paciente local', () => {
    renderizarPagina();

    expect(await screen.findByRole('button', { name: '14:30 Remoto livre' })).toHaveAttribute('aria-pressed', 'true');
    expect(confirmar()).toBeEnabled();
  });

  it('trocar o profissional busca a agenda dele e limpa o horário escolhido', async () => {
    renderizarPagina();

    expect(screen.queryByRole('dialog', { name: 'Cadastro rápido' })).not.toBeInTheDocument();
    expect(screen.getByText('Joana Pereira')).toBeInTheDocument();
  });

  describe('pesquisa de paciente (US-02)', () => {
    it('Cenário: paciente encontrado — lista com data de nascimento e permite seguir', async () => {
      responderBusca([CARLOS]);
      renderizarPagina();

      pesquisar('Carlos Sou');

      const resultado = await screen.findByRole('button', { name: /Carlos Souza Teste/ }, ESPERA);
      expect(within(resultado).getByText(/12\/03\/1985/)).toBeInTheDocument();
      expect(cadastroControllerBuscarPacientes).toHaveBeenCalledWith({ termo: 'Carlos Sou' });

      fireEvent.click(resultado);

      expect(screen.getByText('Carlos Souza Teste')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Trocar paciente' })).toBeInTheDocument();
      expect(screen.getByLabelText('Data do novo agendamento')).toBeInTheDocument();
    });

    it('mostra a data de nascimento para distinguir homônimos', async () => {
      responderBusca([MARIA_1, MARIA_2]);
      renderizarPagina();

      pesquisar('Maria Teste');

      const resultados = await screen.findAllByRole(
        'button',
        { name: /Maria Teste Oliveira/ },
        ESPERA,
      );
      expect(resultados).toHaveLength(2);
      expect(screen.getByText(/03\/11\/1978/)).toBeInTheDocument();
      expect(screen.getByText(/18\/02\/2001/)).toBeInTheDocument();
    });

    it('Cenário: falha — paciente não encontrado orienta ir ao Cadastro, sem criar paciente', async () => {
      responderBusca([]);
      renderizarPagina();

      pesquisar('Maria Inexistente');

      const aviso = await screen.findByText('Nenhum paciente encontrado', undefined, ESPERA);
      const bloco = aviso.closest('div') as HTMLElement;
      expect(within(bloco).getByText(/A Agenda não cria paciente/)).toBeInTheDocument();
      expect(within(bloco).getByText(/módulo de Cadastro/)).toBeInTheDocument();
      expect(within(bloco).queryByRole('button')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('list', { name: 'Pacientes encontrados' }),
      ).not.toBeInTheDocument();
    });

    it('pede ao menos 2 caracteres e não chama a API com termo curto', async () => {
      renderizarPagina();

      pesquisar('C');

      expect(
        screen.getByText('Digite ao menos 2 caracteres para pesquisar.'),
      ).toBeInTheDocument();

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 450));
      });
      expect(cadastroControllerBuscarPacientes).not.toHaveBeenCalled();
    });

    it('mostra erro quando a API recusa a pesquisa', async () => {
      vi.mocked(cadastroControllerBuscarPacientes).mockResolvedValue({
        status: 401,
        data: { title: 'Não autenticado' },
      } as never);
      renderizarPagina();

      pesquisar('Carlos Sou');

      expect(
        await screen.findByText(/Não foi possível pesquisar pacientes/, undefined, ESPERA),
      ).toBeInTheDocument();
    });
  });
});
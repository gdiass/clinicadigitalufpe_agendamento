import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cadastroControllerCadastrarPaciente, cadastroControllerListarPacientes } from '@/lib/api-client';
import { PacientesPage } from './pacientes-page';

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn(),
  cadastroControllerCadastrarPaciente: vi.fn(),
}));

const CARLOS = { id: '00000000-0000-4000-a000-000000000020', nome: 'Carlos Souza Teste', dataNascimento: '1985-03-12' };
const JOANA = { id: '00000000-0000-4000-a000-0000000000aa', nome: 'Joana Pereira', dataNascimento: '1990-05-12', telefone: '(81) 99999-0000' };

function renderizar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PacientesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function preencherObrigatorios() {
  fireEvent.change(screen.getByLabelText('Nome civil'), { target: { value: '  Joana Pereira ' } });
  fireEvent.change(screen.getByLabelText('Data de nascimento'), { target: { value: '1990-05-12' } });
  fireEvent.change(screen.getByLabelText('Telefone'), { target: { value: '(81) 99999-0000' } });
}

describe('PacientesPage', () => {
  beforeEach(() => {
    vi.mocked(cadastroControllerListarPacientes).mockReset().mockResolvedValue({ status: 200, data: [CARLOS], headers: new Headers() });
    vi.mocked(cadastroControllerCadastrarPaciente).mockReset();
  });

  it('lista os pacientes do Cadastro com "Agendar" e os exemplos da régua marcados como demonstração', async () => {
    renderizar();

    expect(screen.getByRole('heading', { name: 'Pacientes' })).toBeInTheDocument();
    const carlos = (await screen.findByRole('heading', { name: 'Carlos Souza Teste' })).closest('article') as HTMLElement;
    expect(within(carlos).getByRole('link', { name: 'Agendar Carlos Souza Teste' })).toHaveAttribute(
      'href',
      `/schedules/new?paciente=${CARLOS.id}`,
    );
    const maya = screen.getByRole('heading', { name: 'Maya Oliveira' }).closest('article') as HTMLElement;
    expect(within(maya).getByText('Exemplo da régua (demonstração)')).toBeInTheDocument();
    expect(within(maya).queryByRole('link', { name: /Agendar/ })).not.toBeInTheDocument();
  });

  it('exige nome civil, nascimento e telefone antes de enviar ao Cadastro', () => {
    renderizar();

    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar paciente' }));
    expect(screen.getByRole('dialog', { name: 'Cadastro rápido de paciente' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar paciente' }));

    expect(screen.getByText('Informe o nome civil.')).toBeInTheDocument();
    expect(cadastroControllerCadastrarPaciente).not.toHaveBeenCalled();
  });

  it('salva no Cadastro, mostra o paciente na lista e oferece "Agendar agora"', async () => {
    vi.mocked(cadastroControllerCadastrarPaciente).mockResolvedValue({ status: 201, data: JOANA, headers: new Headers() });
    renderizar();

    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar paciente' }));
    preencherObrigatorios();
    vi.mocked(cadastroControllerListarPacientes).mockResolvedValue({ status: 200, data: [JOANA, CARLOS], headers: new Headers() });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar paciente' }));

    await waitFor(() =>
      expect(cadastroControllerCadastrarPaciente).toHaveBeenCalledWith({
        nomeCivil: 'Joana Pereira',
        nomeSocial: undefined,
        dataNascimento: '1990-05-12',
        telefone: '(81) 99999-0000',
        email: undefined,
      }),
    );
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Paciente Joana Pereira cadastrado. Já pode ser agendado.');
    expect(within(toast).getByRole('link', { name: 'Agendar agora' })).toHaveAttribute('href', `/schedules/new?paciente=${JOANA.id}`);
    expect(screen.queryByRole('dialog', { name: 'Cadastro rápido de paciente' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Joana Pereira' })).toBeInTheDocument();
  });

  it('mantém o formulário aberto e mostra o erro quando o Cadastro recusa', async () => {
    vi.mocked(cadastroControllerCadastrarPaciente).mockResolvedValue({
      status: 400,
      data: { status: 400, title: 'Dados inválidos', detail: 'Um ou mais campos precisam ser corrigidos.' },
      headers: new Headers(),
    } as never);
    renderizar();

    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar paciente' }));
    preencherObrigatorios();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar paciente' }));

    expect(await screen.findByText('Um ou mais campos precisam ser corrigidos.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Cadastro rápido de paciente' })).toBeInTheDocument();
  });

  it('fecha o aviso manualmente', () => {
    renderizar();

    expect(screen.getByText(/já\s+podem ser agendados/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
    expect(screen.queryByText(/já\s+podem ser agendados/i)).not.toBeInTheDocument();
  });
});

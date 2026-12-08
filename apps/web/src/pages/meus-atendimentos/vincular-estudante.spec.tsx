import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { vinculoControllerVincular } from '@/lib/api-client';
import type { StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste } from '../agendamento-detalhe/agendamento-de-teste';
import { MENSAGEM_SEM_PRECEPTOR, VincularEstudanteAcao } from './vincular-estudante';

vi.mock('@/lib/api-client', () => ({ vinculoControllerVincular: vi.fn() }));

const DRA_ANA = '00000000-0000-4000-a000-000000000010';

function renderizar(status: StatusAgendamento = 'CHEGOU', estudanteAtual: string | null = null) {
  const onConcluida = vi.fn();
  const onErro = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <VincularEstudanteAcao
        agendamentoId="ag-1"
        status={status}
        estudanteAtual={estudanteAtual}
        preceptorId={DRA_ANA}
        onConcluida={onConcluida}
        onErro={onErro}
      />
    </QueryClientProvider>,
  );
  return { onConcluida, onErro };
}

function abrir() {
  fireEvent.click(screen.getByRole('button', { name: /estudante/i }));
  return screen.getByRole('dialog', { name: 'Estudante no atendimento' });
}

describe('T08 — Vincular estudante (US-11)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('Cenário: estudante vinculado com preceptor — envia o estudante e o profissional logado como preceptor', async () => {
    vi.mocked(vinculoControllerVincular).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ estudante: 'João Aluno Teste', preceptor: { id: DRA_ANA } }),
      headers: new Headers(),
    });
    const { onConcluida } = renderizar();

    const janela = abrir();
    fireEvent.change(within(janela).getByLabelText('Estudante'), { target: { value: ' João Aluno Teste ' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Salvar vínculo' }));

    await waitFor(() =>
      expect(onConcluida).toHaveBeenCalledWith(
        expect.objectContaining({ estudante: 'João Aluno Teste' }),
        'Estudante João Aluno Teste vinculado ao atendimento.',
      ),
    );
    expect(vinculoControllerVincular).toHaveBeenCalledWith('ag-1', { estudante: 'João Aluno Teste', preceptorId: DRA_ANA });
  });

  it('Cenário: falha — sem preceptor responsável bloqueia com a mensagem do Gherkin', () => {
    renderizar();
    const janela = abrir();
    fireEvent.change(within(janela).getByLabelText('Estudante'), { target: { value: 'João Aluno Teste' } });
    fireEvent.click(within(janela).getByRole('checkbox', { name: 'Sou o preceptor responsável' }));
    fireEvent.click(within(janela).getByRole('button', { name: 'Salvar vínculo' }));

    expect(within(janela).getByRole('alert')).toHaveTextContent(MENSAGEM_SEM_PRECEPTOR);
    expect(MENSAGEM_SEM_PRECEPTOR).toBe('É necessário um preceptor responsável');
    expect(vinculoControllerVincular).not.toHaveBeenCalled();
  });

  it('estudante vazio remove o vínculo', async () => {
    vi.mocked(vinculoControllerVincular).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ estudante: null }),
      headers: new Headers(),
    });
    const { onConcluida } = renderizar('AGENDADO', 'João Aluno Teste');

    const janela = abrir();
    expect(within(janela).getByLabelText('Estudante')).toHaveValue('João Aluno Teste');
    fireEvent.change(within(janela).getByLabelText('Estudante'), { target: { value: '' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Salvar vínculo' }));

    await waitFor(() => expect(onConcluida).toHaveBeenCalledWith(expect.anything(), 'Vínculo do estudante removido.'));
    expect(vinculoControllerVincular).toHaveBeenCalledWith('ag-1', { estudante: null, preceptorId: null });
  });

  it.each<StatusAgendamento>(['REALIZADO', 'CANCELADO', 'FALTOU', 'REMARCADO'])('não aparece em %s', (status) => {
    renderizar(status);
    expect(screen.queryByRole('button', { name: /estudante/i })).not.toBeInTheDocument();
  });

  it('erro da API vai para a tela', async () => {
    vi.mocked(vinculoControllerVincular).mockResolvedValue({
      status: 409,
      data: { detail: 'O estudante só pode ser vinculado antes ou no início do atendimento.' } as never,
      headers: new Headers(),
    });
    const { onErro } = renderizar();
    const janela = abrir();
    fireEvent.change(within(janela).getByLabelText('Estudante'), { target: { value: 'João' } });
    fireEvent.click(within(janela).getByRole('button', { name: 'Salvar vínculo' }));

    await waitFor(() =>
      expect(onErro).toHaveBeenCalledWith('O estudante só pode ser vinculado antes ou no início do atendimento.'),
    );
  });
});

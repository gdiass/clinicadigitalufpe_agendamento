import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DevProfileSelector } from './dev-profile-selector';

describe('DevProfileSelector', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined as never);
    window.localStorage.clear();
  });

  it('renderiza o seletor em ambiente de desenvolvimento com botões Recepção e Profissional', () => {
    render(
      <QueryClientProvider client={queryClient}>
        <DevProfileSelector />
      </QueryClientProvider>,
    );

    expect(screen.getByText('Dev Mode')).toBeInTheDocument();
    expect(screen.getByTestId('dev-select-recepcao')).toBeInTheDocument();
    expect(screen.getByTestId('dev-select-profissional')).toBeInTheDocument();
  });

  it('grava em localStorage e invalida queries ao selecionar Profissional', async () => {
    render(
      <QueryClientProvider client={queryClient}>
        <DevProfileSelector />
      </QueryClientProvider>,
    );

    const btnProf = screen.getByTestId('dev-select-profissional');
    fireEvent.click(btnProf);

    expect(window.localStorage.getItem('dev_perfil')).toBe('PROFISSIONAL');
    expect(queryClient.invalidateQueries).toHaveBeenCalled();
  });

  it('deixa claro o perfil atual: rótulo "Você está como" e botão ativo marcado', async () => {
    window.localStorage.setItem('dev_perfil', 'RECEPCAO');
    render(
      <QueryClientProvider client={queryClient}>
        <DevProfileSelector />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('dev-perfil-atual')).toHaveTextContent('Recepção');
    expect(screen.getByTestId('dev-select-recepcao')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('dev-select-profissional')).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByTestId('dev-select-profissional'));

    expect(await screen.findByTestId('dev-perfil-atual')).toHaveTextContent('Profissional (Dra. Ana)');
    expect(screen.getByTestId('dev-select-profissional')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('dev-select-recepcao')).toHaveAttribute('aria-pressed', 'false');
  });

  it('grava em localStorage e invalida queries ao selecionar Recepção', async () => {
    window.localStorage.setItem('dev_perfil', 'PROFISSIONAL');

    render(
      <QueryClientProvider client={queryClient}>
        <DevProfileSelector />
      </QueryClientProvider>,
    );

    const btnRec = screen.getByTestId('dev-select-recepcao');
    fireEvent.click(btnRec);

    expect(window.localStorage.getItem('dev_perfil')).toBe('RECEPCAO');
    expect(queryClient.invalidateQueries).toHaveBeenCalled();
  });
});

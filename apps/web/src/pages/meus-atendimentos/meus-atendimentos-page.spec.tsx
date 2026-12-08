import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePerfil } from '@/hooks/use-perfil';
import { agendaControllerObter, atendimentoControllerEncerrar, atendimentoControllerIniciar } from '@/lib/api-client';
import type { HorarioDaAgendaDto, StatusAgendamento } from '@/lib/api-client/models';
import { agendamentoDeTeste } from '../agendamento-detalhe/agendamento-de-teste';
import { MeusAtendimentosPage } from './meus-atendimentos-page';

vi.mock('@/hooks/use-perfil', () => ({ usePerfil: vi.fn() }));

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarPacientes: vi.fn().mockResolvedValue({ status: 200, data: [] }),
  agendaControllerObter: vi.fn(),
  atendimentoControllerIniciar: vi.fn(),
  atendimentoControllerEncerrar: vi.fn(),
}));

const PROF_ANA = '00000000-0000-4000-a000-000000000010';
const CARLOS = '00000000-0000-4000-a000-000000000020';
const LUANA = '00000000-0000-4000-a000-000000000021';
const MARIA = '00000000-0000-4000-a000-000000000022';

function horario(id: string, pacienteId: string, status: StatusAgendamento, hora: string): HorarioDaAgendaDto {
  return {
    inicio: `2026-10-06T${hora}:00.000-03:00`,
    fim: `2026-10-06T${hora.slice(0, 3)}30:00.000-03:00`,
    profissional: { id: PROF_ANA },
    servico: { id: 'serv-1' },
    clinica: { id: 'clin-1' },
    modalidade: 'PRESENCIAL',
    slotId: null,
    agendamento: {
      id,
      status,
      paciente: { id: pacienteId },
      tipoAtendimento: 'CONSULTA',
      linkSalaVirtual: null,
      encaixe: false,
      estudante: null,
    },
  };
}

function agendaCom(horarios: HorarioDaAgendaDto[]) {
  vi.mocked(agendaControllerObter).mockResolvedValue({
    status: 200,
    data: { data: '2026-10-06', temDisponibilidade: true, horarios },
    headers: new Headers(),
  });
}

function comPerfil(perfil: 'PROFISSIONAL' | 'RECEPCAO' | undefined, profissionalId?: string) {
  vi.mocked(usePerfil).mockReturnValue({
    perfil,
    profissionalId,
    isLoading: false,
    isError: false,
    error: undefined,
    refetch: vi.fn(),
  });
}

function renderizar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <MeusAtendimentosPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function linhaDe(paciente: string) {
  return screen.getByRole('link', { name: paciente }).closest('li') as HTMLElement;
}

describe('MeusAtendimentosPage (T08, US-06)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-06T09:05:00.000-03:00'));
    comPerfil('PROFISSIONAL', PROF_ANA);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(atendimentoControllerIniciar).mockReset();
    vi.mocked(atendimentoControllerEncerrar).mockReset();
  });

  it('busca a agenda de hoje (Recife) só do profissional logado, mesmo perto da meia-noite', async () => {
    // 22:30 em Recife já é 01:30 do dia 07 em UTC: um bug de fuso buscaria o dia errado.
    vi.setSystemTime(new Date('2026-10-06T22:30:00.000-03:00'));
    agendaCom([]);
    renderizar();

    expect(await screen.findByText('Nenhum atendimento hoje')).toBeInTheDocument();
    expect(agendaControllerObter).toHaveBeenCalledWith({ data: '2026-10-06', profissionalId: PROF_ANA });
  });

  it('mostra cada paciente com a ação certa para o estado e esconde cancelados e remarcados', async () => {
    agendaCom([
      horario('a1', CARLOS, 'CHEGOU', '09:00'),
      horario('a2', LUANA, 'EM_ATENDIMENTO', '10:00'),
      horario('a3', MARIA, 'CONFIRMADO', '11:00'),
      horario('a4', 'p-cancelado', 'CANCELADO', '12:00'),
      horario('a5', 'p-remarcado', 'REMARCADO', '13:00'),
    ]);
    renderizar();

    expect(await screen.findByRole('link', { name: 'Carlos Souza Teste' })).toHaveAttribute(
      'href',
      '/schedules/appointments/a1',
    );
    expect(within(linhaDe('Carlos Souza Teste')).getByRole('button', { name: /iniciar atendimento/i })).toBeEnabled();
    expect(within(linhaDe('Luana Teste Silva')).getByRole('button', { name: /encerrar atendimento/i })).toBeEnabled();
    expect(within(linhaDe('Maria Teste Oliveira')).getByText('Aguardando chegada na recepção')).toBeInTheDocument();
    // Sem chegada não há iniciar nem encerrar; só o vínculo do estudante (US-11), que vale antes do atendimento.
    expect(within(linhaDe('Maria Teste Oliveira')).queryByRole('button', { name: /atendimento/i })).not.toBeInTheDocument();
    expect(within(linhaDe('Maria Teste Oliveira')).getByRole('button', { name: 'Vincular estudante' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('Cenário: atendimento realizado — inicia e depois encerra', async () => {
    agendaCom([horario('a1', CARLOS, 'CHEGOU', '09:00')]);
    vi.mocked(atendimentoControllerIniciar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ id: 'a1', status: 'EM_ATENDIMENTO', inicioAtendimentoEm: '2026-10-06T12:05:00.000Z' }),
      headers: new Headers(),
    });
    renderizar();

    // A lista recarrega depois da ação: na segunda leitura o paciente já está em atendimento.
    agendaCom([horario('a1', CARLOS, 'EM_ATENDIMENTO', '09:00')]);
    fireEvent.click(await screen.findByRole('button', { name: /iniciar atendimento/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Atendimento iniciado às 09:05.');
    expect(atendimentoControllerIniciar).toHaveBeenCalledWith('a1', {});
    const encerrar = await screen.findByRole('button', { name: /encerrar atendimento/i });

    vi.setSystemTime(new Date('2026-10-06T09:40:00.000-03:00'));
    vi.mocked(atendimentoControllerEncerrar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ id: 'a1', status: 'REALIZADO', fimAtendimentoEm: '2026-10-06T12:40:00.000Z' }),
      headers: new Headers(),
    });
    agendaCom([horario('a1', CARLOS, 'REALIZADO', '09:00')]);
    fireEvent.click(encerrar);

    expect(await screen.findByText('Atendimento encerrado às 09:40.')).toBeInTheDocument();
    expect(await screen.findByText('Realizado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /atendimento/i })).not.toBeInTheDocument();
  });

  it('a linha muda para "Em atendimento" assim que a ação conclui, sem esperar o refetch', async () => {
    agendaCom([horario('a1', CARLOS, 'CHEGOU', '09:00')]);
    vi.mocked(atendimentoControllerIniciar).mockResolvedValue({
      status: 200,
      data: agendamentoDeTeste({ id: 'a1', status: 'EM_ATENDIMENTO', inicioAtendimentoEm: '2026-10-06T12:05:00.000Z' }),
      headers: new Headers(),
    });
    renderizar();
    const iniciar = await screen.findByRole('button', { name: /iniciar atendimento/i });

    // O refetch da agenda não volta: a tela não pode depender dele.
    vi.mocked(agendaControllerObter).mockReturnValue(new Promise(() => {}));
    fireEvent.click(iniciar);

    expect(await screen.findByRole('alert')).toHaveTextContent('Atendimento iniciado às 09:05.');
    const linha = linhaDe('Carlos Souza Teste');
    expect(within(linha).getByText('Em atendimento')).toBeInTheDocument();
    expect(within(linha).queryByRole('button', { name: /iniciar atendimento/i })).not.toBeInTheDocument();
    expect(within(linha).getByRole('button', { name: /encerrar atendimento/i })).toBeEnabled();
    expect(atendimentoControllerIniciar).toHaveBeenCalledTimes(1);
  });

  it('Cenário: falha — mostra a mensagem da API quando o backend bloqueia o início', async () => {
    agendaCom([horario('a1', CARLOS, 'CHEGOU', '09:00')]);
    vi.mocked(atendimentoControllerIniciar).mockRejectedValue({
      status: 409,
      code: 'CHEGADA_NAO_REGISTRADA',
      detail: 'Registre a chegada do paciente antes de iniciar.',
    });
    renderizar();

    fireEvent.click(await screen.findByRole('button', { name: /iniciar atendimento/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Registre a chegada do paciente antes de iniciar.');
  });

  it('não mostra botão de encerrar para quem ainda não iniciou', async () => {
    agendaCom([horario('a1', CARLOS, 'CHEGOU', '09:00')]);
    renderizar();

    await screen.findByRole('button', { name: /iniciar atendimento/i });
    expect(screen.queryByRole('button', { name: /encerrar atendimento/i })).not.toBeInTheDocument();
  });

  it('avisa quando o perfil não é de profissional e não busca a agenda', async () => {
    comPerfil('RECEPCAO');
    renderizar();

    expect(await screen.findByText('Tela do profissional de saúde')).toBeInTheDocument();
    expect(agendaControllerObter).not.toHaveBeenCalled();
  });

  it('avisa quando o profissional não tem vínculo com o Cadastro', async () => {
    comPerfil('PROFISSIONAL', undefined);
    renderizar();

    expect(await screen.findByText('Usuário sem profissional vinculado')).toBeInTheDocument();
    expect(agendaControllerObter).not.toHaveBeenCalled();
  });

  it('oferece tentar de novo quando a agenda não carrega', async () => {
    vi.mocked(agendaControllerObter).mockRejectedValue({ status: 500, detail: 'Erro interno.' });
    renderizar();

    expect(await screen.findByText('Não foi possível carregar seus atendimentos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tentar novamente/i })).toBeInTheDocument();
  });

  it('atendimento remoto mostra "Remoto" e o link da sala virtual (US-10)', async () => {
    const remoto = horario('a1', CARLOS, 'CONFIRMADO', '09:00');
    agendaCom([
      { ...remoto, modalidade: 'REMOTO', agendamento: { ...remoto.agendamento!, linkSalaVirtual: 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-1' } },
      horario('a2', LUANA, 'CONFIRMADO', '10:00'),
    ]);
    renderizar();

    const linhaRemota = within(await screen.findByRole('link', { name: 'Carlos Souza Teste' }).then((l) => l.closest('li') as HTMLElement));
    expect(linhaRemota.getByText('Remoto')).toBeInTheDocument();
    expect(within(linhaDe('Luana Teste Silva')).queryByText('Remoto')).not.toBeInTheDocument();
    expect(linhaRemota.getByRole('link', { name: /Entrar na sala/ })).toHaveAttribute('href', 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-1');
    expect(within(linhaDe('Luana Teste Silva')).queryByRole('link', { name: /Entrar na sala/ })).not.toBeInTheDocument();
  });

  it('atendimento remoto encerrado (realizado ou falta) não oferece entrar na sala', async () => {
    const link = 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-1';
    const realizado = horario('a1', CARLOS, 'REALIZADO', '09:00');
    const faltou = horario('a2', LUANA, 'FALTOU', '10:00');
    agendaCom([
      { ...realizado, modalidade: 'REMOTO', agendamento: { ...realizado.agendamento!, linkSalaVirtual: link } },
      { ...faltou, modalidade: 'REMOTO', agendamento: { ...faltou.agendamento!, linkSalaVirtual: link } },
    ]);
    renderizar();

    await screen.findByRole('link', { name: 'Carlos Souza Teste' });
    expect(screen.queryByRole('link', { name: /Entrar na sala/ })).not.toBeInTheDocument();
  });
});

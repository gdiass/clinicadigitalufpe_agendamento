import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disponibilidadesControllerCriar, disponibilidadesControllerListar } from '@/lib/api-client';
import type { DisponibilidadeDto } from '@/lib/api-client/models';
import { DisponibilidadePage, rotuloDoDia, somarDias } from './disponibilidade-page';

const PROF_ANA = '00000000-0000-4000-a000-000000000010';
const PROF_RUI = '00000000-0000-4000-a000-000000000011';
const FISIO = '00000000-0000-4000-a000-000000000002';
const CLINICA = '00000000-0000-4000-a000-000000000001';

const perfilDoTeste = vi.hoisted(() => ({
  perfil: 'RECEPCAO' as 'RECEPCAO' | 'PROFISSIONAL',
  profissionalId: undefined as string | undefined,
}));

vi.mock('@/hooks/use-perfil', () => ({
  usePerfil: () => ({ perfil: perfilDoTeste.perfil, profissionalId: perfilDoTeste.profissionalId, isLoading: false }),
}));

vi.mock('@/lib/api-client', () => ({
  cadastroControllerListarProfissionais: vi.fn().mockResolvedValue({
    status: 200,
    data: [
      { id: '00000000-0000-4000-a000-000000000010', nome: 'Dra. Ana Lima' },
      { id: '00000000-0000-4000-a000-000000000011', nome: 'Dr. Rui Costa' },
    ],
  }),
  cadastroControllerListarServicos: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: '00000000-0000-4000-a000-000000000002', nome: 'Fisioterapia' }],
  }),
  cadastroControllerListarClinicas: vi.fn().mockResolvedValue({
    status: 200,
    data: [{ id: '00000000-0000-4000-a000-000000000001', nome: 'Clínica Digital UFPE' }],
  }),
  disponibilidadesControllerListar: vi.fn(),
  disponibilidadesControllerCriar: vi.fn(),
}));

function disponibilidade(extra: Partial<DisponibilidadeDto> = {}): DisponibilidadeDto {
  return {
    id: 'disp-1',
    profissionalId: PROF_ANA,
    clinicaId: CLINICA,
    servicoId: FISIO,
    data: '2026-10-06',
    inicio: '08:00',
    fim: '09:00',
    modalidade: 'PRESENCIAL',
    duracaoSlotMin: 30,
    totalSlots: 2,
    slotsOcupados: 1,
    slots: [
      { id: 's1', inicio: '2026-10-06T11:00:00.000Z', fim: '2026-10-06T11:30:00.000Z', ocupado: true },
      { id: 's2', inicio: '2026-10-06T11:30:00.000Z', fim: '2026-10-06T12:00:00.000Z', ocupado: false },
    ],
    createdAt: '2026-10-01T12:00:00.000Z',
    ...extra,
  } as DisponibilidadeDto;
}

function listaCom(itens: DisponibilidadeDto[]) {
  vi.mocked(disponibilidadesControllerListar).mockResolvedValue({
    status: 200,
    data: { data: itens, meta: { page: 1, pageSize: 100, total: itens.length, totalPages: 1 } },
    headers: new Headers(),
  } as never);
}

function renderizar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <DisponibilidadePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function preencher(campos: { data?: string; inicio?: string; fim?: string }) {
  await screen.findByRole('option', { name: 'Fisioterapia' });
  if (campos.data) fireEvent.change(screen.getByLabelText('Data'), { target: { value: campos.data } });
  if (campos.inicio) fireEvent.change(screen.getByLabelText('Início'), { target: { value: campos.inicio } });
  if (campos.fim) fireEvent.change(screen.getByLabelText('Fim'), { target: { value: campos.fim } });
}

const salvar = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar disponibilidade' }));

describe('T09 — Disponibilidade (US-01)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T12:00:00.000Z'));
    vi.mocked(disponibilidadesControllerCriar).mockReset();
    vi.mocked(disponibilidadesControllerListar).mockClear();
    listaCom([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    perfilDoTeste.perfil = 'RECEPCAO';
    perfilDoTeste.profissionalId = undefined;
  });

  it('somarDias e rotuloDoDia trabalham no calendário', () => {
    expect(somarDias('2026-10-30', 3)).toBe('2026-11-02');
    expect(rotuloDoDia('2026-10-06')).toBe('terça-feira, 06/10');
  });

  it('Cenário: cadastro de disponibilidade válida — envia os dados e atualiza a lista', async () => {
    vi.mocked(disponibilidadesControllerCriar).mockResolvedValue({
      status: 201,
      data: disponibilidade({ inicio: '08:00', fim: '12:00' }),
      headers: new Headers(),
    } as never);
    renderizar();

    await preencher({ data: '2026-10-06', inicio: '08:00', fim: '12:00' });
    salvar();

    expect(await screen.findByText('Disponibilidade salva: terça-feira, 06/10, das 08:00 às 12:00.')).toBeInTheDocument();
    expect(disponibilidadesControllerCriar).toHaveBeenCalledWith({
      profissionalId: PROF_ANA,
      servicoId: FISIO,
      clinicaId: CLINICA,
      data: '2026-10-06',
      inicio: '08:00',
      fim: '12:00',
      modalidade: 'PRESENCIAL',
      duracaoSlotMin: 30,
    });
    await waitFor(() => expect(vi.mocked(disponibilidadesControllerListar).mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('Cenário: falha — disponibilidade sobreposta mostra a mensagem da API com o período existente', async () => {
    vi.mocked(disponibilidadesControllerCriar).mockResolvedValue({
      status: 409,
      data: {
        detail: 'Já existe disponibilidade neste período (08:00–12:00)',
        errors: { inicio: ['Já existe disponibilidade neste período (08:00–12:00)'] },
      },
      headers: new Headers(),
    } as never);
    renderizar();

    await preencher({ data: '2026-10-06', inicio: '11:00', fim: '14:00' });
    salvar();

    expect(await screen.findByRole('alert')).toHaveTextContent(/^Já existe disponibilidade neste período \(08:00–12:00\)$/);
  });

  it('Cenário: falha — hora de fim anterior ao início não chama a API', async () => {
    renderizar();

    await preencher({ inicio: '14:00', fim: '10:00' });
    salvar();

    expect(screen.getByRole('alert')).toHaveTextContent('A hora de fim deve ser posterior à hora de início');
    expect(disponibilidadesControllerCriar).not.toHaveBeenCalled();
  });

  it('lista as disponibilidades da semana do profissional com os slots ocupados marcados', async () => {
    listaCom([disponibilidade()]);
    renderizar();

    const horarios = await screen.findByRole('list', { name: 'Horários de terça-feira, 06/10, 08:00' });
    expect(within(horarios).getByText('08:00 ocupado')).toHaveClass('t09-slot--ocupado');
    expect(within(horarios).getByText('08:30 livre')).not.toHaveClass('t09-slot--ocupado');
    expect(screen.getByText('1 de 2 ocupados · consultas de 30 min')).toBeInTheDocument();
    expect(disponibilidadesControllerListar).toHaveBeenCalledWith({
      profissionalId: PROF_ANA,
      dataInicio: '2026-10-01',
      dataFim: '2026-10-07',
      pageSize: 100,
    });
  });

  it('a recepção escolhe de qual profissional cadastrar', async () => {
    renderizar();
    await screen.findByRole('option', { name: 'Dr. Rui Costa' });

    fireEvent.change(screen.getByLabelText('Profissional'), { target: { value: PROF_RUI } });

    await waitFor(() =>
      expect(disponibilidadesControllerListar).toHaveBeenCalledWith(expect.objectContaining({ profissionalId: PROF_RUI })),
    );
    expect(screen.getByLabelText('Profissional')).toBeEnabled();
  });

  it('o profissional só cadastra a própria disponibilidade', async () => {
    perfilDoTeste.perfil = 'PROFISSIONAL';
    perfilDoTeste.profissionalId = PROF_RUI;
    renderizar();

    await screen.findByRole('option', { name: 'Dr. Rui Costa' });
    expect(screen.getByLabelText('Profissional')).toHaveValue(PROF_RUI);
    expect(screen.getByLabelText('Profissional')).toBeDisabled();
  });

  it('profissional sem vínculo com o Cadastro vê o aviso, sem formulário', () => {
    perfilDoTeste.perfil = 'PROFISSIONAL';
    perfilDoTeste.profissionalId = undefined;
    renderizar();

    expect(screen.getByText('Usuário sem profissional vinculado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar disponibilidade' })).not.toBeInTheDocument();
  });

  it('semana sem disponibilidade mostra mensagem clara', async () => {
    renderizar();
    expect(await screen.findByText('Nenhuma disponibilidade cadastrada neste período.')).toBeInTheDocument();
  });
});

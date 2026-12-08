import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  agendaControllerObter,
  cadastroControllerListarPacientes,
  criarAgendamentoControllerCriar,
  vinculoControllerVincular,
} from '@/lib/api-client';
import type { HorarioDaAgendaDto, Modalidade } from '@/lib/api-client/models';
import { agendamentoDeTeste } from './agendamento-detalhe/agendamento-de-teste';
import { MENSAGEM_MODALIDADE_INDISPONIVEL, NovoAgendamentoPage } from './novo-agendamento-page';

const PROF_ANA = '00000000-0000-4000-a000-000000000010';
const PROF_RUI = '00000000-0000-4000-a000-000000000011';
const CARLOS = '00000000-0000-4000-a000-000000000020';
const LUANA = '00000000-0000-4000-a000-000000000021';
const DIA = '2026-10-07';
const LINK = 'https://telessaude.mock.clinicadigital.ufpe.br/sala/sala-novo';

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
  vinculoControllerVincular: vi.fn(),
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
}));

/** Horário da agenda em Recife; livre quando `ocupadoPor` não vem. */
function horario(
  hora: string,
  modalidade: Modalidade,
  extra: { slotId?: string; ocupadoPor?: string; status?: 'AGENDADO' | 'CANCELADO' } = {},
): HorarioDaAgendaDto {
  const [h, m] = hora.split(':').map(Number);
  const fim = `${String(m === 30 ? h + 1 : h).padStart(2, '0')}:${m === 30 ? '00' : '30'}`;
  return {
    inicio: new Date(`${DIA}T${hora}:00.000-03:00`).toISOString(),
    fim: new Date(`${DIA}T${fim}:00.000-03:00`).toISOString(),
    profissional: { id: PROF_ANA },
    servico: { id: 'serv-1' },
    clinica: { id: 'clin-1' },
    modalidade,
    slotId: extra.slotId ?? `slot-${hora}`,
    agendamento: extra.ocupadoPor
      ? {
          id: `ag-${hora}`,
          status: extra.status ?? 'AGENDADO',
          paciente: { id: extra.ocupadoPor },
          tipoAtendimento: 'CONSULTA',
          linkSalaVirtual: null,
          estudante: null,
          encaixe: false,
        }
      : null,
  };
}

function agendaCom(horarios: HorarioDaAgendaDto[]) {
  vi.mocked(agendaControllerObter).mockResolvedValue({
    status: 200,
    data: { data: DIA, temDisponibilidade: horarios.length > 0, horarios },
    headers: new Headers(),
  });
}

function renderizar(url = `/schedules/new?data=${DIA}`) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <NovoAgendamentoPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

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

  beforeEach(() => {
    // "Agora" antes do dia da agenda dos testes, para os horários de DIA ainda não terem passado.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T12:00:00.000Z'));
    vi.mocked(criarAgendamentoControllerCriar).mockReset();
    vi.mocked(agendaControllerObter).mockClear();
    agendaCom([
      horario('09:00', 'PRESENCIAL'),
      horario('09:30', 'PRESENCIAL', { ocupadoPor: LUANA }),
      horario('14:00', 'REMOTO'),
      horario('14:30', 'REMOTO'),
    ]);
  });

  it('busca a agenda real do profissional e do dia e mostra os slots com a modalidade', async () => {
    renderizar();

    expect(screen.getByRole('heading', { name: 'Novo agendamento' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '09:00 Presencial livre' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '09:30 Presencial ocupado' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '14:00 Remoto livre' })).toBeEnabled();
    await waitFor(() => expect(agendaControllerObter).toHaveBeenCalledWith({ data: DIA, profissionalId: PROF_ANA }));
  });

  it('o confirmar só habilita com um horário escolhido', async () => {
    renderizar();
    await escolherPaciente();

    expect(confirmar()).toBeDisabled();
    fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));
    expect(screen.getByRole('button', { name: '09:00 Presencial livre' })).toHaveAttribute('aria-pressed', 'true');
    expect(confirmar()).toBeEnabled();
  });

  it('agenda presencial pela API com slot, paciente, tipo, modalidade e motivo', async () => {
    vi.mocked(criarAgendamentoControllerCriar).mockResolvedValue({
      status: 201,
      data: agendamentoDeTeste({
        id: 'ag-novo',
        status: 'AGENDADO',
        modalidade: 'PRESENCIAL',
        paciente: { id: LUANA },
      }),
      headers: new Headers(),
    });
    renderizar();

    await screen.findByRole('option', { name: 'Luana Teste Silva' });
    fireEvent.change(screen.getByLabelText('Paciente'), { target: { value: LUANA } });
    fireEvent.change(screen.getByLabelText('Tipo de atendimento'), { target: { value: 'AVALIACAO' } });
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: '  Dor no joelho  ' } });
    fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));
    fireEvent.click(confirmar());

    await waitFor(() =>
      expect(criarAgendamentoControllerCriar).toHaveBeenCalledWith({
        slotId: 'slot-09:00',
        pacienteId: LUANA,
        tipoAtendimento: 'AVALIACAO',
        modalidade: 'PRESENCIAL',
        motivo: 'Dor no joelho',
      }),
    );
    const sucesso = await screen.findByRole('status');
    expect(sucesso).toHaveTextContent('Agendamento criado para Luana Teste Silva');
    expect(within(sucesso).getByRole('link', { name: 'Ver agendamento' })).toHaveAttribute('href', '/schedules/appointments/ag-novo');
    expect(within(sucesso).queryByRole('link', { name: /sala virtual/ })).not.toBeInTheDocument();
  });

  describe('US-10 — atendimento remoto', () => {
    it('Cenário: agendamento remoto em disponibilidade remota — envia REMOTO e mostra o link da sala', async () => {
      vi.mocked(criarAgendamentoControllerCriar).mockResolvedValue({
        status: 201,
        data: agendamentoDeTeste({
          id: 'ag-remoto',
          status: 'AGENDADO',
          modalidade: 'REMOTO',
          salaVirtual: { id: 'sala-novo', link: LINK },
        }),
        headers: new Headers(),
      });
      renderizar();
      await escolherPaciente();

      fireEvent.click(screen.getByRole('radio', { name: 'Remoto' }));
      expect(screen.getByText(/sala virtual do Telessaúde/)).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: '14:00 Remoto livre' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      fireEvent.click(confirmar());

      await waitFor(() =>
        expect(criarAgendamentoControllerCriar).toHaveBeenCalledWith(
          expect.objectContaining({ slotId: 'slot-14:00', pacienteId: CARLOS, modalidade: 'REMOTO' }),
        ),
      );
      const sucesso = await screen.findByRole('status');
      expect(sucesso).toHaveTextContent('(Remoto)');
      const link = within(sucesso).getByRole('link', { name: /Entrar na sala virtual/ });
      expect(link).toHaveAttribute('href', LINK);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('Cenário: falha — horário só presencial com modalidade Remoto bloqueia e exibe a mensagem', async () => {
      renderizar();

      fireEvent.click(screen.getByRole('radio', { name: 'Remoto' }));
      fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));

      expect(screen.getByRole('alert')).toHaveTextContent('Este horário não oferece atendimento remoto');
      expect(confirmar()).toBeDisabled();
      expect(criarAgendamentoControllerCriar).not.toHaveBeenCalled();
    });

    it('trocar a modalidade de volta para Presencial libera o mesmo horário', async () => {
      renderizar();
      await escolherPaciente();

      fireEvent.click(screen.getByRole('radio', { name: 'Remoto' }));
      fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));
      expect(confirmar()).toBeDisabled();

      fireEvent.click(screen.getByRole('radio', { name: 'Presencial' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(confirmar()).toBeEnabled();
    });

    it('presencial em horário remoto também é bloqueado', async () => {
      renderizar();

      fireEvent.click(await screen.findByRole('button', { name: '14:00 Remoto livre' }));
      expect(screen.getByRole('alert')).toHaveTextContent(MENSAGEM_MODALIDADE_INDISPONIVEL.PRESENCIAL);
      expect(confirmar()).toBeDisabled();
    });

    it('mostra a mensagem da API quando ela recusa a modalidade', async () => {
      vi.mocked(criarAgendamentoControllerCriar).mockResolvedValue({
        status: 400,
        data: {
          type: 'about:blank',
          title: 'Bad Request',
          status: 400,
          detail: 'Este horário não oferece atendimento remoto.',
          instance: '/api/v1/agendamentos',
          code: 'VALIDATION_ERROR',
        },
        headers: new Headers(),
      } as never);
      renderizar();
      await escolherPaciente();

      fireEvent.click(screen.getByRole('radio', { name: 'Remoto' }));
      fireEvent.click(await screen.findByRole('button', { name: '14:00 Remoto livre' }));
      fireEvent.click(confirmar());

      expect(await screen.findByRole('alert')).toHaveTextContent('Este horário não oferece atendimento remoto.');
    });

    it('a modalidade pode vir da URL (?modalidade=REMOTO)', async () => {
      renderizar(`/schedules/new?data=${DIA}&modalidade=REMOTO`);

      expect(screen.getByRole('radio', { name: 'Remoto' })).toBeChecked();
      expect(await screen.findByRole('button', { name: '14:00 Remoto livre' })).toBeInTheDocument();
    });

    it('avisa quando o dia não tem horário remoto livre', async () => {
      agendaCom([horario('09:00', 'PRESENCIAL')]);
      renderizar();

      fireEvent.click(screen.getByRole('radio', { name: 'Remoto' }));
      expect(await screen.findByText(/Nenhum horário livre remoto neste dia/)).toBeInTheDocument();
    });
  });

  it('pré-seleciona o horário que veio da agenda (?profissional&data&hora)', async () => {
    const inicio = horario('14:30', 'REMOTO').inicio;
    renderizar(
      `/schedules/new?profissional=${PROF_ANA}&data=${DIA}&hora=${encodeURIComponent(inicio)}&modalidade=REMOTO&paciente=${CARLOS}`,
    );

    expect(await screen.findByRole('button', { name: '14:30 Remoto livre' })).toHaveAttribute('aria-pressed', 'true');
    expect(confirmar()).toBeEnabled();
  });

  it('trocar o profissional busca a agenda dele e limpa o horário escolhido', async () => {
    renderizar();

    fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));
    fireEvent.change(screen.getByLabelText('Profissional'), { target: { value: PROF_RUI } });

    await waitFor(() => expect(agendaControllerObter).toHaveBeenCalledWith({ data: DIA, profissionalId: PROF_RUI }));
    expect(confirmar()).toBeDisabled();
  });

  it('slot com agendamento cancelado aparece uma vez, como livre', async () => {
    agendaCom([
      horario('10:00', 'PRESENCIAL', { slotId: 'slot-10' }),
      horario('10:00', 'PRESENCIAL', { slotId: 'slot-10', ocupadoPor: LUANA, status: 'CANCELADO' }),
    ]);
    renderizar();

    expect(await screen.findAllByRole('button', { name: /^10:00/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: '10:00 Presencial livre' })).toBeEnabled();
  });

  it('horário ocupado na hora de confirmar: mostra o conflito e os próximos horários livres', async () => {
    vi.mocked(criarAgendamentoControllerCriar).mockResolvedValue({
      status: 409,
      data: {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        detail: 'Horário indisponível.',
        instance: '/api/v1/agendamentos',
        code: 'HORARIO_INDISPONIVEL',
        proximosHorariosLivres: [
          { slotId: 'slot-14:30', inicio: horario('14:30', 'REMOTO').inicio, fim: horario('14:30', 'REMOTO').fim },
        ],
      },
      headers: new Headers(),
    } as never);
    renderizar();
    await escolherPaciente();

    fireEvent.click(screen.getByRole('radio', { name: 'Remoto' }));
    fireEvent.click(await screen.findByRole('button', { name: '14:00 Remoto livre' }));
    fireEvent.click(confirmar());

    const alerta = await screen.findByRole('alert');
    expect(alerta).toHaveTextContent('Horário indisponível.');
    fireEvent.click(within(alerta).getByRole('button', { name: '07/10/2026 14:30' }));
    expect(screen.getByRole('button', { name: '14:30 Remoto livre' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('mostra que não há disponibilidade no dia', async () => {
    agendaCom([]);
    renderizar();

    expect(await screen.findByText('Este profissional não tem disponibilidade neste dia.')).toBeInTheDocument();
  });

  describe('pacientes do Cadastro', () => {
    it('lista os pacientes que vêm do Cadastro, inclusive um recém-cadastrado', async () => {
      vi.mocked(cadastroControllerListarPacientes).mockResolvedValueOnce({
        status: 200,
        data: [
          { id: CARLOS, nome: 'Carlos Souza Teste', dataNascimento: '1985-03-12' },
          { id: 'novo-paciente', nome: 'Joana Pereira', dataNascimento: '1990-05-12' },
        ],
        headers: new Headers(),
      });
      renderizar();

      expect(await screen.findByRole('option', { name: 'Joana Pereira' })).toBeInTheDocument();
    });

    it('já vem com o paciente da URL (?paciente=) escolhido, vindo do "Agendar" da tela de Pacientes', async () => {
      renderizar(`/schedules/new?data=${DIA}&paciente=${LUANA}`);

      await screen.findByRole('option', { name: 'Luana Teste Silva' });
      expect(screen.getByLabelText('Paciente')).toHaveValue(LUANA);
    });

    it('diferencia homônimos pela data de nascimento', async () => {
      vi.mocked(cadastroControllerListarPacientes).mockResolvedValueOnce({
        status: 200,
        data: [
          { id: 'maria-1', nome: 'Maria Teste Oliveira', dataNascimento: '1978-11-03' },
          { id: 'maria-2', nome: 'Maria Teste Oliveira', dataNascimento: '2001-02-18' },
        ],
        headers: new Headers(),
      });
      renderizar();

      expect(await screen.findByRole('option', { name: 'Maria Teste Oliveira · nasc. 03/11/1978' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Maria Teste Oliveira · nasc. 18/02/2001' })).toBeInTheDocument();
    });

    it('sem pacientes no Cadastro, não deixa confirmar', async () => {
      vi.mocked(cadastroControllerListarPacientes).mockResolvedValueOnce({ status: 200, data: [], headers: new Headers() });
      renderizar();

      expect(await screen.findByRole('option', { name: 'Nenhum paciente no Cadastro' })).toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));
      expect(confirmar()).toBeDisabled();
    });
  });

  describe('horário que já passou', () => {
    it('mostra "Já passou", não deixa escolher e não deixa confirmar', async () => {
      vi.setSystemTime(new Date(`${DIA}T12:15:00.000Z`)); // 09:15 em Recife: 09:00 já começou, 14:00 não
      renderizar();

      const nove = await screen.findByRole('button', { name: '09:00 Presencial encerrado' });
      expect(nove).toBeDisabled();
      expect(nove).toHaveTextContent('Já passou');
      fireEvent.click(nove);
      expect(confirmar()).toBeDisabled();
      expect(screen.getByRole('button', { name: '14:00 Remoto livre' })).toBeEnabled();
    });

    it('ignora o ?hora= da URL quando esse horário já passou', async () => {
      vi.setSystemTime(new Date(`${DIA}T12:15:00.000Z`));
      renderizar(`/schedules/new?data=${DIA}&hora=${encodeURIComponent(`${DIA}T12:00:00.000Z`)}`);

      expect(await screen.findByRole('button', { name: '09:00 Presencial encerrado' })).toHaveAttribute('aria-pressed', 'false');
      expect(confirmar()).toBeDisabled();
    });
  });
  describe('data inválida ou apagada', () => {
    it('apagar a data (Backspace ou "limpar" do seletor) mantém o dia e a tela não quebra', async () => {
      renderizar();
      await screen.findByRole('button', { name: '09:00 Presencial livre' });

      fireEvent.change(screen.getByLabelText('Data do novo agendamento'), { target: { value: '' } });

      expect(screen.getByRole('heading', { name: 'Novo agendamento' })).toBeInTheDocument();
      expect(screen.getByLabelText('Data do novo agendamento')).toHaveValue(DIA);
      expect(screen.getByText(/Horários da agenda de 07\/10\/2026/)).toBeInTheDocument();
      expect(agendaControllerObter).not.toHaveBeenCalledWith(expect.objectContaining({ data: '' }));
    });

    it.each(['abc', '2026-02-30', '2026-13-01', ''])('?data=%s na URL cai no dia de hoje sem quebrar', async (valor) => {
      renderizar(`/schedules/new?data=${encodeURIComponent(valor)}`);

      expect(screen.getByRole('heading', { name: 'Novo agendamento' })).toBeInTheDocument();
      expect(screen.getByLabelText('Data do novo agendamento')).toHaveValue('2026-10-01');
      await waitFor(() =>
        expect(agendaControllerObter).toHaveBeenCalledWith({ data: '2026-10-01', profissionalId: PROF_ANA }),
      );
    });
  });

  describe('paciente e profissional do link', () => {
    it('sem ?paciente=, não escolhe ninguém e não deixa confirmar', async () => {
      renderizar();

      await screen.findByRole('option', { name: 'Carlos Souza Teste' });
      expect(screen.getByLabelText('Paciente')).toHaveValue('');
      fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));
      expect(confirmar()).toBeDisabled();
    });

    it('?paciente= desconhecido: avisa e não troca por outro paciente', async () => {
      renderizar(`/schedules/new?data=${DIA}&paciente=nao-existe`);

      expect(await screen.findByText(/paciente indicado no link não foi encontrado/)).toBeInTheDocument();
      expect(screen.getByLabelText('Paciente')).toHaveValue('');
      fireEvent.click(await screen.findByRole('button', { name: '09:00 Presencial livre' }));
      expect(confirmar()).toBeDisabled();

      fireEvent.change(screen.getByLabelText('Paciente'), { target: { value: LUANA } });
      expect(screen.queryByText(/paciente indicado no link não foi encontrado/)).not.toBeInTheDocument();
      expect(confirmar()).toBeEnabled();
    });

    it('?profissional= desconhecido: avisa e não busca a agenda de outro profissional', async () => {
      renderizar(`/schedules/new?data=${DIA}&profissional=nao-existe`);

      expect(await screen.findByText(/profissional indicado no link não foi encontrado/)).toBeInTheDocument();
      expect(screen.getByLabelText('Profissional')).toHaveValue('');
      expect(screen.getByText('Selecione um profissional para ver os horários.')).toBeInTheDocument();
      expect(agendaControllerObter).not.toHaveBeenCalled();
    });
  });

  describe('T04 — estudante e preceptor (US-11)', () => {
    beforeEach(() => {
      vi.mocked(vinculoControllerVincular).mockReset();
      vi.mocked(criarAgendamentoControllerCriar).mockResolvedValue({
        status: 201,
        data: agendamentoDeTeste({ id: 'novo-1', status: 'AGENDADO' }),
        headers: new Headers(),
      });
    });

    it('Cenário: estudante vinculado com preceptor — cria e vincula com o profissional do horário como preceptor', async () => {
      vi.mocked(vinculoControllerVincular).mockResolvedValue({
        status: 200,
        data: agendamentoDeTeste({ id: 'novo-1', estudante: 'João Aluno Teste', preceptor: { id: PROF_ANA } }),
        headers: new Headers(),
      });
      renderizar();
      await escolherPaciente();
      fireEvent.click(await screen.findByRole('button', { name: /09:00 Presencial livre/ }));
      fireEvent.change(screen.getByLabelText('Estudante'), { target: { value: 'João Aluno Teste' } });
      expect(screen.getByLabelText('Preceptor responsável')).toHaveValue(PROF_ANA);

      fireEvent.click(confirmar());

      await waitFor(() =>
        expect(vinculoControllerVincular).toHaveBeenCalledWith('novo-1', {
          estudante: 'João Aluno Teste',
          preceptorId: PROF_ANA,
        }),
      );
      expect(await screen.findByText(/Agendamento criado para Carlos Souza Teste/)).toBeInTheDocument();
    });

    it('Cenário: falha — estudante sem preceptor não deixa agendar e mostra a mensagem do Gherkin', async () => {
      renderizar();
      await escolherPaciente();
      fireEvent.click(await screen.findByRole('button', { name: /09:00 Presencial livre/ }));
      fireEvent.change(screen.getByLabelText('Estudante'), { target: { value: 'João Aluno Teste' } });
      fireEvent.change(screen.getByLabelText('Preceptor responsável'), { target: { value: '' } });

      expect(screen.getByText('É necessário um preceptor responsável')).toBeInTheDocument();
      expect(confirmar()).toBeDisabled();
    });

    it('sem estudante, não chama o vínculo', async () => {
      renderizar();
      await escolherPaciente();
      fireEvent.click(await screen.findByRole('button', { name: /09:00 Presencial livre/ }));
      fireEvent.click(confirmar());

      await screen.findByText(/Agendamento criado para/);
      expect(vinculoControllerVincular).not.toHaveBeenCalled();
    });

    it('se o vínculo falhar, avisa que o agendamento foi criado sem o estudante', async () => {
      vi.mocked(vinculoControllerVincular).mockResolvedValue({
        status: 400,
        data: { detail: 'Preceptor não encontrado no Cadastro.' } as never,
        headers: new Headers(),
      });
      renderizar();
      await escolherPaciente();
      fireEvent.click(await screen.findByRole('button', { name: /09:00 Presencial livre/ }));
      fireEvent.change(screen.getByLabelText('Estudante'), { target: { value: 'João' } });
      fireEvent.click(confirmar());

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Agendamento criado, mas o estudante não foi vinculado: Preceptor não encontrado no Cadastro.',
      );
    });
  });
});

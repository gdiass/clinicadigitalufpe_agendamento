import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Plus, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/state-feedback';
import { usePerfil } from '@/hooks/use-perfil';
import { usePacientesDoCadastro } from '@/hooks/use-pacientes-do-cadastro';
import {
  agendaControllerObter,
  cadastroControllerListarProfissionais,
  cancelarAgendamentoControllerCancelar,
  cadastroControllerListarServicos,
} from '@/lib/api-client';
import type {
  ConfirmarAgendamentoDto,
  HorarioDaAgendaDto,
  SolicitanteCancelamento,
  StatusAgendamento,
} from '@/lib/api-client/models';
import { emModoStandalone } from '@/lib/query-client';
import { aplicarNaAgenda } from './agendamento-detalhe/cache-da-agenda';
import {
  diaNaClinica,
  formatarData,
  formatarHora,
  mensagemDoErro,
  nomePaciente,
  textoStatus,
  textoTipoAtendimento,
  varianteStatus,
} from './agendamento-detalhe/formatacao';
import {
  type DadosDoCancelamento,
  MOTIVOS_DE_CANCELAMENTO,
  ROTULO_ORIGEM,
  SOLICITANTES,
  STATUS_QUE_ACEITAM_CANCELAMENTO,
  validarCancelamento,
} from './agendamento-detalhe/acoes/cancelar';
import { enviarConfirmacao, JanelaConfirmar } from './agendamento-detalhe/acoes/confirmar';
import { LinkSalaVirtual, salaVirtualAberta, SeloRemoto } from './agendamento-detalhe/sala-virtual';
import { useAgora } from './agendamento-detalhe/use-agora';
import './agenda-page.css';

type StatusLocal = StatusAgendamento;

/** Hoje no fuso da clínica (Recife), o mesmo dia que a API usa, mesmo com o navegador em outro fuso. */
function hojeNaClinica() {
  return diaNaClinica(new Date());
}

function formatarDataCabecalho(data: string) {
  const [ano, mes, dia] = data.split('-').map(Number);
  const dataLocal = new Date(ano, mes - 1, dia);
  const diaDaSemana = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
    .format(dataLocal)
    .replace('.', '')
    .replace('-feira', '');
  const mesAbreviado = new Intl.DateTimeFormat('pt-BR', { month: 'short' })
    .format(dataLocal)
    .replace('.', '');

  // Mantém letras acentuadas: "sáb" vira "SÁB", e não "SB".
  return `${diaDaSemana.toUpperCase().replace(/[^A-ZÀ-Ý]/g, '')}. ${String(dia).padStart(2, '0')} DE ${mesAbreviado.toUpperCase()}`;
}

function formatarDataCompleta(data: string) {
  const [ano, mes, dia] = data.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  }).format(new Date(ano, mes - 1, dia));
}

/**
 * Texto das durações (minutos) das consultas do profissional no dia, olhando todos os slots:
 * "30" ou, num dia com durações misturadas, "30 e 50". null se não houver slot.
 */
export function duracaoDaConsulta(horarios: HorarioDaAgendaDto[]): string | null {
  const duracoes = [
    ...new Set(
      horarios
        .filter((horario) => horario.slotId !== null)
        .map((horario) => Math.round((new Date(horario.fim).getTime() - new Date(horario.inicio).getTime()) / 60_000)),
    ),
  ].sort((a, b) => a - b);
  if (duracoes.length === 0) return null;
  if (duracoes.length === 1) return String(duracoes[0]);
  return `${duracoes.slice(0, -1).join(', ')} e ${duracoes[duracoes.length - 1]}`;
}

function formatarCancelamentoDetalhe(inicio: string) {
  return `${formatarData(inicio)}, às ${formatarHora(inicio)}`;
}

function abrirCalendario(input: HTMLInputElement) {
  const calendario = input as HTMLInputElement & {
    showPicker?: () => void;
  };

  try {
    calendario.showPicker?.();
  } catch {
    input.focus();
  }
}

export function AgendaPage() {
  usePacientesDoCadastro(); // nomes dos pacientes do Cadastro, inclusive os recém-cadastrados
  const navigate = useNavigate();
  const { perfil, profissionalId, isLoading: perfilLoading } = usePerfil();
  const [dataAgenda, setDataAgenda] = useState(hojeNaClinica);
  const [profissionalSelecionado, setProfissionalSelecionado] = useState('');
  const [statusLocais, setStatusLocais] = useState<Record<string, StatusLocal>>({});
  const [feedback, setFeedback] = useState('');
  const [avisoDemonstracaoFechado, setAvisoDemonstracaoFechado] = useState(false);
  const [modalEncaixeAberto, setModalEncaixeAberto] = useState(false);
  const [pacienteEncaixe, setPacienteEncaixe] = useState('larissa-fernandes');
  const [dataEncaixe, setDataEncaixe] = useState('2026-10-01');
  const [horaEncaixe, setHoraEncaixe] = useState('');
  const [motivoEncaixe, setMotivoEncaixe] = useState('');
  const [erroEncaixe, setErroEncaixe] = useState('');
  const [modalCancelamento, setModalCancelamento] = useState<{
    agendamentoId: string;
    pacienteNome: string;
    inicio: string;
  } | null>(null);
  const [motivoCancelamento, setMotivoCancelamento] = useState('');
  const [descricaoMotivoCancelamento, setDescricaoMotivoCancelamento] = useState('');
  const [erroCancelamento, setErroCancelamento] = useState('');
  const [solicitanteCancelamento, setSolicitanteCancelamento] = useState<SolicitanteCancelamento | ''>('');
  const [modalConfirmacao, setModalConfirmacao] = useState<{
    agendamentoId: string;
    pacienteId: string;
    inicio: string;
  } | null>(null);
  const [erroConfirmacao, setErroConfirmacao] = useState('');
  // [VALIDAR] Filtro de não confirmados (DS-42): mostra só os agendamentos ainda AGENDADO.
  const [somenteNaoConfirmados, setSomenteNaoConfirmados] = useState(false);
  const queryClient = useQueryClient();
  const modalCancelamentoRef = useRef(modalCancelamento);
  modalCancelamentoRef.current = modalCancelamento;

  // Cancela de verdade na API (US-08). Os itens de demonstração (id "demo-…") seguem só na tela.
  const cancelamentoMutacao = useMutation({
    mutationFn: async ({ id, dados }: { id: string; dados: DadosDoCancelamento }) => {
      const resposta = await cancelarAgendamentoControllerCancelar(id, dados);
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (atualizado, { id }) => {
      // Um status só de tela (ex.: "Confirmar pelo paciente") não pode esconder o estado real.
      setStatusLocais(({ [atualizado.id]: _descartado, ...outros }) => outros);
      queryClient.setQueryData(['agendamento', atualizado.id], atualizado);
      void aplicarNaAgenda(queryClient, atualizado);
      setFeedback('Agendamento cancelado.');
      // Só mexe no modal se ele ainda for o deste agendamento.
      if (modalCancelamentoRef.current?.agendamentoId === id) {
        setModalCancelamento(null);
        limparFormularioCancelamento();
      }
    },
    onError: (erro, { id }) => {
      if (modalCancelamentoRef.current?.agendamentoId === id) {
        setErroCancelamento(mensagemDoErro(erro));
      }
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
    },
  });

  const cancelamentoEnviando = cancelamentoMutacao.isPending;

  // Confirmação de presença na API (US-04), pela mesma janela da T05.
  const confirmacaoMutacao = useMutation({
    mutationFn: ({ id, dados }: { id: string; dados: ConfirmarAgendamentoDto }) => enviarConfirmacao(id, dados),
    onSuccess: (atualizado) => {
      setStatusLocais(({ [atualizado.id]: _descartado, ...outros }) => outros);
      queryClient.setQueryData(['agendamento', atualizado.id], atualizado);
      void aplicarNaAgenda(queryClient, atualizado);
      setFeedback('Presença confirmada.');
      setModalConfirmacao(null);
    },
    onError: (erro) => {
      setErroConfirmacao(mensagemDoErro(erro));
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
    },
  });

  const pacientesEncaixe = [
    { id: 'larissa-fernandes', nome: 'Larissa Fernandes' },
    { id: 'maya-oliveira', nome: 'Maya Oliveira' },
    { id: 'ana-paula-mendes', nome: 'Ana Paula Mendes' },
  ];

  // O profissional só vê a própria agenda: o filtro vem do perfil, nunca de uma escolha na tela.
  const profissionalDoFiltro = perfil === 'PROFISSIONAL' ? (profissionalId ?? '') : profissionalSelecionado;
  // Profissional cujo usuário ainda não tem profissionalId (Shell real, DS-63): sem o id, a busca
  // sairia sem filtro e mostraria a agenda de todos. Mostra o estado vazio, como a T08.
  const profissionalSemVinculo = !perfilLoading && perfil === 'PROFISSIONAL' && !profissionalId;
  const agora = useAgora();

  useEffect(() => {
    if (!modalEncaixeAberto && !modalCancelamento) return;

    function fecharPorEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (modalCancelamento) {
        fecharModalCancelamento();
      } else {
        fecharModalEncaixe();
      }
    }

    window.addEventListener('keydown', fecharPorEscape);
    return () => window.removeEventListener('keydown', fecharPorEscape);
    // fecharModalCancelamento lê cancelamentoEnviando; refaz o listener quando o envio muda.
  }, [modalEncaixeAberto, modalCancelamento, cancelamentoEnviando]);

  const profissionaisQuery = useQuery({
    queryKey: ['cadastro', 'profissionais'],
    queryFn: async () => {
      const response = await cadastroControllerListarProfissionais();
      if (response.status === 200) return response.data;
      throw response.data;
    },
  });

  const servicosQuery = useQuery({
    queryKey: ['cadastro', 'servicos'],
    queryFn: async () => {
      const response = await cadastroControllerListarServicos();
      if (response.status === 200) return response.data;
      throw response.data;
    },
  });

  const agendaQuery = useQuery({
    queryKey: ['agenda', dataAgenda, profissionalDoFiltro || null],
    queryFn: async () => {
      const response = await agendaControllerObter({
        data: dataAgenda,
        profissionalId: profissionalDoFiltro || undefined,
      });
      if (response.status === 200) return response.data;
      throw response.data;
    },
    // Espera o perfil: sem isso o profissional veria, por um instante, a agenda de todos.
    enabled: !perfilLoading && !profissionalSemVinculo,
  });

  const modoStandalone = emModoStandalone();

  const agendaDemo = useMemo(() => ({
    data: dataAgenda,
    temDisponibilidade: true,
    horarios: [
      {
        inicio: `${dataAgenda}T08:00:00-03:00`,
        fim: `${dataAgenda}T08:30:00-03:00`,
        profissional: { id: 'demo-profissional-camila' },
        servico: { id: 'demo-servico-fisioterapia' },
        clinica: { id: 'demo-clinica' },
        modalidade: 'PRESENCIAL' as const,
        slotId: 'demo-slot-0800',
        agendamento: {
          id: 'demo-agendamento-maya',
          status: 'AGENDADO' as const,
          paciente: { id: 'demo-paciente-maya' },
          tipoAtendimento: 'CONSULTA' as const,
          linkSalaVirtual: null,
        },
      },
      {
        inicio: `${dataAgenda}T09:00:00-03:00`,
        fim: `${dataAgenda}T09:30:00-03:00`,
        profissional: { id: 'demo-profissional-camila' },
        servico: { id: 'demo-servico-fisioterapia' },
        clinica: { id: 'demo-clinica' },
        modalidade: 'PRESENCIAL' as const,
        slotId: 'demo-slot-0900',
        agendamento: null,
      },
      {
        inicio: `${dataAgenda}T10:00:00-03:00`,
        fim: `${dataAgenda}T10:30:00-03:00`,
        profissional: { id: 'demo-profissional-camila' },
        servico: { id: 'demo-servico-fisioterapia' },
        clinica: { id: 'demo-clinica' },
        modalidade: 'PRESENCIAL' as const,
        slotId: 'demo-slot-1000',
        agendamento: {
          id: 'demo-agendamento-ana',
          status: 'CONFIRMADO' as const,
          paciente: { id: 'demo-paciente-ana' },
          tipoAtendimento: 'CONSULTA' as const,
          linkSalaVirtual: null,
        },
      },
      {
        inicio: `${dataAgenda}T11:00:00-03:00`,
        fim: `${dataAgenda}T12:00:00-03:00`,
        profissional: { id: 'demo-profissional-camila' },
        servico: { id: 'demo-servico-fisioterapia' },
        clinica: { id: 'demo-clinica' },
        modalidade: 'PRESENCIAL' as const,
        slotId: 'demo-slot-1100',
        agendamento: null,
      },
    ],
  }), [dataAgenda]);

  const nomesProfissionais = useMemo(() => {
    const nomes = new Map(
      (profissionaisQuery.data ?? []).map((profissional) => [profissional.id, profissional.nome]),
    );
    nomes.set('demo-profissional-camila', 'Dra. Camila Andrade Rocha');
    return nomes;
  }, [profissionaisQuery.data]);

  const nomesServicos = useMemo(() => {
    const nomes = new Map(
      (servicosQuery.data ?? []).map((servico) => [servico.id, servico.nome]),
    );
    nomes.set('demo-servico-fisioterapia', 'Fisioterapia');
    return nomes;
  }, [servicosQuery.data]);

  // A demonstração aparece só no modo standalone (porta 5174, sem Shell). Pelo Shell a agenda é
  // sempre a real: um dia vazio mostra o estado vazio, e um erro da API mostra o erro, nunca a
  // agenda fictícia de outra pessoa.
  const usarDemonstracao = modoStandalone;
  const avisoDemonstracaoVisivel = usarDemonstracao && !avisoDemonstracaoFechado;

  useEffect(() => {
    if (!avisoDemonstracaoVisivel) return;
    const temporizador = window.setTimeout(() => setAvisoDemonstracaoFechado(true), 10_000);
    return () => window.clearTimeout(temporizador);
  }, [avisoDemonstracaoVisivel]);

  const profissionaisDisponiveis = usarDemonstracao
    ? [{ id: 'demo-profissional-camila', nome: 'Dra. Camila Andrade Rocha' }]
    : (profissionaisQuery.data ?? []);

  const dadosAgenda = usarDemonstracao ? agendaDemo : agendaQuery.data;

  const gruposPorProfissional = useMemo(() => {
    const grupos = new Map<string, HorarioDaAgendaDto[]>();
    const horariosVisiveis = (dadosAgenda?.horarios ?? []).filter(
      (horario) =>
        !somenteNaoConfirmados ||
        (horario.agendamento !== null &&
          (statusLocais[horario.agendamento.id] ?? horario.agendamento.status) === 'AGENDADO'),
    );
    for (const horario of horariosVisiveis) {
      const itens = grupos.get(horario.profissional.id) ?? [];
      itens.push(horario);
      grupos.set(horario.profissional.id, itens);
    }
    return Array.from(grupos.entries());
  }, [dadosAgenda?.horarios, somenteNaoConfirmados, statusLocais]);

  function confirmarAgendamento(agendamentoId: string, pacienteId: string, inicio: string) {
    // A agenda de demonstração (modo standalone, ids "demo-…") só muda na tela.
    if (agendamentoId.startsWith('demo-')) {
      setStatusLocais((atuais) => ({ ...atuais, [agendamentoId]: 'CONFIRMADO' }));
      setFeedback('Presença confirmada.');
      return;
    }
    setErroConfirmacao('');
    setModalConfirmacao({ agendamentoId, pacienteId, inicio });
  }

  function abrirModalEncaixe() {
    setPacienteEncaixe('larissa-fernandes');
    setDataEncaixe('2026-10-01');
    setHoraEncaixe('');
    setMotivoEncaixe('');
    setErroEncaixe('');
    setModalEncaixeAberto(true);
  }

  function fecharModalEncaixe() {
    setModalEncaixeAberto(false);
    setErroEncaixe('');
  }

  function confirmarEncaixe() {
    if (!pacienteEncaixe || !dataEncaixe || !horaEncaixe || !motivoEncaixe.trim()) {
      setErroEncaixe('Preencha todos os campos obrigatórios.');
      return;
    }

    setModalEncaixeAberto(false);
    setErroEncaixe('');
    setFeedback('Encaixe confirmado.');
  }

  function abrirModalCancelamento(
    agendamentoId: string,
    pacienteNome: string,
    inicio: string,
  ) {
    if (cancelamentoEnviando) return;
    setModalCancelamento({
      agendamentoId,
      pacienteNome,
      inicio,
    });
    limparFormularioCancelamento();
  }

  function limparFormularioCancelamento() {
    setMotivoCancelamento('');
    setDescricaoMotivoCancelamento('');
    setErroCancelamento('');
    setSolicitanteCancelamento('');
  }

  /** Não fecha enquanto o cancelamento é enviado: a resposta (sucesso ou 409) precisa ser vista. */
  function fecharModalCancelamento() {
    if (cancelamentoEnviando) return;
    setModalCancelamento(null);
    limparFormularioCancelamento();
  }

  function confirmarCancelamento() {
    if (!modalCancelamento || cancelamentoEnviando) return;

    // Mesma validação (e mesmas mensagens do Gherkin) da janela T06.
    const resultado = validarCancelamento(
      motivoCancelamento,
      descricaoMotivoCancelamento,
      solicitanteCancelamento,
    );
    if ('erro' in resultado) {
      setErroCancelamento(resultado.erro);
      return;
    }

    if (modalCancelamento.agendamentoId.startsWith('demo-')) {
      setStatusLocais((atuais) => ({
        ...atuais,
        [modalCancelamento.agendamentoId]: 'CANCELADO',
      }));
      setFeedback('Agendamento cancelado.');
      fecharModalCancelamento();
      return;
    }

    cancelamentoMutacao.mutate({ id: modalCancelamento.agendamentoId, dados: resultado.dados });
  }

  return (
    <div className="agenda-page">
      {avisoDemonstracaoVisivel && (
        <div
          role="alert"
          className="agenda-notice"
        >
          <span aria-hidden="true">i</span>
          <span>Dados de demonstração carregados. Nenhuma informação é salva após recarregar.</span>
          <button
            type="button"
            aria-label="Fechar aviso"
            className="agenda-notice-close"
            onClick={() => setAvisoDemonstracaoFechado(true)}
          >
            <X aria-hidden="true" />
          </button>
        </div>
      )}

      <header className="agenda-header">
        <div className="agenda-header-copy">
          <p className="agenda-eyebrow">
            Visão da clínica
          </p>
          <h1 className="agenda-title">
            Agenda de atendimentos
          </h1>
          <p className="agenda-subtitle">
            Horários, situações e ações em uma grade acessível.
          </p>
        </div>
        <Button
          size="md"
          className="agenda-primary-action"
          onClick={abrirModalEncaixe}
          // [DS-52] O encaixe ainda não grava na API: fica só na demonstração, para não fingir que salvou.
          disabled={!usarDemonstracao}
          title={usarDemonstracao ? undefined : 'O encaixe ainda não está disponível (DS-52).'}
        >
          <Plus className="h-4 w-4" />
          Fazer encaixe
        </Button>
      </header>

      {feedback && (
        <div
          role="status"
          className="agenda-feedback"
        >
          <span>{feedback}</span>
          <button
            type="button"
            aria-label="Fechar mensagem"
            onClick={() => setFeedback('')}
            className="ml-4 font-bold"
          >
            ×
          </button>
        </div>
      )}

      <section
        aria-label="Filtros da agenda"
        className="agenda-filters-section"
      >
        <div className="agenda-filters-grid grid flex-1 grid-cols-1 gap-3 md:grid-cols-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-heading">Período</span>
            <span className="relative block h-11">
              <select
                className="h-11 w-full appearance-none rounded-lg border border-line-strong bg-surface px-3 pr-9 text-sm font-medium text-heading"
                defaultValue="diaria"
              >
                <option value="diaria">Agenda diária</option>
                <option value="semanal">Agenda semanal</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-heading" />
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-heading">Data</span>
            <span className="relative block h-11" style={{ height: '44px' }}>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-10 flex items-center truncate rounded-lg px-3 pr-9 text-sm font-medium"
                style={{
                  color: 'var(--heading)',
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--line-strong)',
                  height: '44px'
                }}
              >
                {formatarDataCompleta(dataAgenda)}
              </span>
              <input
                aria-label="Data da agenda"
                type="date"
                value={dataAgenda}
                onChange={(event) => {
                  // Apagar a data no seletor manda "": mantém o dia atual em vez de pedir uma agenda inválida.
                  if (event.target.value) setDataAgenda(event.target.value);
                }}
                onClick={(event) => abrirCalendario(event.currentTarget)}
                className="absolute inset-0 z-20 h-11 w-full cursor-pointer opacity-0"
                style={{ paddingRight: '30px', color: 'transparent', WebkitTextFillColor: 'transparent', height: '44px' }}
              />
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 z-30 h-4 w-4 -translate-y-1/2 text-heading" />
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-heading">Profissional</span>
            <span className="relative block">
              <select
                value={profissionalDoFiltro}
                onChange={(event) => setProfissionalSelecionado(event.target.value)}
                disabled={perfil === 'PROFISSIONAL' || perfilLoading}
                className="h-11 w-full appearance-none rounded-lg border border-line-strong bg-surface px-3 pr-9 text-sm font-medium text-heading disabled:cursor-not-allowed disabled:opacity-70"
              >
                {perfil !== 'PROFISSIONAL' && <option value="">Todos os profissionais</option>}
                {profissionaisDisponiveis.map((profissional) => (
                  <option key={profissional.id} value={profissional.id}>
                    {profissional.nome}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-heading" />
            </span>
          </label>
        </div>

        <label className="agenda-filtro-nao-confirmados">
          <input
            type="checkbox"
            checked={somenteNaoConfirmados}
            onChange={(event) => setSomenteNaoConfirmados(event.target.checked)}
          />
          Só aguardando confirmação
        </label>

        <div className="agenda-status-badges">
          <Badge variant="success" className="border border-success-line bg-success-subtle px-2 py-1 text-[11px]">
            <span aria-hidden="true">✓</span>&nbsp; Livre
          </Badge>
          <Badge variant="secondary" className="border border-line-strong px-2 py-1 text-[11px]">
            <span aria-hidden="true">—</span>&nbsp; Bloqueado
          </Badge>
          <Badge variant="warning" className="border border-warning-line px-2 py-1 text-[11px]">
            <span aria-hidden="true">◆</span>&nbsp; ENCAIXE
          </Badge>
        </div>
      </section>

      {profissionalSemVinculo && !modoStandalone ? (
        <EmptyState
          title="Usuário sem profissional vinculado"
          description="Seu usuário ainda não está vinculado a um profissional do Cadastro. Fale com a coordenação da clínica."
        />
      ) : (agendaQuery.isLoading && !modoStandalone) ? (
        <div className="rounded-xl border border-line bg-surface">
          <LoadingState message="Carregando agenda do dia..." />
        </div>
      ) : !usarDemonstracao && agendaQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar a agenda"
          message={mensagemDoErro(agendaQuery.error, 'Tente novamente em instantes.')}
          onRetry={() => void agendaQuery.refetch()}
        />
      ) : !dadosAgenda?.temDisponibilidade && (dadosAgenda?.horarios.length ?? 0) === 0 ? (
        <EmptyState
          title="Nenhuma disponibilidade cadastrada para este dia"
          description="Não há horários disponíveis para os filtros selecionados neste dia."
        />
      ) : gruposPorProfissional.length === 0 ? (
        <EmptyState
          title={somenteNaoConfirmados ? 'Nenhum agendamento aguardando confirmação' : 'Nenhum horário encontrado'}
          description={
            somenteNaoConfirmados
              ? 'Todos os agendamentos deste dia já foram confirmados ou não estão mais pendentes.'
              : 'Não há horários cadastrados para os filtros selecionados.'
          }
        />
      ) : (
        <div className="agenda-results">
          <div className="agenda-date-banner">
            <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-brand-text">
              {formatarDataCabecalho(dataAgenda)}
            </p>
            <p className="sr-only">{formatarDataCompleta(dataAgenda)}</p>
          </div>

          {gruposPorProfissional.map(([profissionalId, horarios]) => {
            const nomeProfissional =
              nomesProfissionais.get(profissionalId) ?? `Profissional ${profissionalId.slice(-6)}`;
            const primeiro = horarios.reduce((menor, horario) =>
              horario.inicio < menor.inicio ? horario : menor,
            );
            const ultimo = horarios.reduce((maior, horario) =>
              horario.fim > maior.fim ? horario : maior,
            );
            const servicoNome =
              nomesServicos.get(primeiro.servico.id) ??
              (primeiro.servico.id ? 'Fisioterapia' : 'Atendimento');
            const temEncaixe = horarios.some(
              (horario) => horario.agendamento && horario.slotId === null,
            );

            const linhas = new Map<string, HorarioDaAgendaDto[]>();
            for (const horario of horarios) {
              const chave = horario.inicio;
              const itens = linhas.get(chave) ?? [];
              itens.push(horario);
              linhas.set(chave, itens);
            }

            return (
              <section key={profissionalId} className="agenda-professional-section">
                <div className="agenda-professional-header">
                  <div className="agenda-professional-copy">
                    <h2 className="agenda-professional-name">
                      {nomeProfissional}
                      <span className="font-normal text-body"> - {servicoNome}</span>
                    </h2>
                    <p className="agenda-professional-time">
                      {formatarHora(primeiro.inicio)} às {formatarHora(ultimo.fim)}
                      {duracaoDaConsulta(horarios) && ` · consultas de ${duracaoDaConsulta(horarios)} minutos`}
                    </p>
                  </div>
                  {temEncaixe && (
                    <Badge variant="warning" className="mt-2 w-fit border border-warning-line px-2.5 py-1 sm:mt-0">
                      ENCAIXE
                    </Badge>
                  )}
                </div>

                {Array.from(linhas.entries()).map(([inicio, itens]) => (
                  <div
                    key={inicio}
                    className="agenda-time-row"
                  >
                    <div className="agenda-time-column">
                      <p className="text-base font-bold text-heading">{formatarHora(inicio)}</p>
                      <p className="mt-1 text-xs text-muted">
                        {formatarHora(itens[0].fim)}
                      </p>
                    </div>

                    <div className="agenda-time-content">
                      {itens.map((horario) => {
                        const agendamento = horario.agendamento;

                        if (!agendamento) {
                          const jaPassou = new Date(horario.inicio).getTime() <= agora.getTime();
                          return (
                            <div
                              key={`${horario.inicio}-${horario.slotId ?? 'livre'}`}
                              className="agenda-available-row"
                            >
                              <Badge
                                variant="success"
                                className="shrink-0 border border-success-line bg-surface px-2 py-1 text-[11px]"
                              >
                                <span aria-hidden="true">✓</span>&nbsp; Livre
                              </Badge>
                              <span className="text-base font-medium text-heading">
                                {jaPassou
                                  ? 'Horário encerrado'
                                  : 'Disponível para agendamento'}
                              </span>
                              {!jaPassou && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigate(
                                      `/schedules/new?profissional=${encodeURIComponent(
                                        horario.profissional.id,
                                      )}&data=${encodeURIComponent(dataAgenda)}&hora=${encodeURIComponent(
                                        horario.inicio,
                                      )}&modalidade=${horario.modalidade}`,
                                    )
                                  }
                                  className="ml-1 text-xs font-bold text-brand-text underline underline-offset-2"
                                >
                                  Agendar neste horário
                                </button>
                              )}
                            </div>
                          );
                        }

                        const status = statusLocais[agendamento.id] ?? agendamento.status;

                        return (
                          <article
                            key={agendamento.id}
                            className="agenda-appointment-row"
                          >
                            <div className="agenda-appointment-copy">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-base font-bold text-heading">
                                  {agendamento.id.startsWith('demo-') ? (
                                    nomePaciente(agendamento.paciente.id)
                                  ) : (
                                    <Link
                                      to={`/schedules/appointments/${agendamento.id}`}
                                      className="agenda-paciente-link"
                                    >
                                      {nomePaciente(agendamento.paciente.id)}
                                    </Link>
                                  )}
                                </h3>
                                <Badge
                                  variant={varianteStatus(status)}
                                  className={`border px-2 py-0.5 text-[10px] ${
                                    status === 'AGENDADO' ? 'border-info-line' : 'border-line'
                                  }`}
                                >
                                  {status === 'CONFIRMADO' && <span aria-hidden="true">✓ </span>}
                                  {textoStatus(status)}
                                </Badge>
                                <SeloRemoto modalidade={horario.modalidade} className="px-2 py-0.5 text-[10px]" />
                              </div>
                              <p className="mt-1.5 text-sm text-muted">
                                {textoTipoAtendimento(agendamento.tipoAtendimento)}
                              </p>
                              {agendamento.linkSalaVirtual && salaVirtualAberta(status) && (
                                <div className="mt-1.5">
                                  <LinkSalaVirtual link={agendamento.linkSalaVirtual} />
                                </div>
                              )}
                            </div>

                            {STATUS_QUE_ACEITAM_CANCELAMENTO.includes(status) && (
                                <div className="agenda-appointment-actions">
                                  {status === 'AGENDADO' && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-10 border-line-strong bg-surface px-4 text-sm font-bold text-heading"
                                      onClick={() =>
                                        confirmarAgendamento(agendamento.id, agendamento.paciente.id, horario.inicio)
                                      }
                                    >
                                      Confirmar presença
                                    </Button>
                                  )}
                                  <Button
                                    variant="destructive"
                                    size="sm"
                                    className="h-10 px-4 text-sm font-bold"
                                    onClick={() =>
                                      abrirModalCancelamento(
                                        agendamento.id,
                                        nomePaciente(agendamento.paciente.id),
                                        horario.inicio,
                                      )
                                    }
                                  >
                                    Cancelar
                                  </Button>
                                </div>
                              )}
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      )}

      {modalEncaixeAberto && (
        <div
          className="agenda-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) fecharModalEncaixe();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-novo-encaixe"
            className="agenda-modal"
          >
            <header className="agenda-modal-header">
              <h2 id="titulo-novo-encaixe">Novo encaixe</h2>
              <button
                type="button"
                aria-label="Fechar modal"
                className="agenda-modal-close"
                onClick={fecharModalEncaixe}
              >
                <X aria-hidden="true" />
              </button>
            </header>

            <p className="agenda-modal-description">
              Encaixes podem ocupar um horário já usado ou fora da grade e ficam identificados como <strong>ENCAIXE</strong>.
            </p>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                confirmarEncaixe();
              }}
            >
              <label className="agenda-modal-field agenda-modal-patient">
                <span>Paciente</span>
                <span className="agenda-modal-select-wrap">
                  <select
                    value={pacienteEncaixe}
                    onChange={(event) => setPacienteEncaixe(event.target.value)}
                  >
                    {pacientesEncaixe.map((paciente) => (
                      <option key={paciente.id} value={paciente.id}>
                        {paciente.nome}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
              </label>

              <div className="agenda-modal-row">
                <label className="agenda-modal-field">
                  <span>Data</span>
                  <input
                    aria-label="Data do encaixe"
                    type="date"
                    value={dataEncaixe}
                    onChange={(event) => setDataEncaixe(event.target.value)}
                    onClick={(event) => abrirCalendario(event.currentTarget)}
                  />
                </label>

                <label className="agenda-modal-field">
                  <span>Horário</span>
                  <input
                    aria-label="Horário do encaixe"
                    type="time"
                    value={horaEncaixe}
                    onChange={(event) => setHoraEncaixe(event.target.value)}
                  />
                </label>
              </div>

              <label className="agenda-modal-field">
                <span>
                  Motivo do encaixe <em>(obrigatório)</em>
                </span>
                <textarea
                  aria-label="Motivo do encaixe"
                  value={motivoEncaixe}
                  onChange={(event) => setMotivoEncaixe(event.target.value)}
                  rows={4}
                />
              </label>

              {erroEncaixe && (
                <p className="agenda-modal-error" role="alert">
                  {erroEncaixe}
                </p>
              )}

              <footer className="agenda-modal-actions">
                <button type="button" className="agenda-modal-secondary" onClick={fecharModalEncaixe}>
                  Voltar
                </button>
                <button type="submit" className="agenda-modal-primary">
                  Confirmar encaixe
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}

      {modalConfirmacao && (
        <JanelaConfirmar
          pacienteId={modalConfirmacao.pacienteId}
          inicio={modalConfirmacao.inicio}
          enviando={confirmacaoMutacao.isPending}
          erro={erroConfirmacao}
          onConfirmar={(dados) => confirmacaoMutacao.mutate({ id: modalConfirmacao.agendamentoId, dados })}
          onFechar={() => {
            if (!confirmacaoMutacao.isPending) setModalConfirmacao(null);
          }}
        />
      )}

      {modalCancelamento && (
        <div
          className="agenda-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) fecharModalCancelamento();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-cancelar-consulta"
            aria-busy={cancelamentoEnviando}
            className="agenda-modal agenda-cancel-modal"
          >
            <header className="agenda-modal-header">
              <h2 id="titulo-cancelar-consulta">Cancelar consulta?</h2>
              <button
                type="button"
                aria-label="Fechar modal de cancelamento"
                className="agenda-modal-close"
                onClick={fecharModalCancelamento}
                disabled={cancelamentoEnviando}
              >
                <X aria-hidden="true" />
              </button>
            </header>

            <p className="agenda-modal-description agenda-cancel-description">
              Consulta de <strong>{modalCancelamento.pacienteNome}</strong>{' '}
              {formatarCancelamentoDetalhe(modalCancelamento.inicio)}. O horário ficará livre imediatamente.
            </p>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                confirmarCancelamento();
              }}
            >
              <fieldset className="agenda-modal-field agenda-cancel-solicitante">
                <legend>
                  {ROTULO_ORIGEM} <em>(obrigatório)</em>
                </legend>
                <div className="agenda-cancel-solicitante-opcoes">
                  {SOLICITANTES.map(({ valor, rotulo }) => (
                    <label key={valor}>
                      <input
                        type="radio"
                        name="solicitante-cancelamento-agenda"
                        value={valor}
                        checked={solicitanteCancelamento === valor}
                        onChange={() => {
                          setSolicitanteCancelamento(valor);
                          setErroCancelamento('');
                        }}
                      />
                      {rotulo}
                    </label>
                  ))}
                </div>
              </fieldset>

              <label className="agenda-modal-field agenda-cancel-reason">
                <span>
                  Motivo <em>(obrigatório)</em>
                </span>
                <span className="agenda-modal-select-wrap">
                  <select
                    aria-label="Motivo do cancelamento"
                    value={motivoCancelamento}
                    onChange={(event) => {
                      setMotivoCancelamento(event.target.value);
                      setErroCancelamento('');
                      if (event.target.value !== 'Outro') {
                        setDescricaoMotivoCancelamento('');
                      }
                    }}
                  >
                    <option value="">Selecione</option>
                    {MOTIVOS_DE_CANCELAMENTO.map((opcao) => (
                      <option key={opcao} value={opcao}>
                        {opcao}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
              </label>

              {motivoCancelamento === 'Outro' && (
                <label className="agenda-modal-field agenda-cancel-description-field">
                  <span>
                    Descreva o motivo <em>(obrigatório)</em>
                  </span>
                  <textarea
                    aria-label="Descreva o motivo"
                    value={descricaoMotivoCancelamento}
                    maxLength={500}
                    onChange={(event) => {
                      setDescricaoMotivoCancelamento(event.target.value);
                      setErroCancelamento('');
                    }}
                    rows={4}
                  />
                </label>
              )}

              <aside className="agenda-cancel-warning" aria-label="Confirma antes de continuar">
                <strong>Confirma antes de continuar</strong>
                <span>Esta ação cancela a consulta. Em seguida, a opção de reagendar ficará disponível.</span>
              </aside>

              {erroCancelamento && (
                <p className="agenda-modal-error" role="alert">
                  {erroCancelamento}
                </p>
              )}

              <footer className="agenda-modal-actions">
                <button
                  type="button"
                  className="agenda-modal-secondary"
                  onClick={fecharModalCancelamento}
                  disabled={cancelamentoEnviando}
                >
                  Voltar sem cancelar
                </button>
                <button
                  type="submit"
                  className="agenda-cancel-confirm"
                  disabled={cancelamentoEnviando}
                >
                  {cancelamentoEnviando ? 'Cancelando…' : 'Confirmar cancelamento'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

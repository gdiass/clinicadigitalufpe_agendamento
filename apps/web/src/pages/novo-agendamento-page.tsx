import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  agendaControllerObter,
  agendamentosControllerObter,
  cadastroControllerListarProfissionais,
  cadastroControllerListarServicos,
  criarAgendamentoControllerCriar,
  remarcarAgendamentoControllerRemarcar,
} from '@/lib/api-client';
import type {
  AgendamentoDto,
  ConflitoAoAgendarProblemDto,
  HorarioDaAgendaDto,
  Modalidade,
  TipoAtendimento,
} from '@/lib/api-client/models';
import {
  diaNaClinica,
  formatarDataCurta,
  formatarHora,
  mensagemDoErro,
  nomePaciente,
  textoModalidade,
  textoStatus,
  textoTipoAtendimento,
} from './agendamento-detalhe/formatacao';
import { STATUS_QUE_ACEITAM_REMARCACAO } from './agendamento-detalhe/acoes/remarcar';
import { usePacientesDoCadastro } from '@/hooks/use-pacientes-do-cadastro';
import { LinkSalaVirtual } from './agendamento-detalhe/sala-virtual';
import { useAgora } from './agendamento-detalhe/use-agora';
import { enviarVinculo, MENSAGEM_SEM_PRECEPTOR } from './meus-atendimentos/vincular-estudante';
import { useBuscaPacientes } from './novo-agendamento/use-busca-pacientes';
import './novo-agendamento-page.css';

const TIPOS_DE_ATENDIMENTO: TipoAtendimento[] = ['CONSULTA', 'AVALIACAO', 'PROCEDIMENTO', 'RETORNO'];
const MODALIDADES: Modalidade[] = ['PRESENCIAL', 'REMOTO'];

/** Mensagem da US-10 quando o horário não oferece a modalidade escolhida (a mesma que a API devolve). */
export const MENSAGEM_MODALIDADE_INDISPONIVEL: Record<Modalidade, string> = {
  REMOTO: 'Este horário não oferece atendimento remoto.',
  PRESENCIAL: 'Este horário não oferece atendimento presencial.',
};

/** Motivos de remarcação oferecidos na T03 (US-09); "Outro" pede a descrição. */
export const MOTIVOS_DE_REMARCACAO = [
  'Solicitação do paciente',
  'Indisponibilidade do profissional',
  'Ajuste da agenda da clínica',
  'Outro',
] as const;

type Feedback =
  | { tipo: 'sucesso'; agendamento: AgendamentoDto; remarcacao?: boolean }
  | { tipo: 'erro'; mensagem: string; sugestoes?: ConflitoAoAgendarProblemDto['proximosHorariosLivres'] }
  | null;

/** Horário com slot: pode ser marcado (livre) ou já está ocupado por um agendamento ativo. */
type HorarioComSlot = HorarioDaAgendaDto & { slotId: string };

const STATUS_QUE_LIBERAM_SLOT = ['CANCELADO', 'REMARCADO'];

function ocupaOSlot(horario: HorarioDaAgendaDto): boolean {
  return horario.agendamento !== null && !STATUS_QUE_LIBERAM_SLOT.includes(horario.agendamento.status);
}

function ehModalidade(valor: string | null): valor is Modalidade {
  return valor === 'PRESENCIAL' || valor === 'REMOTO';
}

/** AAAA-MM-DD de um dia que existe no calendário (o `?data=` da URL pode vir com qualquer coisa). */
export function ehDataValida(valor: string | null): valor is string {
  if (!valor || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const [ano, mes, dia] = valor.split('-').map(Number);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia;
}

/**
 * Uma linha por slot da agenda do dia: o livre aparece como livre e o ocupado como ocupado.
 * Um slot com agendamento cancelado ou remarcado aparece só uma vez, como livre.
 */
function slotsDoDia(horarios: HorarioDaAgendaDto[]): { horario: HorarioComSlot; ocupado: boolean }[] {
  const porSlot = new Map<string, { horario: HorarioComSlot; ocupado: boolean }>();
  for (const horario of horarios) {
    if (!horario.slotId) continue; // encaixe não tem slot para marcar
    const ocupado = ocupaOSlot(horario);
    const atual = porSlot.get(horario.slotId);
    if (!atual || ocupado) porSlot.set(horario.slotId, { horario: horario as HorarioComSlot, ocupado });
  }
  return [...porSlot.values()].sort((a, b) => a.horario.inicio.localeCompare(b.horario.inicio));
}

/** T03 — Novo agendamento: paciente, profissional, data, modalidade e horário livre (US-03, US-10). */
export function NovoAgendamentoPage() {
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const [pacienteEscolhido, setPacienteEscolhido] = useState(searchParams.get('paciente') ?? '');
  const [termoBuscaPaciente, setTermoBuscaPaciente] = useState('');
  const [profissionalEscolhido, setProfissionalEscolhido] = useState(searchParams.get('profissional') ?? '');
  // Data inválida na URL (ou apagada no campo) faria a tela quebrar ao formatar: cai no dia de hoje.
  const [data, setData] = useState(() => {
    const daUrl = searchParams.get('data');
    return ehDataValida(daUrl) ? daUrl : diaNaClinica(new Date());
  });
  const [modalidade, setModalidade] = useState<Modalidade>(() => {
    const daUrl = searchParams.get('modalidade');
    return ehModalidade(daUrl) ? daUrl : 'PRESENCIAL';
  });
  const [tipoAtendimento, setTipoAtendimento] = useState<TipoAtendimento>('CONSULTA');
  const [motivo, setMotivo] = useState('');
  // US-11 (T04): estudante opcional, sempre com preceptor; por padrão o profissional do horário.
  const [estudante, setEstudante] = useState('');
  const [preceptorEscolhido, setPreceptorEscolhido] = useState<string | null>(null);
  const [slotEscolhido, setSlotEscolhido] = useState<string | null>(null);
  const [inicioDaUrl, setInicioDaUrl] = useState(searchParams.get('hora'));
  const [feedback, setFeedback] = useState<Feedback>(null);

  // Remarcação (US-09): a T05 abre a T03 com ?remarcar=<id do agendamento original>.
  const remarcarId = searchParams.get('remarcar');
  const emRemarcacao = Boolean(remarcarId);
  const [motivoRemarcacao, setMotivoRemarcacao] = useState('');
  const [descricaoRemarcacao, setDescricaoRemarcacao] = useState('');
  const originalQuery = useQuery({
    queryKey: ['agendamento', remarcarId],
    queryFn: async () => {
      const resposta = await agendamentosControllerObter(remarcarId!);
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    enabled: emRemarcacao,
  });
  const original = originalQuery.data;
  const remarcacaoConcluida = feedback?.tipo === 'sucesso' && feedback.remarcacao === true;
  const originalNaoRemarcavel =
    original !== undefined && !remarcacaoConcluida && !STATUS_QUE_ACEITAM_REMARCACAO.includes(original.status);
  const motivoDaRemarcacao = motivoRemarcacao === 'Outro' ? descricaoRemarcacao.trim() : motivoRemarcacao;

  const profissionaisQuery = useQuery({
    queryKey: ['cadastro', 'profissionais'],
    queryFn: async () => {
      const resposta = await cadastroControllerListarProfissionais();
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
  });

  const servicosQuery = useQuery({
    queryKey: ['cadastro', 'servicos'],
    queryFn: async () => {
      const resposta = await cadastroControllerListarServicos();
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
  });

  // Pacientes vêm do Cadastro, inclusive os cadastrados agora pela recepção na tela de Pacientes.
  const pacientesQuery = usePacientesDoCadastro();
  const pacientes = pacientesQuery.data ?? [];
  const buscaPacientes = useBuscaPacientes(termoBuscaPaciente);
  // Sem paciente escolhido, nada é selecionado por conta própria: agendar para o paciente errado é pior que pedir a escolha.
  const pacienteDesejado = emRemarcacao ? (original?.paciente.id ?? pacienteEscolhido) : pacienteEscolhido;
  const pacienteId =
    pacientes.some((p) => p.id === pacienteDesejado)
    || buscaPacientes.pacientes.some((p) => p.id === pacienteDesejado)
      ? pacienteDesejado
      : '';
  const pacienteSelecionado =
    pacientes.find((paciente) => paciente.id === pacienteId)
    ?? buscaPacientes.pacientes.find((paciente) => paciente.id === pacienteId);
  const pacienteDaUrlDesconhecido =
    pacientesQuery.isSuccess && pacienteEscolhido !== '' && pacienteId === '';

  const profissionais = profissionaisQuery.data ?? [];
  // Sem ?profissional= a tela abre na agenda do primeiro da lista; com um id desconhecido, não escolhe ninguém e avisa.
  const profissionalId = profissionais.some((p) => p.id === profissionalEscolhido)
    ? profissionalEscolhido
    : profissionalEscolhido === ''
      ? (profissionais[0]?.id ?? '')
      : '';
  const profissionalDaUrlDesconhecido = profissionaisQuery.isSuccess && profissionalEscolhido !== '' && profissionalId === '';

  const agendaQuery = useQuery({
    queryKey: ['agenda', data, profissionalId],
    queryFn: async () => {
      const resposta = await agendaControllerObter({ data, profissionalId });
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    enabled: Boolean(profissionalId && data),
  });

  const slots = useMemo(() => slotsDoDia(agendaQuery.data?.horarios ?? []), [agendaQuery.data]);
  // Horário que já começou não pode ser marcado (a API recusa com HORARIO_JA_PASSOU).
  const agora = useAgora();
  const jaPassou = (horario: HorarioDaAgendaDto) => new Date(horario.inicio).getTime() <= agora.getTime();

  // O link "Agendar neste horário" da agenda traz o início do slot em ?hora=; seleciona-o uma vez.
  const slotDaUrl = inicioDaUrl
    ? slots.find(({ horario, ocupado }) => !ocupado && !jaPassou(horario) && horario.inicio === inicioDaUrl)
    : undefined;
  const slotSelecionadoId = slotEscolhido ?? slotDaUrl?.horario.slotId ?? null;
  const selecionado = slots.find(
    ({ horario }) => horario.slotId === slotSelecionadoId && !ocupaOSlot(horario) && !jaPassou(horario),
  );
  const modalidadeIncompativel = selecionado ? selecionado.horario.modalidade !== modalidade : false;
  const ofereceRemoto = slots.some(
    ({ horario, ocupado }) => !ocupado && !jaPassou(horario) && horario.modalidade === 'REMOTO',
  );

  const preceptorId = preceptorEscolhido ?? profissionalId;
  const nomeDoEstudante = estudante.trim();
  const estudanteSemPreceptor = Boolean(nomeDoEstudante) && !preceptorId;

  const criarMutacao = useMutation({
    mutationFn: async (): Promise<AgendamentoDto> => {
      const resposta = await criarAgendamentoControllerCriar({
        slotId: selecionado!.horario.slotId,
        pacienteId,
        tipoAtendimento,
        modalidade,
        motivo: motivo.trim() || undefined,
      });
      if (resposta.status !== 201) throw resposta.data;
      if (!nomeDoEstudante) return resposta.data;
      // O vínculo é uma segunda chamada: se falhar, o agendamento já existe e a tela avisa.
      try {
        return await enviarVinculo(resposta.data.id, { estudante: nomeDoEstudante, preceptorId });
      } catch (erro) {
        throw { ...(erro as object), agendamentoCriado: resposta.data };
      }
    },
    onSuccess: (agendamento) => {
      setFeedback({ tipo: 'sucesso', agendamento });
      setSlotEscolhido(null);
      setInicioDaUrl(null);
      setMotivo('');
      setEstudante('');
      setPreceptorEscolhido(null);
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
    },
    onError: (erro) => {
      const problema = erro as (Partial<ConflitoAoAgendarProblemDto> & { agendamentoCriado?: AgendamentoDto }) | undefined;
      if (problema?.agendamentoCriado) {
        setFeedback({
          tipo: 'erro',
          mensagem: `Agendamento criado, mas o estudante não foi vinculado: ${mensagemDoErro(erro)} Vincule pela tela Meus atendimentos.`,
        });
        void queryClient.invalidateQueries({ queryKey: ['agenda'] });
        return;
      }
      setFeedback({
        tipo: 'erro',
        mensagem: mensagemDoErro(erro, 'Não foi possível criar o agendamento. Tente novamente.'),
        sugestoes: problema?.proximosHorariosLivres,
      });
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
    },
  });

  const remarcarMutacao = useMutation({
    mutationFn: async (): Promise<AgendamentoDto> => {
      const resposta = await remarcarAgendamentoControllerRemarcar(remarcarId!, {
        slotId: selecionado!.horario.slotId,
        motivo: motivoDaRemarcacao,
        modalidade,
      });
      if (resposta.status === 201) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (agendamento) => {
      setFeedback({ tipo: 'sucesso', agendamento, remarcacao: true });
      setSlotEscolhido(null);
      setInicioDaUrl(null);
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
      void queryClient.invalidateQueries({ queryKey: ['agendamento', remarcarId] });
    },
    onError: (erro) => {
      const problema = erro as Partial<ConflitoAoAgendarProblemDto> | undefined;
      setFeedback({
        tipo: 'erro',
        mensagem: mensagemDoErro(erro, 'Não foi possível remarcar. Tente novamente.'),
        sugestoes: problema?.proximosHorariosLivres,
      });
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
      void queryClient.invalidateQueries({ queryKey: ['agendamento', remarcarId] });
    },
  });

  function trocarHorarioDoFiltro() {
    setSlotEscolhido(null);
    setInicioDaUrl(null);
  }

  const enviando = criarMutacao.isPending || remarcarMutacao.isPending;
  const podeConfirmar = emRemarcacao
    ? Boolean(
        original &&
          !originalNaoRemarcavel &&
          !remarcacaoConcluida &&
          selecionado &&
          motivoDaRemarcacao &&
          !modalidadeIncompativel &&
          !enviando,
      )
    : Boolean(pacienteId && selecionado && !modalidadeIncompativel && !estudanteSemPreceptor && !enviando);
  const nomeDoServico = (id: string) => servicosQuery.data?.find((s) => s.id === id)?.nome ?? 'Serviço';

  return (
    <div className="novo-agendamento-page">
      <header className="novo-agendamento-header">
        <div>
          <p className="novo-agendamento-eyebrow">{emRemarcacao ? 'Remarcação' : 'Novo atendimento'}</p>
          <h1>{emRemarcacao ? 'Remarcar agendamento' : 'Novo agendamento'}</h1>
          <p>
            {emRemarcacao
              ? 'Escolha o novo horário e o motivo. O agendamento atual fica como “Remarcado”, ligado ao novo.'
              : 'A consulta será criada como “Aguardando confirmação”.'}
          </p>
        </div>
      </header>

      {emRemarcacao && original && (
        <div className="novo-agendamento-remarcacao" aria-label="Agendamento que será remarcado">
          <span>
            Agendamento atual: <strong>{nomePaciente(original.paciente.id)}</strong> em{' '}
            {formatarDataCurta(original.inicio)} às {formatarHora(original.inicio)} ({textoStatus(original.status)}).
          </span>
          <Link to={`/schedules/appointments/${original.id}`}>Ver agendamento atual</Link>
        </div>
      )}
      {emRemarcacao && originalQuery.isError && (
        <p role="alert" className="novo-agendamento-alerta">
          Não foi possível carregar o agendamento a remarcar.
        </p>
      )}
      {originalNaoRemarcavel && original && (
        <p role="alert" className="novo-agendamento-alerta">
          Este agendamento está como “{textoStatus(original.status)}” e não pode mais ser remarcado.
        </p>
      )}

      {feedback?.tipo === 'sucesso' && (
        <div role="status" className="novo-agendamento-feedback">
          <div className="novo-agendamento-feedback-conteudo">
            <span>
              {feedback.remarcacao ? 'Agendamento remarcado' : 'Agendamento criado'} para{' '}
              {nomePaciente(feedback.agendamento.paciente.id)} em{' '}
              {formatarDataCurta(feedback.agendamento.inicio)} às {formatarHora(feedback.agendamento.inicio)} (
              {textoModalidade(feedback.agendamento.modalidade)}).
            </span>
            <span className="novo-agendamento-feedback-acoes">
              <Link to={`/schedules/appointments/${feedback.agendamento.id}`}>
                {feedback.remarcacao ? 'Ver novo agendamento' : 'Ver agendamento'}
              </Link>
              {feedback.agendamento.salaVirtual && <LinkSalaVirtual link={feedback.agendamento.salaVirtual.link} />}
            </span>
          </div>
          <button type="button" aria-label="Fechar mensagem" onClick={() => setFeedback(null)}>
            <X aria-hidden="true" />
          </button>
        </div>
      )}

      {feedback?.tipo === 'erro' && (
        <div role="alert" className="novo-agendamento-feedback novo-agendamento-feedback-erro">
          <div className="novo-agendamento-feedback-conteudo">
            <span>{feedback.mensagem}</span>
            {feedback.sugestoes && feedback.sugestoes.length > 0 && (
              <span className="novo-agendamento-feedback-acoes">
                Próximos horários livres:
                {feedback.sugestoes.map((sugestao) => (
                  <button
                    key={sugestao.slotId}
                    type="button"
                    className="novo-agendamento-sugestao"
                    onClick={() => {
                      setData(diaNaClinica(sugestao.inicio));
                      setSlotEscolhido(sugestao.slotId);
                      setFeedback(null);
                    }}
                  >
                    {formatarDataCurta(sugestao.inicio)} {formatarHora(sugestao.inicio)}
                  </button>
                ))}
              </span>
            )}
          </div>
          <button type="button" aria-label="Fechar mensagem" onClick={() => setFeedback(null)}>
            <X aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="novo-agendamento-layout">
        <section className="novo-agendamento-card novo-agendamento-dados" aria-labelledby="dados-consulta">
          <h2 id="dados-consulta">1. Dados da consulta</h2>

          {emRemarcacao ? (
            <label className="novo-agendamento-field">
              <span>Paciente</span>
              <span className="novo-agendamento-select">
                <select aria-label="Paciente" value={pacienteId} disabled>
                  {pacienteSelecionado ? (
                    <option value={pacienteSelecionado.id}>{pacienteSelecionado.nome}</option>
                  ) : (
                    <option value={pacienteId}>{nomePaciente(pacienteId)}</option>
                  )}
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
            </label>
          ) : pacienteSelecionado ? (
            <div className="novo-agendamento-paciente-escolhido">
              <span className="novo-agendamento-paciente-rotulo">Paciente</span>
              <strong>{pacienteSelecionado.nome}</strong>
              {pacienteSelecionado.dataNascimento && (
                <span>Nasc. {pacienteSelecionado.dataNascimento.split('-').reverse().join('/')}</span>
              )}
              <button
                type="button"
                onClick={() => {
                  setPacienteEscolhido('');
                  setTermoBuscaPaciente('');
                }}
              >
                Trocar paciente
              </button>
            </div>
          ) : (
            <label className="novo-agendamento-field">
              <span>Pesquisar paciente</span>
              <input
                aria-label="Pesquisar paciente"
                value={termoBuscaPaciente}
                placeholder="Nome ou CNS"
                onChange={(event) => setTermoBuscaPaciente(event.target.value)}
              />
              {termoBuscaPaciente.trim().length > 0 && termoBuscaPaciente.trim().length < 2 && (
                <small className="novo-agendamento-busca-aviso">
                  Digite ao menos 2 caracteres para pesquisar.
                </small>
              )}
              {buscaPacientes.buscando && (
                <small className="novo-agendamento-busca-aviso">Pesquisando pacientes...</small>
              )}
              {buscaPacientes.erro && (
                <small role="alert" className="novo-agendamento-busca-erro">
                  Não foi possível pesquisar pacientes.
                </small>
              )}
              {buscaPacientes.semResultado && (
                <div className="novo-agendamento-sem-resultado">
                  <strong>Nenhum paciente encontrado</strong>
                  <span>A Agenda não cria paciente. Cadastre-o no módulo de Cadastro.</span>
                </div>
              )}
              {buscaPacientes.pacientes.length > 0 && (
                <ul role="list" aria-label="Pacientes encontrados" className="novo-agendamento-resultados">
                  {buscaPacientes.pacientes.map((paciente) => (
                    <li key={paciente.id}>
                      <button
                        type="button"
                        aria-label={`${paciente.nome}${paciente.dataNascimento ? ` · nasc. ${paciente.dataNascimento.split('-').reverse().join('/')}` : ''}`}
                        onClick={() => setPacienteEscolhido(paciente.id)}
                      >
                        <strong>{paciente.nome}</strong>
                        {paciente.dataNascimento && (
                          <span>{paciente.dataNascimento.split('-').reverse().join('/')}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </label>
          )}
            {pacienteDaUrlDesconhecido && (
              <small role="alert" className="novo-agendamento-alerta">
                O paciente indicado no link não foi encontrado no Cadastro. Selecione o paciente.
              </small>
            )}

          <label className="novo-agendamento-field">
            <span>Profissional</span>
            <span className="novo-agendamento-select">
              <select
                aria-label="Profissional"
                value={profissionalId}
                disabled={profissionais.length === 0}
                onChange={(event) => {
                  setProfissionalEscolhido(event.target.value);
                  trocarHorarioDoFiltro();
                }}
              >
                {profissionais.length === 0 ? (
                  <option value="">Carregando profissionais...</option>
                ) : (
                  profissionalId === '' && (
                    <option value="" disabled>
                      Selecione o profissional
                    </option>
                  )
                )}
                {profissionais.map((profissional) => (
                  <option key={profissional.id} value={profissional.id}>
                    {profissional.nome}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
            {profissionalDaUrlDesconhecido && (
              <small role="alert" className="novo-agendamento-alerta">
                O profissional indicado no link não foi encontrado. Selecione o profissional.
              </small>
            )}
          </label>

          <label className="novo-agendamento-field">
            <span>Data</span>
            <input
              aria-label="Data do novo agendamento"
              type="date"
              value={data}
              onChange={(event) => {
                // Backspace ou "limpar" do seletor mandam "": mantém o dia atual (como na T01).
                if (!ehDataValida(event.target.value)) return;
                setData(event.target.value);
                trocarHorarioDoFiltro();
              }}
            />
          </label>

          <fieldset className="novo-agendamento-field novo-agendamento-modalidade">
            <legend>Modalidade</legend>
            <div role="radiogroup" aria-label="Modalidade" className="novo-agendamento-modalidade-opcoes">
              {MODALIDADES.map((opcao) => (
                <label key={opcao} className={opcao === modalidade ? 'ativa' : undefined}>
                  <input
                    type="radio"
                    name="modalidade"
                    value={opcao}
                    checked={opcao === modalidade}
                    onChange={() => setModalidade(opcao)}
                  />
                  {textoModalidade(opcao)}
                </label>
              ))}
            </div>
            {modalidade === 'REMOTO' && (
              <small className="novo-agendamento-dica">
                O atendimento acontece na sala virtual do Telessaúde. O link é gerado ao confirmar.
              </small>
            )}
          </fieldset>

          {emRemarcacao ? (
            <>
              <label className="novo-agendamento-field">
                <span>Motivo da remarcação</span>
                <span className="novo-agendamento-select">
                  <select
                    aria-label="Motivo da remarcação"
                    value={motivoRemarcacao}
                    onChange={(event) => setMotivoRemarcacao(event.target.value)}
                  >
                    <option value="" disabled>
                      Selecione o motivo
                    </option>
                    {MOTIVOS_DE_REMARCACAO.map((opcao) => (
                      <option key={opcao} value={opcao}>
                        {opcao}
                      </option>
                    ))}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
              </label>
              {motivoRemarcacao === 'Outro' && (
                <label className="novo-agendamento-field">
                  <span>Descreva o motivo</span>
                  <input
                    aria-label="Descreva o motivo"
                    value={descricaoRemarcacao}
                    maxLength={500}
                    onChange={(event) => setDescricaoRemarcacao(event.target.value)}
                  />
                </label>
              )}
            </>
          ) : (
          <>
          <label className="novo-agendamento-field">
            <span>Tipo de atendimento</span>
            <span className="novo-agendamento-select">
              <select
                aria-label="Tipo de atendimento"
                value={tipoAtendimento}
                onChange={(event) => setTipoAtendimento(event.target.value as TipoAtendimento)}
              >
                {TIPOS_DE_ATENDIMENTO.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {textoTipoAtendimento(tipo)}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
          </label>

          <label className="novo-agendamento-field">
            <span>Motivo</span>
            <input
              aria-label="Motivo"
              value={motivo}
              maxLength={500}
              placeholder="Opcional"
              onChange={(event) => setMotivo(event.target.value)}
            />
          </label>
          </>
          )}

          {!emRemarcacao && (
          <>
          <label className="novo-agendamento-field">
            <span>Estudante (opcional)</span>
            <input
              aria-label="Estudante"
              value={estudante}
              maxLength={120}
              placeholder="Quem participa do atendimento sob supervisão"
              onChange={(event) => setEstudante(event.target.value)}
            />
          </label>

          {nomeDoEstudante && (
            <label className="novo-agendamento-field">
              <span>Preceptor responsável</span>
              <span className="novo-agendamento-select">
                <select
                  aria-label="Preceptor responsável"
                  value={preceptorId}
                  onChange={(event) => setPreceptorEscolhido(event.target.value)}
                >
                  <option value="">Sem preceptor</option>
                  {profissionais.map((profissional) => (
                    <option key={profissional.id} value={profissional.id}>
                      {profissional.nome}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
              {estudanteSemPreceptor && (
                <small role="alert" className="novo-agendamento-alerta">
                  {MENSAGEM_SEM_PRECEPTOR}
                </small>
              )}
            </label>
          )}
          </>
          )}

          {modalidadeIncompativel && (
            <p role="alert" className="novo-agendamento-alerta">
              {MENSAGEM_MODALIDADE_INDISPONIVEL[modalidade]}
            </p>
          )}

          <button
            type="button"
            className="novo-agendamento-confirmar"
            disabled={!podeConfirmar}
            onClick={() => {
              setFeedback(null);
              if (emRemarcacao) remarcarMutacao.mutate();
              else criarMutacao.mutate();
            }}
          >
            {emRemarcacao
              ? remarcarMutacao.isPending
                ? 'Remarcando...'
                : 'Confirmar remarcação'
              : criarMutacao.isPending
                ? 'Agendando...'
                : 'Confirmar agendamento'}
          </button>
        </section>

        <section className="novo-agendamento-card novo-agendamento-horarios" aria-labelledby="horarios-agendamento">
          <h2 id="horarios-agendamento">2. Escolha o horário</h2>
          <p>
            Horários da agenda de {formatarDataCurta(`${data}T12:00:00-03:00`)}.
            {modalidade === 'REMOTO' && !ofereceRemoto && slots.length > 0 && ' Nenhum horário livre remoto neste dia.'}
          </p>

          {agendaQuery.isLoading || profissionaisQuery.isLoading ? (
            <p className="novo-agendamento-vazio">Carregando horários...</p>
          ) : agendaQuery.isError || profissionaisQuery.isError ? (
            <p role="alert" className="novo-agendamento-vazio">
              Não foi possível carregar os horários.{' '}
              <button type="button" className="novo-agendamento-sugestao" onClick={() => void agendaQuery.refetch()}>
                Tentar de novo
              </button>
            </p>
          ) : !profissionalId ? (
            <p className="novo-agendamento-vazio">Selecione um profissional para ver os horários.</p>
          ) : slots.length === 0 ? (
            <p className="novo-agendamento-vazio">Este profissional não tem disponibilidade neste dia.</p>
          ) : (
            <div className="novo-agendamento-slots">
              {slots.map(({ horario, ocupado }) => {
                const hora = formatarHora(horario.inicio);
                const atual = emRemarcacao && horario.agendamento?.id === remarcarId;
                const ativo = horario.slotId === selecionado?.horario.slotId;
                const passou = !ocupado && jaPassou(horario);
                const outraModalidade = horario.modalidade !== modalidade;
                const classes = ['novo-agendamento-slot'];
                if (ativo) classes.push('selecionado');
                else if (ocupado || passou) classes.push('ocupado');
                else if (outraModalidade) classes.push('outra-modalidade');
                return (
                  <button
                    key={horario.slotId}
                    type="button"
                    disabled={ocupado || passou}
                    aria-pressed={ativo}
                    aria-label={`${hora} ${textoModalidade(horario.modalidade)} ${atual ? 'horário atual' : ocupado ? 'ocupado' : passou ? 'encerrado' : 'livre'}`}
                    className={classes.join(' ')}
                    title={`${nomeDoServico(horario.servico.id)} · ${textoModalidade(horario.modalidade)}`}
                    onClick={() => {
                      setSlotEscolhido(horario.slotId);
                      setInicioDaUrl(null);
                    }}
                  >
                    <strong>{hora}</strong>
                    <span>
                      {atual ? '• Horário atual' : ocupado ? '× Ocupado' : passou ? '— Já passou' : ativo ? '✓ Selecionado' : '✓ Livre'}
                    </span>
                    <span className="novo-agendamento-slot-modalidade">{textoModalidade(horario.modalidade)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { ActionFeedback, ErrorState, LoadingState } from '@/components/ui/state-feedback';
import {
  agendamentosControllerObter,
  cadastroControllerListarProfissionais,
  cadastroControllerListarServicos,
} from '@/lib/api-client';
import type { AgendamentoDto } from '@/lib/api-client/models';
import { ACOES_DO_DETALHE, type AcaoDoDetalhe } from './acoes';
import { aplicarNaAgenda } from './cache-da-agenda';
import { LinkSalaVirtual, salaVirtualAberta } from './sala-virtual';
import './agendamento-detalhe-page.css';
import {
  formatarData,
  formatarDataHora,
  formatarHora,
  mensagemDoErro,
  nomePaciente,
  textoCanalConfirmacao,
  textoModalidade,
  textoStatus,
  textoTipoAtendimento,
  varianteStatus,
} from './formatacao';
import { usePacientesDoCadastro } from '@/hooks/use-pacientes-do-cadastro';

export function chaveDoAgendamento(id: string) {
  return ['agendamento', id] as const;
}

/** O feedback guarda o id do agendamento a que se refere: ao navegar para outro, ele não aparece. */
type Feedback = { agendamentoId: string; tipo: 'success' | 'error'; mensagem: string } | null;

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="t05-campo-rotulo">{rotulo}</dt>
      <dd className="t05-campo-valor">{children}</dd>
    </div>
  );
}

function DadosDoAgendamento({
  agendamento,
  nomeProfissional,
  nomeServico,
  nomeDoPreceptor,
}: {
  agendamento: AgendamentoDto;
  nomeProfissional: string;
  nomeServico: string;
  nomeDoPreceptor?: string;
}) {
  return (
    <section aria-labelledby="t05-dados" className="t05-cartao">
      <h2 id="t05-dados" className="t05-secao-titulo">
        Dados do agendamento
      </h2>
      <dl className="t05-dados">
        <Campo rotulo="Data">{formatarData(agendamento.inicio)}</Campo>
        <Campo rotulo="Horário">
          {formatarHora(agendamento.inicio)} – {formatarHora(agendamento.fim)}
        </Campo>
        <Campo rotulo="Profissional">{nomeProfissional}</Campo>
        <Campo rotulo="Serviço">{nomeServico}</Campo>
        <Campo rotulo="Tipo">{textoTipoAtendimento(agendamento.tipoAtendimento)}</Campo>
        <Campo rotulo="Modalidade">{textoModalidade(agendamento.modalidade)}</Campo>
        {agendamento.encaixe && (
          <Campo rotulo="Encaixe">Autorizado por {agendamento.encaixeAutorizadoPor ?? 'não informado'}</Campo>
        )}
        {agendamento.salaVirtual && (
          <Campo rotulo="Sala virtual (Telessaúde)">
            {salaVirtualAberta(agendamento.status) ? (
              <LinkSalaVirtual link={agendamento.salaVirtual.link} />
            ) : (
              <span>Sala encerrada ({textoStatus(agendamento.status)}).</span>
            )}
          </Campo>
        )}
        {agendamento.motivo && <Campo rotulo="Motivo">{agendamento.motivo}</Campo>}
        {agendamento.estudante && (
          <Campo rotulo="Estudante">
            {agendamento.estudante}
            {agendamento.preceptor && ` · preceptor: ${nomeDoPreceptor ?? 'profissional do Cadastro'}`}
          </Campo>
        )}
        {agendamento.confirmadoEm && (
          <Campo rotulo="Confirmação">
            {formatarDataHora(agendamento.confirmadoEm)}
            {agendamento.canalConfirmacao && ` · ${textoCanalConfirmacao(agendamento.canalConfirmacao)}`}
          </Campo>
        )}
        {agendamento.chegadaEm && <Campo rotulo="Chegada">{formatarDataHora(agendamento.chegadaEm)}</Campo>}
        {agendamento.inicioAtendimentoEm && (
          <Campo rotulo="Início do atendimento">{formatarDataHora(agendamento.inicioAtendimentoEm)}</Campo>
        )}
        {agendamento.fimAtendimentoEm && (
          <Campo rotulo="Fim do atendimento">{formatarDataHora(agendamento.fimAtendimentoEm)}</Campo>
        )}
        {agendamento.canceladoEm && <Campo rotulo="Cancelado em">{formatarDataHora(agendamento.canceladoEm)}</Campo>}
        {agendamento.motivoCancelamento && (
          <Campo rotulo="Motivo do cancelamento">{agendamento.motivoCancelamento}</Campo>
        )}
        {agendamento.remarcadoParaId && (
          <Campo rotulo="Remarcado para">
            <Link to={`/schedules/appointments/${agendamento.remarcadoParaId}`} className="t05-link">
              novo agendamento
            </Link>
          </Campo>
        )}
        {agendamento.agendamentoOrigemId && (
          <Campo rotulo="Remarcado a partir de">
            <Link
              to={`/schedules/appointments/${agendamento.agendamentoOrigemId}`}
              className="t05-link"
            >
              agendamento original
            </Link>
          </Campo>
        )}
      </dl>
    </section>
  );
}

function HistoricoDoAgendamento({ agendamento }: { agendamento: AgendamentoDto }) {
  return (
    <section aria-labelledby="t05-historico" className="t05-cartao">
      <h2 id="t05-historico" className="t05-secao-titulo">
        Histórico de status
      </h2>
      {agendamento.historico.length === 0 ? (
        <p className="t05-vazio">Nenhuma troca de estado registrada.</p>
      ) : (
        <ol className="t05-historico" aria-label="Histórico de status">
          {agendamento.historico.map((registro) => (
            <li key={registro.id}>
              <p className="t05-historico-troca">
                {registro.statusAnterior
                  ? `${textoStatus(registro.statusAnterior)} → ${textoStatus(registro.statusNovo)}`
                  : `Criado como ${textoStatus(registro.statusNovo)}`}
              </p>
              <p className="t05-historico-meta">
                {formatarDataHora(registro.em)} · responsável {registro.responsavelId.slice(-6).toUpperCase()}
              </p>
              {registro.observacao && <p className="t05-historico-obs">{registro.observacao}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function AreaDeAcoes({
  agendamento,
  acoes,
  onConcluida,
  onErro,
}: {
  agendamento: AgendamentoDto;
  acoes: AcaoDoDetalhe[];
  onConcluida: (atualizado: AgendamentoDto, mensagem: string) => void;
  onErro: (mensagem: string) => void;
}) {
  return (
    <section aria-labelledby="t05-acoes" className="t05-cartao">
      <h2 id="t05-acoes" className="t05-secao-titulo">
        Ações
      </h2>
      {acoes.length === 0 ? (
        <p className="t05-vazio">Nenhuma ação disponível.</p>
      ) : (
        <div className="t05-acoes" data-testid="t05-acoes">
          {acoes.map(({ id, Componente }) => (
            <Componente key={id} agendamento={agendamento} onConcluida={onConcluida} onErro={onErro} />
          ))}
        </div>
      )}
    </section>
  );
}

/** T05 — Detalhe do agendamento: estado, dados, histórico e as ações liberadas pelo estado. */
export function AgendamentoDetalhePage({ acoes = ACOES_DO_DETALHE }: { acoes?: AcaoDoDetalhe[] }) {
  usePacientesDoCadastro(); // nomes dos pacientes do Cadastro, inclusive os recém-cadastrados
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<Feedback>(null);

  const agendamentoQuery = useQuery({
    queryKey: chaveDoAgendamento(id),
    queryFn: async () => {
      const resposta = await agendamentosControllerObter(id);
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    enabled: Boolean(id),
  });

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

  function aoConcluirAcao(atualizado: AgendamentoDto, mensagem: string) {
    queryClient.setQueryData(chaveDoAgendamento(atualizado.id), atualizado);
    void aplicarNaAgenda(queryClient, atualizado);
    setFeedback({ agendamentoId: atualizado.id, tipo: 'success', mensagem });
  }

  function aoFalharAcao(mensagem: string) {
    setFeedback({ agendamentoId: id, tipo: 'error', mensagem });
    // O bloqueio costuma vir de uma mudança feita em outra tela: recarrega para mostrar o estado real.
    void queryClient.invalidateQueries({ queryKey: chaveDoAgendamento(id) });
  }

  const voltar = (
    <Link to="/schedules/home" className="t05-voltar">
      <ArrowLeft size={16} aria-hidden="true" />
      Voltar para a agenda
    </Link>
  );

  if (agendamentoQuery.isLoading) {
    return <LoadingState message="Carregando agendamento..." />;
  }

  if (agendamentoQuery.isError || !agendamentoQuery.data) {
    const status = (agendamentoQuery.error as { status?: number } | null)?.status;
    return (
      <div className="t05">
        {voltar}
        <ErrorState
          title={status === 404 ? 'Agendamento não encontrado' : 'Não foi possível carregar o agendamento'}
          message={mensagemDoErro(agendamentoQuery.error, 'Tente novamente em instantes.')}
          onRetry={status === 404 ? undefined : () => void agendamentoQuery.refetch()}
        />
      </div>
    );
  }

  const agendamento = agendamentoQuery.data;
  const nomeProfissional =
    profissionaisQuery.data?.find((p) => p.id === agendamento.profissional.id)?.nome ?? 'Profissional não identificado';
  const nomeServico =
    servicosQuery.data?.find((s) => s.id === agendamento.servico.id)?.nome ?? 'Serviço não identificado';
  const nomeDoPreceptor = agendamento.preceptor
    ? profissionaisQuery.data?.find((p) => p.id === agendamento.preceptor?.id)?.nome
    : undefined;

  return (
    <div className="t05">
      {voltar}

      <header className="t05-cartao t05-cabecalho">
        <div>
          <p className="t05-sobretitulo">Detalhe do agendamento</p>
          <h1 className="t05-titulo">{nomePaciente(agendamento.paciente.id)}</h1>
          <p className="t05-subtitulo">
            {formatarData(agendamento.inicio)}, às {formatarHora(agendamento.inicio)}
            {agendamento.modalidade === 'REMOTO' && ' · atendimento remoto'}
          </p>
        </div>
        <Badge
          variant={varianteStatus(agendamento.status)}
          className="t05-estado"
          aria-label={`Estado: ${textoStatus(agendamento.status)}`}
        >
          {textoStatus(agendamento.status)}
        </Badge>
      </header>

      {feedback?.agendamentoId === agendamento.id && (
        <ActionFeedback type={feedback.tipo} message={feedback.mensagem} onClose={() => setFeedback(null)} />
      )}

      {/* key: as ações (janela aberta, envio em andamento) não passam de um agendamento para outro. */}
      <AreaDeAcoes
        key={agendamento.id}
        agendamento={agendamento}
        acoes={acoes}
        onConcluida={aoConcluirAcao}
        onErro={aoFalharAcao}
      />

      <div className="t05-colunas">
        <DadosDoAgendamento
          agendamento={agendamento}
          nomeProfissional={nomeProfissional}
          nomeServico={nomeServico}
          nomeDoPreceptor={nomeDoPreceptor}
        />
        <HistoricoDoAgendamento agendamento={agendamento} />
      </div>
    </div>
  );
}

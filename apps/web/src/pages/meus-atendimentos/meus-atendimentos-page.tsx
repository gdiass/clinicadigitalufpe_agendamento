import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { ActionFeedback, EmptyState, ErrorState, LoadingState } from '@/components/ui/state-feedback';
import { usePerfil } from '@/hooks/use-perfil';
import { usePacientesDoCadastro } from '@/hooks/use-pacientes-do-cadastro';
import { agendaControllerObter } from '@/lib/api-client';
import type { AgendamentoDto, HorarioDaAgendaDto, StatusAgendamento } from '@/lib/api-client/models';
import { chaveDoAgendamento } from '../agendamento-detalhe/agendamento-detalhe-page';
import { aplicarNaAgenda } from '../agendamento-detalhe/cache-da-agenda';
import {
  diaNaClinica,
  formatarData,
  formatarHora,
  nomePaciente,
  textoStatus,
  textoTipoAtendimento,
  varianteStatus,
} from '../agendamento-detalhe/formatacao';
import { LinkSalaVirtual, salaVirtualAberta, SeloRemoto } from '../agendamento-detalhe/sala-virtual';
import { EncerrarAtendimentoAcao, IniciarAtendimentoAcao } from './acoes-de-atendimento';
import { VincularEstudanteAcao } from './vincular-estudante';
import './meus-atendimentos-page.css';

/** Estados que já não pertencem ao dia de atendimento do profissional. */
const FORA_DA_LISTA: StatusAgendamento[] = ['CANCELADO', 'REMARCADO'];

/** Onde o Prontuário (módulo 06) vai abrir. [VALIDAR] rota com o time do Prontuário. */
export const PRONTUARIO_DISPONIVEL = false;

type Feedback = { tipo: 'success' | 'error'; mensagem: string } | null;
type HorarioComAgendamento = HorarioDaAgendaDto & { agendamento: NonNullable<HorarioDaAgendaDto['agendamento']> };

function temAgendamentoNaLista(horario: HorarioDaAgendaDto): horario is HorarioComAgendamento {
  return horario.agendamento !== null && !FORA_DA_LISTA.includes(horario.agendamento.status);
}

function SituacaoSemAcao({ status }: { status: StatusAgendamento }) {
  if (status === 'AGENDADO' || status === 'CONFIRMADO') {
    return <span className="t08-aguardando">Aguardando chegada na recepção</span>;
  }
  return null;
}

function LinkProntuario({ status }: { status: StatusAgendamento }) {
  if (status !== 'CHEGOU' && status !== 'EM_ATENDIMENTO' && status !== 'REALIZADO') return null;
  return (
    <span
      className="t08-prontuario"
      title="A integração com o Prontuário ainda não está disponível."
      aria-disabled={!PRONTUARIO_DISPONIVEL}
    >
      <FileText size={16} aria-hidden="true" />
      Prontuário (em breve)
    </span>
  );
}

/** T08 — Meus atendimentos: lista do dia do profissional, com iniciar e encerrar (US-06). */
export function MeusAtendimentosPage() {
  usePacientesDoCadastro(); // nomes dos pacientes do Cadastro, inclusive os recém-cadastrados
  const queryClient = useQueryClient();
  const { perfil, profissionalId, isLoading: perfilCarregando } = usePerfil();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const hoje = diaNaClinica(new Date());

  const agendaQuery = useQuery({
    queryKey: ['agenda', hoje, profissionalId ?? null],
    queryFn: async () => {
      const resposta = await agendaControllerObter({ data: hoje, profissionalId });
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    enabled: Boolean(profissionalId),
  });

  function aoConcluir(atualizado: AgendamentoDto, mensagem: string) {
    queryClient.setQueryData(chaveDoAgendamento(atualizado.id), atualizado);
    // A linha troca de estado na hora (e o botão da ação some), sem esperar o refetch da agenda.
    void aplicarNaAgenda(queryClient, atualizado);
    setFeedback({ tipo: 'success', mensagem });
  }

  function aoFalhar(mensagem: string) {
    setFeedback({ tipo: 'error', mensagem });
    void queryClient.invalidateQueries({ queryKey: ['agenda'] });
  }

  const cabecalho = (
    <header className="t08-cabecalho">
      <p className="t08-sobretitulo">Atendimento clínico</p>
      <h1 className="t08-titulo">Meus atendimentos</h1>
      <p className="t08-subtitulo">{formatarData(`${hoje}T12:00:00-03:00`)}</p>
    </header>
  );

  if (perfilCarregando) return <LoadingState message="Carregando seu perfil..." />;

  if (perfil !== 'PROFISSIONAL') {
    return (
      <div className="t08">
        {cabecalho}
        <EmptyState
          title="Tela do profissional de saúde"
          description="Meus atendimentos mostra a lista do dia de quem atende. Entre com um perfil de profissional."
        />
      </div>
    );
  }

  if (!profissionalId) {
    return (
      <div className="t08">
        {cabecalho}
        <EmptyState
          title="Usuário sem profissional vinculado"
          description="Seu usuário ainda não está vinculado a um profissional do Cadastro. Fale com a coordenação da clínica."
        />
      </div>
    );
  }

  const horarios = (agendaQuery.data?.horarios ?? []).filter(temAgendamentoNaLista);

  return (
    <div className="t08">
      {cabecalho}

      {feedback && (
        <ActionFeedback type={feedback.tipo} message={feedback.mensagem} onClose={() => setFeedback(null)} />
      )}

      {agendaQuery.isLoading ? (
        <LoadingState message="Carregando atendimentos do dia..." />
      ) : agendaQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar seus atendimentos"
          onRetry={() => void agendaQuery.refetch()}
        />
      ) : horarios.length === 0 ? (
        <EmptyState title="Nenhum atendimento hoje" description="Você não tem pacientes agendados para hoje." />
      ) : (
        <ul className="t08-lista" aria-label="Atendimentos do dia">
          {horarios.map(({ inicio, fim, modalidade, agendamento }) => (
            <li
              key={agendamento.id}
              className="t08-item"
            >
              <div className="t08-paciente-area">
                <div className="t08-horario">
                  <p className="t08-hora">{formatarHora(inicio)}</p>
                  <p className="t08-hora-fim">{formatarHora(fim)}</p>
                </div>
                <div>
                  <div className="t08-nome-linha">
                    <Link
                      to={`/schedules/appointments/${agendamento.id}`}
                      className="t08-nome"
                    >
                      {nomePaciente(agendamento.paciente.id)}
                    </Link>
                    <Badge variant={varianteStatus(agendamento.status)} className="t08-estado">
                      {textoStatus(agendamento.status)}
                    </Badge>
                    <SeloRemoto modalidade={modalidade} />
                  </div>
                  <p className="t08-tipo">
                    {textoTipoAtendimento(agendamento.tipoAtendimento)}
                  </p>
                  {agendamento.estudante && (
                    <p className="t08-estudante">Estudante: {agendamento.estudante} (você é o preceptor)</p>
                  )}
                </div>
              </div>

              <div className="t08-acoes">
                {agendamento.linkSalaVirtual && salaVirtualAberta(agendamento.status) && <LinkSalaVirtual link={agendamento.linkSalaVirtual} rotulo="Entrar na sala" />}
                <LinkProntuario status={agendamento.status} />
                <SituacaoSemAcao status={agendamento.status} />
                <IniciarAtendimentoAcao
                  agendamentoId={agendamento.id}
                  status={agendamento.status}
                  onConcluida={aoConcluir}
                  onErro={aoFalhar}
                />
                <EncerrarAtendimentoAcao
                  agendamentoId={agendamento.id}
                  status={agendamento.status}
                  onConcluida={aoConcluir}
                  onErro={aoFalhar}
                />
                <VincularEstudanteAcao
                  agendamentoId={agendamento.id}
                  status={agendamento.status}
                  estudanteAtual={agendamento.estudante}
                  preceptorId={profissionalId}
                  onConcluida={aoConcluir}
                  onErro={aoFalhar}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CalendarX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/auth-context';
import { cancelarAgendamentoControllerCancelar } from '@/lib/api-client';
import type { AgendamentoDto, SolicitanteCancelamento, StatusAgendamento } from '@/lib/api-client/models';
import { formatarData, formatarDataHora, formatarHora, mensagemDoErro, nomePaciente } from '../formatacao';
import type { AcaoDoDetalheProps } from './index';
import { JanelaAcao } from './janela-acao';
import './acoes.css';

/** Estados que podem ser cancelados (RN08). */
export const STATUS_QUE_ACEITAM_CANCELAMENTO: StatusAgendamento[] = ['AGENDADO', 'CONFIRMADO'];

/** Motivos da T06 e da agenda. [VALIDAR COM CLÍNICA] lista padronizada. */
export const MOTIVOS_DE_CANCELAMENTO = [
  'Paciente com viagem',
  'Imprevisto pessoal',
  'Problema de saúde',
  'Conflito de horário',
  'Outro',
] as const;

/**
 * Origem do cancelamento (decisão do time): o paciente pede, ou, se ele esqueceu de cancelar,
 * a recepção confirma com ele que não vai comparecer e cancela. O canal em que o próprio
 * paciente cancela sozinho (portal, link no e-mail) fica para depois.
 */
export const SOLICITANTES: { valor: SolicitanteCancelamento; rotulo: string }[] = [
  { valor: 'PACIENTE', rotulo: 'Paciente pediu' },
  { valor: 'RECEPCAO', rotulo: 'Recepção confirmou que o paciente não vai' },
];

export const ROTULO_ORIGEM = 'Origem do cancelamento';

export const MENSAGEM_SEM_MOTIVO = 'Informe o motivo do cancelamento.';
export const MENSAGEM_SEM_SOLICITANTE = 'Informe a origem do cancelamento.';

export interface DadosDoCancelamento {
  motivo: string;
  solicitante: SolicitanteCancelamento;
}

/**
 * Confere o formulário de cancelamento e devolve os dados para a API, ou a mensagem de erro.
 * Usado pela T06 e pelo modal de cancelamento da agenda.
 */
export function validarCancelamento(
  motivoEscolhido: string,
  descricao: string,
  solicitante: SolicitanteCancelamento | '',
): { dados: DadosDoCancelamento } | { erro: string } {
  const motivo = motivoEscolhido === 'Outro' ? descricao.trim() : motivoEscolhido;
  if (!motivo) return { erro: MENSAGEM_SEM_MOTIVO };
  if (!solicitante) return { erro: MENSAGEM_SEM_SOLICITANTE };
  return { dados: { motivo, solicitante } };
}

function JanelaCancelar({
  agendamento,
  enviando,
  onConfirmar,
  onFechar,
}: {
  agendamento: AgendamentoDto;
  enviando: boolean;
  onConfirmar: (dados: DadosDoCancelamento) => void;
  onFechar: () => void;
}) {
  const { user } = useAuth();
  const [solicitante, setSolicitante] = useState<SolicitanteCancelamento | ''>('');
  const [motivo, setMotivo] = useState('');
  const [descricao, setDescricao] = useState('');
  const [erro, setErro] = useState('');

  function confirmar() {
    const resultado = validarCancelamento(motivo, descricao, solicitante);
    if ('erro' in resultado) {
      setErro(resultado.erro);
      return;
    }
    onConfirmar(resultado.dados);
  }

  return (
    <JanelaAcao
      titulo="Cancelar agendamento?"
      descricao={
        <>
          Atendimento de {nomePaciente(agendamento.paciente.id)} em {formatarData(agendamento.inicio)}, às{' '}
          {formatarHora(agendamento.inicio)}. O horário volta a ficar livre; o registro continua no histórico.
        </>
      }
      rotuloConfirmar="Confirmar cancelamento"
      rotuloVoltar="Voltar sem cancelar"
      enviando={enviando}
      erro={erro}
      onConfirmar={confirmar}
      onFechar={onFechar}
    >
      <fieldset className="janela-campo janela-fieldset">
        <legend className="janela-rotulo">{ROTULO_ORIGEM} (obrigatório)</legend>
        <div className="janela-opcoes">
          {SOLICITANTES.map(({ valor, rotulo }) => (
            <label key={valor} className="janela-opcao">
              <input
                type="radio"
                name="solicitante-cancelamento"
                value={valor}
                checked={solicitante === valor}
                onChange={() => {
                  setSolicitante(valor);
                  setErro('');
                }}
              />
              {rotulo}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="janela-campo">
        <span className="janela-rotulo">Motivo (obrigatório)</span>
        <select
          value={motivo}
          onChange={(evento) => {
            setMotivo(evento.target.value);
            setErro('');
          }}
          className="janela-select"
        >
          <option value="">Selecione</option>
          {MOTIVOS_DE_CANCELAMENTO.map((opcao) => (
            <option key={opcao} value={opcao}>
              {opcao}
            </option>
          ))}
        </select>
      </label>

      {motivo === 'Outro' && (
        <label className="janela-campo janela-campo--descricao">
          <span className="janela-rotulo">Descreva o motivo</span>
          <textarea
            value={descricao}
            maxLength={500}
            onChange={(evento) => {
              setDescricao(evento.target.value);
              setErro('');
            }}
            className="janela-textarea"
          />
        </label>
      )}

      <p className="janela-automatico">
        Registrado por {user?.name ?? 'você'} em {formatarDataHora(new Date().toISOString())} (automático).
      </p>
    </JanelaAcao>
  );
}

/** Ação "Cancelar agendamento" da T05, que abre a janela T06 (US-08). */
export function CancelarAcao({ agendamento, onConcluida, onErro }: AcaoDoDetalheProps) {
  const [janelaAberta, setJanelaAberta] = useState(false);

  const mutacao = useMutation({
    mutationFn: async (dados: DadosDoCancelamento): Promise<AgendamentoDto> => {
      const resposta = await cancelarAgendamentoControllerCancelar(agendamento.id, dados);
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (atualizado) => {
      setJanelaAberta(false);
      onConcluida(atualizado, 'Agendamento cancelado. O horário voltou a ficar livre.');
    },
    onError: (erro) => {
      setJanelaAberta(false);
      onErro(mensagemDoErro(erro));
    },
  });

  if (!STATUS_QUE_ACEITAM_CANCELAMENTO.includes(agendamento.status)) {
    return null;
  }

  return (
    <div className="acao-t05">
      <Button
        variant="destructive"
        onClick={() => setJanelaAberta(true)}
        className="acao-t05-botao"
      >
        <CalendarX size={16} aria-hidden="true" />
        Cancelar agendamento
      </Button>
      {janelaAberta && (
        <JanelaCancelar
          agendamento={agendamento}
          enviando={mutacao.isPending}
          onConfirmar={(dados) => mutacao.mutate(dados)}
          onFechar={() => setJanelaAberta(false)}
        />
      )}
    </div>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmarAgendamentoControllerConfirmar } from '@/lib/api-client';
import type { AgendamentoDto, CanalConfirmacao, ConfirmarAgendamentoDto } from '@/lib/api-client/models';
import { formatarDataCurta, formatarHora, mensagemDoErro, nomePaciente, textoCanalConfirmacao } from '../formatacao';
import type { AcaoDoDetalheProps } from './index';
import { JanelaAcao } from './janela-acao';
import './acoes.css';

/** Canais oferecidos na janela, na ordem do mais comum para o menos comum. */
export const CANAIS_DE_CONFIRMACAO: CanalConfirmacao[] = ['TELEFONE', 'MENSAGEM', 'PRESENCIAL', 'OUTRO'];

/** Envia a confirmação (US-04) e devolve o agendamento atualizado, ou lança o ProblemDetails. */
export async function enviarConfirmacao(id: string, dados: ConfirmarAgendamentoDto): Promise<AgendamentoDto> {
  const resposta = await confirmarAgendamentoControllerConfirmar(id, dados);
  if (resposta.status === 200) return resposta.data;
  throw resposta.data;
}

/**
 * Janela de confirmação de presença (US-04): canal obrigatório (telefone já marcado) e observação
 * opcional. Usada pela ação da T05 e pelo botão "Confirmar" da agenda (T01).
 */
export function JanelaConfirmar({
  pacienteId,
  inicio,
  enviando,
  erro,
  onConfirmar,
  onFechar,
}: {
  pacienteId: string;
  inicio: string;
  enviando: boolean;
  erro?: string;
  onConfirmar: (dados: ConfirmarAgendamentoDto) => void;
  onFechar: () => void;
}) {
  const [canal, setCanal] = useState<CanalConfirmacao>('TELEFONE');
  const [observacao, setObservacao] = useState('');

  return (
    <JanelaAcao
      titulo="Confirmar presença?"
      descricao={
        <>
          {nomePaciente(pacienteId)} confirmou o atendimento de {formatarDataCurta(inicio)} às {formatarHora(inicio)}.
          A data e a hora da confirmação são registradas agora.
        </>
      }
      rotuloConfirmar="Confirmar presença"
      varianteConfirmar="default"
      enviando={enviando}
      erro={erro}
      onConfirmar={() => onConfirmar({ canal, observacao: observacao.trim() || undefined })}
      onFechar={onFechar}
    >
      <label className="janela-campo">
        <span className="janela-rotulo">Canal da confirmação</span>
        <select
          value={canal}
          onChange={(evento) => setCanal(evento.target.value as CanalConfirmacao)}
          className="janela-select"
        >
          {CANAIS_DE_CONFIRMACAO.map((opcao) => (
            <option key={opcao} value={opcao}>
              {textoCanalConfirmacao(opcao)}
            </option>
          ))}
        </select>
      </label>

      <label className="janela-campo janela-campo--descricao">
        <span className="janela-rotulo">Observação (opcional)</span>
        <textarea
          value={observacao}
          maxLength={500}
          onChange={(evento) => setObservacao(evento.target.value)}
          className="janela-textarea"
        />
      </label>
    </JanelaAcao>
  );
}

/** Ação "Confirmar" da T05 (US-04): só aparece para agendamento AGENDADO. */
export function ConfirmarAcao({ agendamento, onConcluida, onErro }: AcaoDoDetalheProps) {
  const [janelaAberta, setJanelaAberta] = useState(false);

  const mutacao = useMutation({
    mutationFn: (dados: ConfirmarAgendamentoDto) => enviarConfirmacao(agendamento.id, dados),
    onSuccess: (atualizado) => {
      setJanelaAberta(false);
      onConcluida(atualizado, 'Presença confirmada.');
    },
    onError: (erro) => {
      setJanelaAberta(false);
      onErro(mensagemDoErro(erro));
    },
  });

  if (agendamento.status !== 'AGENDADO') {
    return null;
  }

  return (
    <div className="acao-t05">
      <Button onClick={() => setJanelaAberta(true)} className="acao-t05-botao">
        <CheckCircle2 size={16} aria-hidden="true" />
        Confirmar
      </Button>
      {janelaAberta && (
        <JanelaConfirmar
          pacienteId={agendamento.paciente.id}
          inicio={agendamento.inicio}
          enviando={mutacao.isPending}
          onConfirmar={(dados) => mutacao.mutate(dados)}
          onFechar={() => setJanelaAberta(false)}
        />
      )}
    </div>
  );
}

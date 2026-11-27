import { useMutation } from '@tanstack/react-query';
import { Play, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { atendimentoControllerEncerrar, atendimentoControllerIniciar } from '@/lib/api-client';
import type { AgendamentoDto, StatusAgendamento } from '@/lib/api-client/models';
import { formatarHora, mensagemDoErro } from '../agendamento-detalhe/formatacao';
import './meus-atendimentos-page.css';

export interface AcaoDeAtendimentoProps {
  agendamentoId: string;
  status: StatusAgendamento;
  onConcluida: (atualizado: AgendamentoDto, mensagem: string) => void;
  onErro: (mensagem: string) => void;
}

/** Botão "Iniciar atendimento": só aparece quando o paciente já chegou (RN06). */
export function IniciarAtendimentoAcao({ agendamentoId, status, onConcluida, onErro }: AcaoDeAtendimentoProps) {
  const mutacao = useMutation({
    mutationFn: async (): Promise<AgendamentoDto> => {
      const resposta = await atendimentoControllerIniciar(agendamentoId, {});
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (atualizado) => {
      const hora = atualizado.inicioAtendimentoEm ? ` às ${formatarHora(atualizado.inicioAtendimentoEm)}` : '';
      onConcluida(atualizado, `Atendimento iniciado${hora}.`);
    },
    onError: (erro) => onErro(mensagemDoErro(erro)),
  });

  if (status !== 'CHEGOU') return null;

  return (
    <Button
      size="sm"
      onClick={() => mutacao.mutate()}
      isLoading={mutacao.isPending}
      className="t08-botao"
    >
      {!mutacao.isPending && <Play size={16} aria-hidden="true" />}
      Iniciar atendimento
    </Button>
  );
}

/** Botão "Encerrar atendimento": só aparece com o atendimento em andamento. */
export function EncerrarAtendimentoAcao({ agendamentoId, status, onConcluida, onErro }: AcaoDeAtendimentoProps) {
  const mutacao = useMutation({
    mutationFn: async (): Promise<AgendamentoDto> => {
      const resposta = await atendimentoControllerEncerrar(agendamentoId, {});
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (atualizado) => {
      const hora = atualizado.fimAtendimentoEm ? ` às ${formatarHora(atualizado.fimAtendimentoEm)}` : '';
      onConcluida(atualizado, `Atendimento encerrado${hora}.`);
    },
    onError: (erro) => onErro(mensagemDoErro(erro)),
  });

  if (status !== 'EM_ATENDIMENTO') return null;

  return (
    <Button
      size="sm"
      variant="destructive"
      onClick={() => mutacao.mutate()}
      isLoading={mutacao.isPending}
      className="t08-botao"
    >
      {!mutacao.isPending && <Square size={16} aria-hidden="true" />}
      Encerrar atendimento
    </Button>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { GraduationCap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { vinculoControllerVincular } from '@/lib/api-client';
import type { AgendamentoDto, StatusAgendamento, VincularEstudanteDto } from '@/lib/api-client/models';
import { mensagemDoErro } from '../agendamento-detalhe/formatacao';
import { JanelaAcao } from '../agendamento-detalhe/acoes/janela-acao';
import './meus-atendimentos-page.css';

/** Mensagem do Gherkin da US-11, conferida também antes de enviar. */
export const MENSAGEM_SEM_PRECEPTOR = 'É necessário um preceptor responsável';

/** Antes ou no início do atendimento (US-11); o backend confere de novo. */
export const STATUS_QUE_ACEITAM_VINCULO: StatusAgendamento[] = ['AGENDADO', 'CONFIRMADO', 'CHEGOU', 'EM_ATENDIMENTO'];

/** Grava o vínculo (US-11) e devolve o agendamento atualizado, ou lança o ProblemDetails. */
export async function enviarVinculo(agendamentoId: string, dados: VincularEstudanteDto): Promise<AgendamentoDto> {
  const resposta = await vinculoControllerVincular(agendamentoId, dados);
  if (resposta.status === 200) return resposta.data;
  throw resposta.data;
}

export interface VincularEstudanteAcaoProps {
  agendamentoId: string;
  status: StatusAgendamento;
  estudanteAtual: string | null;
  /** O profissional logado, que fica como preceptor (T08 é a tela de quem atende). */
  preceptorId: string;
  onConcluida: (atualizado: AgendamentoDto, mensagem: string) => void;
  onErro: (mensagem: string) => void;
}

/** Ação "Estudante" da T08 (US-11): o preceptor indica o estudante que participa do atendimento. */
export function VincularEstudanteAcao({
  agendamentoId,
  status,
  estudanteAtual,
  preceptorId,
  onConcluida,
  onErro,
}: VincularEstudanteAcaoProps) {
  const [aberta, setAberta] = useState(false);
  const [estudante, setEstudante] = useState(estudanteAtual ?? '');
  const [souPreceptor, setSouPreceptor] = useState(true);
  const [erro, setErro] = useState('');

  const mutacao = useMutation({
    mutationFn: (dados: VincularEstudanteDto) => enviarVinculo(agendamentoId, dados),
    onSuccess: (atualizado) => {
      setAberta(false);
      onConcluida(
        atualizado,
        atualizado.estudante ? `Estudante ${atualizado.estudante} vinculado ao atendimento.` : 'Vínculo do estudante removido.',
      );
    },
    onError: (falha) => {
      setAberta(false);
      onErro(mensagemDoErro(falha));
    },
  });

  if (!STATUS_QUE_ACEITAM_VINCULO.includes(status)) return null;

  function confirmar() {
    const nome = estudante.trim();
    if (nome && !souPreceptor) {
      setErro(MENSAGEM_SEM_PRECEPTOR);
      return;
    }
    mutacao.mutate({ estudante: nome || null, preceptorId: nome ? preceptorId : null });
  }

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="t08-botao"
        onClick={() => {
          setEstudante(estudanteAtual ?? '');
          setSouPreceptor(true);
          setErro('');
          setAberta(true);
        }}
      >
        <GraduationCap size={16} aria-hidden="true" />
        {estudanteAtual ? 'Alterar estudante' : 'Vincular estudante'}
      </Button>
      {aberta && (
        <JanelaAcao
          titulo="Estudante no atendimento"
          descricao="Indique o estudante que participa deste atendimento. O estudante precisa de um preceptor responsável."
          rotuloConfirmar="Salvar vínculo"
          varianteConfirmar="default"
          enviando={mutacao.isPending}
          erro={erro}
          onConfirmar={confirmar}
          onFechar={() => setAberta(false)}
        >
          <label className="janela-campo">
            <span className="janela-rotulo">Estudante (vazio remove o vínculo)</span>
            <input
              aria-label="Estudante"
              value={estudante}
              maxLength={120}
              onChange={(evento) => {
                setEstudante(evento.target.value);
                setErro('');
              }}
              className="janela-select"
            />
          </label>
          <label className="janela-campo t08-preceptor">
            <input
              type="checkbox"
              checked={souPreceptor}
              onChange={(evento) => {
                setSouPreceptor(evento.target.checked);
                setErro('');
              }}
            />
            <span>Sou o preceptor responsável</span>
          </label>
        </JanelaAcao>
      )}
    </>
  );
}

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { UserX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { registrarFaltaControllerRegistrar } from '@/lib/api-client';
import type { AgendamentoDto, StatusAgendamento } from '@/lib/api-client/models';
import { ehHojeNaClinica, formatarDataCurta, formatarHora, mensagemDoErro, nomePaciente } from '../formatacao';
import { useAgora } from '../use-agora';
import type { AcaoDoDetalheProps } from './index';
import { JanelaAcao } from './janela-acao';
import './acoes.css';

/** Estados sem chegada registrada, os únicos que aceitam falta (RN05/RN08). */
const STATUS_QUE_ACEITAM_FALTA: StatusAgendamento[] = ['AGENDADO', 'CONFIRMADO'];

/**
 * Minutos de tolerância depois do horário marcado. Precisa ser igual a TOLERANCIA_ATRASO_MIN
 * no backend (registrar-falta.service.ts). [VALIDAR COM CLÍNICA]
 */
export const TOLERANCIA_ATRASO_MIN = 0;

export const MOTIVOS_DE_FALTA = [
  'Não informado',
  'Doença',
  'Problema de transporte',
  'Esqueceu o horário',
  'Outro',
] as const;

export function liberacaoDaFalta(inicio: string): Date {
  return new Date(new Date(inicio).getTime() + TOLERANCIA_ATRASO_MIN * 60 * 1000);
}

/** "a partir das 09:00" no dia de hoje; "a partir de 07/10/2026, às 09:00" em outro dia. */
export function textoDaLiberacao(liberaEm: Date, agora: Date): string {
  const iso = liberaEm.toISOString();
  if (ehHojeNaClinica(iso, agora)) return `Disponível a partir das ${formatarHora(iso)}.`;
  return `Disponível a partir de ${formatarDataCurta(iso)}, às ${formatarHora(iso)}.`;
}

function JanelaRegistrarFalta({
  agendamento,
  enviando,
  onConfirmar,
  onFechar,
}: {
  agendamento: AgendamentoDto;
  enviando: boolean;
  onConfirmar: (motivo: string) => void;
  onFechar: () => void;
}) {
  const [motivo, setMotivo] = useState<string>(MOTIVOS_DE_FALTA[0]);
  const [descricao, setDescricao] = useState('');
  const [erro, setErro] = useState('');

  function confirmar() {
    if (motivo === 'Outro' && !descricao.trim()) {
      setErro('Descreva o motivo da ausência.');
      return;
    }
    onConfirmar(motivo === 'Outro' ? descricao.trim() : motivo);
  }

  return (
    <JanelaAcao
      titulo="Registrar falta?"
      descricao={
        <>
          {nomePaciente(agendamento.paciente.id)} não compareceu ao atendimento das{' '}
          {formatarHora(agendamento.inicio)}. A falta não conta como atendimento realizado.
        </>
      }
      rotuloConfirmar="Confirmar falta"
      enviando={enviando}
      erro={erro}
      onConfirmar={confirmar}
      onFechar={onFechar}
    >
      <label className="janela-campo">
        <span className="janela-rotulo">Motivo da ausência (opcional)</span>
        <select
          value={motivo}
          onChange={(evento) => {
            setMotivo(evento.target.value);
            setErro('');
          }}
          className="janela-select"
        >
          {MOTIVOS_DE_FALTA.map((opcao) => (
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
    </JanelaAcao>
  );
}

/** Ação "Registrar falta" da T05, que abre a janela T07 (US-07). */
export function RegistrarFaltaAcao({ agendamento, onConcluida, onErro }: AcaoDoDetalheProps) {
  const agora = useAgora();
  const [janelaAberta, setJanelaAberta] = useState(false);

  const mutacao = useMutation({
    mutationFn: async (motivo: string): Promise<AgendamentoDto> => {
      const resposta = await registrarFaltaControllerRegistrar(agendamento.id, { motivo });
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (atualizado) => {
      setJanelaAberta(false);
      onConcluida(atualizado, 'Falta registrada.');
    },
    onError: (erro) => {
      setJanelaAberta(false);
      onErro(mensagemDoErro(erro));
    },
  });

  if (!STATUS_QUE_ACEITAM_FALTA.includes(agendamento.status)) {
    return null;
  }

  const liberaEm = liberacaoDaFalta(agendamento.inicio);
  const liberada = agora.getTime() >= liberaEm.getTime();
  const motivoId = `registrar-falta-motivo-${agendamento.id}`;

  return (
    <div className="acao-t05">
      <Button
        variant="outline"
        onClick={() => setJanelaAberta(true)}
        disabled={!liberada}
        aria-describedby={liberada ? undefined : motivoId}
        className="acao-t05-botao acao-t05-botao--falta"
      >
        <UserX size={16} aria-hidden="true" />
        Registrar falta
      </Button>
      {!liberada && (
        <p id={motivoId} className="acao-t05-dica">
          {textoDaLiberacao(liberaEm, agora)}
        </p>
      )}
      {janelaAberta && (
        <JanelaRegistrarFalta
          agendamento={agendamento}
          enviando={mutacao.isPending}
          onConfirmar={(motivo) => mutacao.mutate(motivo)}
          onFechar={() => setJanelaAberta(false)}
        />
      )}
    </div>
  );
}

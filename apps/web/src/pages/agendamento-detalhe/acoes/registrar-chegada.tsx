import { useMutation } from '@tanstack/react-query';
import { UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { registrarChegadaControllerRegistrar } from '@/lib/api-client';
import type { AgendamentoDto, StatusAgendamento } from '@/lib/api-client/models';
import { ehHojeNaClinica, formatarHora, mensagemDoErro } from '../formatacao';
import { useAgora } from '../use-agora';
import type { AcaoDoDetalheProps } from './index';
import './acoes.css';

/** Estados que aceitam chegada pela RN08 (o backend confere de novo). */
const STATUS_QUE_ACEITAM_CHEGADA: StatusAgendamento[] = ['AGENDADO', 'CONFIRMADO'];

export const MOTIVO_FORA_DO_DIA = 'A chegada só pode ser registrada no dia do agendamento.';

/** Ação "Registrar chegada" da T05 (US-05). */
export function RegistrarChegadaAcao({ agendamento, onConcluida, onErro }: AcaoDoDetalheProps) {
  const agora = useAgora();
  const mutacao = useMutation({
    mutationFn: async (): Promise<AgendamentoDto> => {
      const resposta = await registrarChegadaControllerRegistrar(agendamento.id, {});
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (atualizado) => {
      const hora = atualizado.chegadaEm ? ` às ${formatarHora(atualizado.chegadaEm)}` : '';
      onConcluida(atualizado, `Chegada registrada${hora}.`);
    },
    onError: (erro) => onErro(mensagemDoErro(erro)),
  });

  if (!STATUS_QUE_ACEITAM_CHEGADA.includes(agendamento.status)) {
    return null;
  }

  const ehHoje = ehHojeNaClinica(agendamento.inicio, agora);

  return (
    <div className="acao-t05">
      <Button
        onClick={() => mutacao.mutate()}
        disabled={!ehHoje}
        isLoading={mutacao.isPending}
        aria-describedby={ehHoje ? undefined : 'registrar-chegada-motivo'}
        className="acao-t05-botao"
      >
        {!mutacao.isPending && <UserCheck size={16} aria-hidden="true" />}
        Registrar chegada
      </Button>
      {!ehHoje && (
        <p id="registrar-chegada-motivo" className="acao-t05-dica">
          {MOTIVO_FORA_DO_DIA}
        </p>
      )}
    </div>
  );
}

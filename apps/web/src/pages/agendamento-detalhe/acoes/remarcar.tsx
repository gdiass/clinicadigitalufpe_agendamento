import { CalendarClock } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AgendamentoDto, StatusAgendamento } from '@/lib/api-client/models';
import { diaNaClinica } from '../formatacao';
import type { AcaoDoDetalheProps } from './index';
import './acoes.css';

/** Estados que podem ser remarcados (RN07, RN08); o backend confere de novo. */
export const STATUS_QUE_ACEITAM_REMARCACAO: StatusAgendamento[] = ['AGENDADO', 'CONFIRMADO'];

/** Endereço da T03 em modo remarcação, já com o profissional, o dia e a modalidade do original. */
export function linkDeRemarcacao(agendamento: AgendamentoDto): string {
  const parametros = new URLSearchParams({
    remarcar: agendamento.id,
    paciente: agendamento.paciente.id,
    profissional: agendamento.profissional.id,
    data: diaNaClinica(agendamento.inicio),
    modalidade: agendamento.modalidade,
  });
  return `/schedules/new?${parametros.toString()}`;
}

/** Ação "Remarcar" da T05 (US-09): leva à T03, onde a atendente escolhe o novo horário e o motivo. */
export function RemarcarAcao({ agendamento }: AcaoDoDetalheProps) {
  if (!STATUS_QUE_ACEITAM_REMARCACAO.includes(agendamento.status)) {
    return null;
  }

  return (
    <div className="acao-t05">
      <Link
        to={linkDeRemarcacao(agendamento)}
        className="acao-t05-botao acao-t05-link inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-semibold text-heading"
      >
        <CalendarClock size={16} aria-hidden="true" />
        Remarcar
      </Link>
    </div>
  );
}

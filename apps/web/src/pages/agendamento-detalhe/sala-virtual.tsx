import { Video } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { Modalidade, StatusAgendamento } from '@/lib/api-client/models';
import './sala-virtual.css';

/** Status em que o atendimento ainda pode acontecer: só neles faz sentido oferecer a entrada na sala. */
const STATUS_COM_SALA_ABERTA: StatusAgendamento[] = ['AGENDADO', 'CONFIRMADO', 'CHEGOU', 'EM_ATENDIMENTO'];

/** Cancelado, remarcado, falta ou realizado: a sala não é mais oferecida, mesmo com o link gravado. */
export function salaVirtualAberta(status: StatusAgendamento): boolean {
  return STATUS_COM_SALA_ABERTA.includes(status);
}

/**
 * Link de entrada na sala virtual do Telessaúde (US-10). Abre em nova aba para a
 * recepção ou o profissional não perderem a tela da agenda.
 */
export function LinkSalaVirtual({ link, rotulo = 'Entrar na sala virtual' }: { link: string; rotulo?: string }) {
  return (
    <a href={link} target="_blank" rel="noopener noreferrer" className="sala-virtual-link">
      <Video size={16} aria-hidden="true" />
      {rotulo}
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}

/** Selo que identifica, na agenda (T01) e em Meus atendimentos (T08), o paciente que escolheu o remoto (US-10). */
export function SeloRemoto({ modalidade, className }: { modalidade: Modalidade; className?: string }) {
  if (modalidade !== 'REMOTO') return null;
  return (
    <Badge variant="default" className={`gap-1 border border-info-line ${className ?? ''}`}>
      <Video size={12} aria-hidden="true" />
      Remoto
    </Badge>
  );
}

import type { ComponentType } from 'react';
import type { AgendamentoDto } from '@/lib/api-client/models';
import { CancelarAcao } from './cancelar';
import { ConfirmarAcao } from './confirmar';
import { RegistrarChegadaAcao } from './registrar-chegada';
import { RegistrarFaltaAcao } from './registrar-falta';
import { RemarcarAcao } from './remarcar';

/** O que a T05 passa para cada ação. */
export interface AcaoDoDetalheProps {
  agendamento: AgendamentoDto;
  /** Chame com o agendamento devolvido pela API; a tela atualiza estado e histórico. */
  onConcluida: (atualizado: AgendamentoDto, mensagem: string) => void;
  onErro: (mensagem: string) => void;
}

/**
 * Uma ação da T05 (confirmar, cancelar, registrar falta, chegada, remarcar).
 * O componente decide sozinho, pelo estado do agendamento, se aparece liberado,
 * desabilitado ou se não aparece (devolve null).
 */
export interface AcaoDoDetalhe {
  id: string;
  Componente: ComponentType<AcaoDoDetalheProps>;
}

/**
 * Cada ação entra aqui com uma linha, sem mexer no resto da tela.
 * A ordem da lista é a ordem dos botões.
 */
export const ACOES_DO_DETALHE: AcaoDoDetalhe[] = [
  { id: 'confirmar', Componente: ConfirmarAcao },
  { id: 'registrar-chegada', Componente: RegistrarChegadaAcao },
  { id: 'registrar-falta', Componente: RegistrarFaltaAcao },
  { id: 'remarcar', Componente: RemarcarAcao },
  { id: 'cancelar', Componente: CancelarAcao },
];

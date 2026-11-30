import type { QueryClient } from '@tanstack/react-query';
import type { AgendaDoDiaDto, AgendamentoDto } from '@/lib/api-client/models';

/**
 * Aplica o agendamento devolvido por uma ação a todas as agendas em cache (['agenda', dia, profissional]),
 * para que a linha mude de estado na hora, sem esperar o refetch. Sem isso, entre o fim da mutação e
 * a volta do refetch a linha mostraria o estado antigo com o botão da ação habilitado de novo.
 * Depois invalida as agendas para buscar o estado real; devolve a promise do refetch.
 */
export function aplicarNaAgenda(queryClient: QueryClient, atualizado: AgendamentoDto): Promise<void> {
  queryClient.setQueriesData<AgendaDoDiaDto>({ queryKey: ['agenda'] }, (agenda) => {
    if (!agenda) return agenda;
    let mudou = false;
    const horarios = agenda.horarios.map((horario) => {
      if (horario.agendamento?.id !== atualizado.id) return horario;
      mudou = true;
      return { ...horario, agendamento: { ...horario.agendamento, status: atualizado.status } };
    });
    return mudou ? { ...agenda, horarios } : agenda;
  });
  return queryClient.invalidateQueries({ queryKey: ['agenda'] });
}

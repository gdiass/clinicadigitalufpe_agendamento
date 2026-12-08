import type { PedidoDeSalaVirtual, SalaVirtual, TelessaudeProvider } from './telessaude.provider';

/** Endereço fictício das salas do mock. Não abre nada: só identifica a sala. */
export const BASE_LINK_SALA_MOCK = 'https://telessaude.mock.clinicadigital.ufpe.br/sala';

/**
 * Versão mock do Telessaúde: cria a sala na hora, sem rede, com id e link derivados
 * do agendamento. O mesmo agendamento sempre recebe a mesma sala.
 */
export class TelessaudeMockProvider implements TelessaudeProvider {
  async criarSala(pedido: PedidoDeSalaVirtual): Promise<SalaVirtual> {
    const id = `sala-${pedido.agendamentoId}`;
    return { id, link: `${BASE_LINK_SALA_MOCK}/${id}` };
  }
}

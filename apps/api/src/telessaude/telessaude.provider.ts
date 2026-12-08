/**
 * Interface com o módulo de Telessaúde (Time 08) para o atendimento remoto (US-10).
 * A Agenda pede uma sala virtual quando cria um agendamento REMOTO e guarda o link
 * para a recepção e o profissional. O contrato real ainda será combinado com o
 * Time 08 [VALIDAR]; enquanto isso a API usa a versão mock.
 */

/** Dados do agendamento que o Telessaúde precisa para abrir a sala. */
export interface PedidoDeSalaVirtual {
  agendamentoId: string;
  pacienteId: string;
  profissionalId: string;
  inicio: Date;
  fim: Date;
}

/** Sala criada pelo Telessaúde. */
export interface SalaVirtual {
  id: string;
  link: string;
}

export interface TelessaudeProvider {
  criarSala(pedido: PedidoDeSalaVirtual): Promise<SalaVirtual>;
}

export const TELESSAUDE_PROVIDER_TOKEN = Symbol('TELESSAUDE_PROVIDER_TOKEN');

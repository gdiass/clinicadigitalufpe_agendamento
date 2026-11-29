import { useQuery } from '@tanstack/react-query';
import { cadastroControllerListarPacientes } from '../lib/api-client';
import type { PacienteDto } from '../lib/api-client/models';
import { registrarNomesDePacientes } from '../pages/agendamento-detalhe/formatacao';

export const PACIENTES_QUERY_KEY = ['cadastro', 'pacientes'] as const;

/**
 * Pacientes do Cadastro (no modo simulado, os do seed mais os cadastrados pela recepção).
 * Também registra os nomes, para a agenda, a T05 e a T08 mostrarem o nome de um paciente novo.
 */
export function usePacientesDoCadastro() {
  return useQuery({
    queryKey: PACIENTES_QUERY_KEY,
    queryFn: async (): Promise<PacienteDto[]> => {
      const resposta = await cadastroControllerListarPacientes();
      if (resposta.status !== 200) throw resposta.data;
      registrarNomesDePacientes(resposta.data);
      return resposta.data;
    },
    staleTime: 30_000,
  });
}

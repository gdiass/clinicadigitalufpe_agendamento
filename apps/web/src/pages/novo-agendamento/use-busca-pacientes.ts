import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { cadastroControllerBuscarPacientes } from '@/lib/api-client';
import type { PacienteDto } from '@/lib/api-client/models';

const ATRASO_MS = 300;
const TERMO_MINIMO = 2;

export function useBuscaPacientes(termoDigitado: string) {
  const [termo, setTermo] = useState('');

  useEffect(() => {
    const temporizador = window.setTimeout(() => setTermo(termoDigitado.trim()), ATRASO_MS);
    return () => window.clearTimeout(temporizador);
  }, [termoDigitado]);

  const habilitada = termo.length >= TERMO_MINIMO;

  const query = useQuery({
    queryKey: ['cadastro', 'pacientes', termo],
    enabled: habilitada,
    queryFn: async (): Promise<PacienteDto[]> => {
      const response = await cadastroControllerBuscarPacientes({ termo });
      if (response.status !== 200) {
        throw new Error('Não foi possível pesquisar pacientes.');
      }
      return response.data;
    },
  });

  return {
    pacientes: query.data ?? [],
    buscando: habilitada && query.isFetching,
    erro: query.isError,
    semResultado: habilitada && query.isSuccess && query.data.length === 0,
  };
}
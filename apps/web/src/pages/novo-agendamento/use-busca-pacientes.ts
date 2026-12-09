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

  const digitado = termoDigitado.trim();
  // "assentado" = o que a pessoa digitou já é o termo usado na busca.
  const assentado = digitado === termo;
  const habilitada = termo.length >= TERMO_MINIMO;
  // Resultado de um termo antigo não aparece enquanto a pessoa ainda está digitando.
  const mostrarResultado = assentado && habilitada;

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
    pacientes: mostrarResultado ? (query.data ?? []) : [],
    buscando: digitado.length >= TERMO_MINIMO && (!assentado || query.isFetching),
    erro: mostrarResultado && query.isError,
    semResultado: mostrarResultado && query.isSuccess && query.data.length === 0,
  };
}

import { useEffect, useState } from 'react';

const INTERVALO_PADRAO_MS = 30_000;

/**
 * Data atual que se atualiza sozinha, para que botões liberados por horário (falta depois do
 * horário marcado, chegada só no dia) mudem sem a pessoa precisar recarregar a tela.
 */
export function useAgora(intervaloMs = INTERVALO_PADRAO_MS): Date {
  const [agora, setAgora] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setAgora(new Date()), intervaloMs);
    return () => window.clearInterval(id);
  }, [intervaloMs]);

  return agora;
}

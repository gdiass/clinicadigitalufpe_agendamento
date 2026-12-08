/**
 * Turnos da agenda para o limite de encaixes (US-13), em minutos do dia em Recife.
 * [VALIDAR COM CLÍNICA] limites de horário dos turnos.
 */
export const TURNOS = [
  { nome: 'manhã', inicio: 0, fim: 12 * 60 },
  { nome: 'tarde', inicio: 12 * 60, fim: 18 * 60 },
  { nome: 'noite', inicio: 18 * 60, fim: 24 * 60 },
] as const;

export type Turno = (typeof TURNOS)[number];

/** Turno que contém o minuto do dia. */
export function turnoDoMinuto(minutoDoDia: number): Turno {
  return TURNOS.find((turno) => minutoDoDia >= turno.inicio && minutoDoDia < turno.fim) ?? TURNOS[TURNOS.length - 1];
}

/** Token de injeção do limite de encaixes por turno (null = sem limite). */
export const LIMITE_ENCAIXES_POR_TURNO = Symbol('LIMITE_ENCAIXES_POR_TURNO');

/**
 * Lê ENCAIXE_LIMITE_POR_TURNO. Vazio, ausente ou 0 = sem limite (a clínica ainda não definiu).
 * [VALIDAR COM CLÍNICA] se existe limite e qual é.
 */
export function lerLimiteDeEncaixes(env: NodeJS.ProcessEnv = process.env): number | null {
  const bruto = env.ENCAIXE_LIMITE_POR_TURNO?.trim();
  if (!bruto) return null;
  const valor = Number(bruto);
  if (!Number.isInteger(valor) || valor < 0) {
    throw new Error('ENCAIXE_LIMITE_POR_TURNO deve ser um inteiro maior ou igual a 0.');
  }
  return valor === 0 ? null : valor;
}

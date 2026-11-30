import { Prisma } from '@prisma/client';

/**
 * Segura, até o fim da transação, um lock exclusivo da agenda do profissional, para que
 * duas escritas simultâneas na agenda dele (cadastrar disponibilidade, criar agendamento)
 * rodem uma depois da outra. Sem ele, duas inserções podem esperar uma pela outra no índice
 * de uma constraint e o Postgres aborta uma delas por deadlock, o que viraria erro 500 em vez de 409.
 *
 * Quem também trava o paciente chama esta função antes de `travarAgendaDoPaciente`. Com a
 * ordem sempre profissional → paciente, duas transações nunca esperam uma pela outra em círculo.
 */
export async function travarAgendaDoProfissional(tx: Prisma.TransactionClient, profissionalId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${profissionalId}, 0))`;
}

/**
 * Segura, até o fim da transação, um lock exclusivo da agenda do paciente, para que dois
 * agendamentos simultâneos do mesmo paciente com profissionais diferentes não passem os dois
 * pela checagem de conflito. A chave tem prefixo para não coincidir com a do profissional.
 * Chame depois de `travarAgendaDoProfissional`.
 */
export async function travarAgendaDoPaciente(tx: Prisma.TransactionClient, pacienteId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`paciente:${pacienteId}`}, 0))`;
}

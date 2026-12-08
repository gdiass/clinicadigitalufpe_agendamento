import type { StatusAgendamento } from '@/lib/api-client/models';

const FUSO_DA_CLINICA = 'America/Recife';

/**
 * Nomes dos pacientes do seed e da agenda de demonstração (modo standalone), enquanto o
 * Cadastro não expõe busca de paciente. Única fonte usada pela agenda, T05 e T08.
 */
const NOMES_PACIENTES_DEMO: Record<string, string> = {
  '00000000-0000-4000-a000-000000000020': 'Carlos Souza Teste',
  '00000000-0000-4000-a000-000000000021': 'Luana Teste Silva',
  '00000000-0000-4000-a000-000000000022': 'Maria Teste Oliveira',
  'demo-paciente-maya': 'Maya Oliveira',
  'demo-paciente-ana': 'Ana Paula Mendes',
};

/** Pacientes do seed que o Cadastro (mock) reconhece, para a T03 escolher enquanto não há busca. */
export const PACIENTES_DO_CADASTRO_DEMO = [
  '00000000-0000-4000-a000-000000000020',
  '00000000-0000-4000-a000-000000000021',
  '00000000-0000-4000-a000-000000000022',
].map((id) => ({ id, nome: NOMES_PACIENTES_DEMO[id] }));

/** Guarda os nomes vindos do Cadastro (ex.: paciente recém-cadastrado), usados por nomePaciente. */
export function registrarNomesDePacientes(pacientes: ReadonlyArray<{ id: string; nome: string }>): void {
  for (const { id, nome } of pacientes) NOMES_PACIENTES_DEMO[id] = nome;
}

export function nomePaciente(id: string): string {
  return NOMES_PACIENTES_DEMO[id] ?? `Paciente ${id.slice(-6).toUpperCase()}`;
}

export function formatarHora(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO_DA_CLINICA }).format(
    new Date(iso),
  );
}

export function formatarData(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: FUSO_DA_CLINICA,
  }).format(new Date(iso));
}

/** Data "DD/MM/AAAA" no fuso da clínica. */
export function formatarDataCurta(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: FUSO_DA_CLINICA,
  }).format(new Date(iso));
}

export function formatarDataHora(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: FUSO_DA_CLINICA,
  }).format(new Date(iso));
}

/** Dia "AAAA-MM-DD" do instante no fuso da clínica, o mesmo critério do backend. */
export function diaNaClinica(instante: Date | string): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: FUSO_DA_CLINICA,
  }).format(new Date(instante));
}

export function ehHojeNaClinica(iso: string, agora: Date = new Date()): boolean {
  return diaNaClinica(iso) === diaNaClinica(agora);
}

const TEXTOS_STATUS: Record<StatusAgendamento, string> = {
  AGENDADO: 'Aguardando confirmação',
  CONFIRMADO: 'Confirmado',
  CHEGOU: 'Chegou',
  EM_ATENDIMENTO: 'Em atendimento',
  REALIZADO: 'Realizado',
  CANCELADO: 'Cancelado',
  FALTOU: 'Faltou',
  REMARCADO: 'Remarcado',
};

export function textoStatus(status: StatusAgendamento): string {
  return TEXTOS_STATUS[status];
}

export function varianteStatus(status: StatusAgendamento): 'default' | 'success' | 'destructive' | 'warning' | 'secondary' {
  if (status === 'CONFIRMADO' || status === 'CHEGOU' || status === 'REALIZADO') return 'success';
  if (status === 'CANCELADO' || status === 'FALTOU') return 'destructive';
  if (status === 'EM_ATENDIMENTO') return 'warning';
  if (status === 'REMARCADO') return 'secondary';
  return 'default';
}

const TEXTOS_TIPO: Record<string, string> = {
  CONSULTA: 'Primeira consulta',
  AVALIACAO: 'Avaliação',
  PROCEDIMENTO: 'Procedimento',
  RETORNO: 'Retorno',
};

export function textoTipoAtendimento(tipo: string): string {
  return TEXTOS_TIPO[tipo] ?? 'Atendimento';
}

const TEXTOS_CANAL: Record<string, string> = {
  TELEFONE: 'Telefone',
  PRESENCIAL: 'Presencial',
  MENSAGEM: 'Mensagem (WhatsApp, SMS)',
  OUTRO: 'Outro',
};

/** Canal da confirmação de presença (US-04) para mostrar na tela. */
export function textoCanalConfirmacao(canal: string): string {
  return TEXTOS_CANAL[canal] ?? 'Outro';
}

export function textoModalidade(modalidade: string): string {
  return modalidade === 'REMOTO' ? 'Remoto' : 'Presencial';
}

/** Mensagem de um erro da API (ProblemDetails) para mostrar na tela. */
export function mensagemDoErro(erro: unknown, padrao = 'Não foi possível completar a ação. Tente novamente.'): string {
  if (erro && typeof erro === 'object' && 'detail' in erro && typeof (erro as { detail: unknown }).detail === 'string') {
    return (erro as { detail: string }).detail;
  }
  return padrao;
}

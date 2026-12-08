import type { AgendamentoDto } from '@/lib/api-client/models';

export const ID_DE_TESTE = '00000000-0000-4000-a000-000000000201';

/** Agendamento CONFIRMADO de 06/10/2026 às 09:00 (Recife), para os testes da T05. */
export function agendamentoDeTeste(extra: Partial<AgendamentoDto> = {}): AgendamentoDto {
  return {
    id: ID_DE_TESTE,
    status: 'CONFIRMADO',
    inicio: '2026-10-06T12:00:00.000Z',
    fim: '2026-10-06T12:30:00.000Z',
    modalidade: 'PRESENCIAL',
    tipoAtendimento: 'CONSULTA',
    paciente: { id: '00000000-0000-4000-a000-000000000020' },
    profissional: { id: 'prof-1' },
    clinica: { id: 'clin-1' },
    servico: { id: 'serv-1' },
    slot: null,
    motivo: 'Dor lombar',
    origemDemanda: null,
    confirmadoEm: '2026-10-02T12:00:00.000Z',
    canalConfirmacao: 'TELEFONE',
    chegadaEm: null,
    inicioAtendimentoEm: null,
    fimAtendimentoEm: null,
    canceladoEm: null,
    motivoCancelamento: null,
    canceladoPorId: null,
    agendamentoOrigemId: null,
    estudante: null,
    preceptor: null,
    encaixe: false,
    encaixeAutorizadoPor: null,
    remarcadoParaId: null,
    salaVirtual: null,
    historico: [
      {
        id: 'h1',
        statusAnterior: null,
        statusNovo: 'AGENDADO',
        em: '2026-10-01T12:00:00.000Z',
        responsavelId: '00000000-0000-4000-a000-000000000040',
        observacao: null,
      },
      {
        id: 'h2',
        statusAnterior: 'AGENDADO',
        statusNovo: 'CONFIRMADO',
        em: '2026-10-02T12:00:00.000Z',
        responsavelId: '00000000-0000-4000-a000-000000000040',
        observacao: 'Confirmado por telefone',
      },
    ],
    createdAt: '2026-10-01T12:00:00.000Z',
    updatedAt: '2026-10-02T12:00:00.000Z',
    ...extra,
  };
}

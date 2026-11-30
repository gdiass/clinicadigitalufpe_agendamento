import { describe, expect, it } from 'vitest';
import { diaNaClinica, ehHojeNaClinica, formatarDataCurta, nomePaciente, textoStatus } from './formatacao';

describe('diaNaClinica', () => {
  it.each([
    // 22:30 em Recife (01:30 UTC do dia seguinte) ainda é o dia 06.
    ['2026-10-07T01:30:00.000Z', '2026-10-06'],
    ['2026-10-06T22:30:00.000-03:00', '2026-10-06'],
    ['2026-10-07T02:59:59.999Z', '2026-10-06'],
    ['2026-10-07T03:00:00.000Z', '2026-10-07'],
    // 00:30 em Recife; em fusos a oeste (ex.: Manaus) ainda seria dia 06.
    ['2026-10-07T00:30:00.000-03:00', '2026-10-07'],
  ])('%s → %s (America/Recife, qualquer que seja o fuso do navegador)', (instante, dia) => {
    expect(diaNaClinica(instante)).toBe(dia);
    expect(diaNaClinica(new Date(instante))).toBe(dia);
  });

  it('ehHojeNaClinica compara pelo dia de Recife', () => {
    const agora = new Date('2026-10-06T23:50:00.000-03:00');
    expect(ehHojeNaClinica('2026-10-06T09:00:00.000-03:00', agora)).toBe(true);
    expect(ehHojeNaClinica('2026-10-07T09:00:00.000-03:00', agora)).toBe(false);
  });
});

describe('formatação compartilhada', () => {
  it('usa um único texto por estado em todas as telas', () => {
    expect(textoStatus('CONFIRMADO')).toBe('Confirmado');
    expect(textoStatus('AGENDADO')).toBe('Aguardando confirmação');
  });

  it('conhece os pacientes do seed e da demonstração', () => {
    expect(nomePaciente('00000000-0000-4000-a000-000000000020')).toBe('Carlos Souza Teste');
    expect(nomePaciente('demo-paciente-maya')).toBe('Maya Oliveira');
    expect(nomePaciente('00000000-0000-4000-a000-0000000abcde')).toBe('Paciente 0ABCDE');
  });

  it('formatarDataCurta usa o dia de Recife', () => {
    expect(formatarDataCurta('2026-10-07T01:30:00.000Z')).toBe('06/10/2026');
  });
});

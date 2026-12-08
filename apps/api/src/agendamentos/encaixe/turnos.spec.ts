import { describe, expect, it } from 'vitest';
import { lerLimiteDeEncaixes, turnoDoMinuto } from './turnos';

describe('turnoDoMinuto', () => {
  it.each([
    ['00:00', 'manhã'],
    ['10:30', 'manhã'],
    ['11:59', 'manhã'],
    ['12:00', 'tarde'],
    ['17:59', 'tarde'],
    ['18:00', 'noite'],
    ['23:59', 'noite'],
  ])('%s fica no turno da %s', (hora, turno) => {
    const [h, m] = hora.split(':').map(Number);
    expect(turnoDoMinuto(h * 60 + m).nome).toBe(turno);
  });
});

describe('lerLimiteDeEncaixes (ENCAIXE_LIMITE_POR_TURNO)', () => {
  it('sem valor, vazio ou 0 = sem limite', () => {
    expect(lerLimiteDeEncaixes({})).toBeNull();
    expect(lerLimiteDeEncaixes({ ENCAIXE_LIMITE_POR_TURNO: '  ' })).toBeNull();
    expect(lerLimiteDeEncaixes({ ENCAIXE_LIMITE_POR_TURNO: '0' })).toBeNull();
  });

  it('lê o limite inteiro', () => {
    expect(lerLimiteDeEncaixes({ ENCAIXE_LIMITE_POR_TURNO: '2' })).toBe(2);
  });

  it.each(['-1', '1.5', 'dois'])('recusa "%s" ao subir a API', (valor) => {
    expect(() => lerLimiteDeEncaixes({ ENCAIXE_LIMITE_POR_TURNO: valor })).toThrow(/ENCAIXE_LIMITE_POR_TURNO/);
  });
});

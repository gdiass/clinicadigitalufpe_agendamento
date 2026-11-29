import { createHash } from 'node:crypto';
import process from 'node:process';
import pg from 'pg';

const { Client } = pg;

// ─── UUIDs Fixos (determinísticos, reutilizáveis pela DS-63) ────────────────
//
// DS-61 · Seed da Agenda — UUIDs compartilhados com o Cadastro
//
// A DS-63 (mock do microsserviço Cadastro) DEVE usar os mesmos UUIDs abaixo
// para que os FKs lógicos entre Agenda ↔ Cadastro sejam consistentes em dev.
//
//   Entidade                              UUID
//   ──────────────────────────────────────────────────────────────────────────
//   Clínica                               00000000-0000-4000-a000-000000000001
//   Serviço                               00000000-0000-4000-a000-000000000002
//   Dra. Ana Lima (profissional)          00000000-0000-4000-a000-000000000010
//   Dr. Rui Costa (profissional)          00000000-0000-4000-a000-000000000011
//   Carlos Souza Teste (paciente)         00000000-0000-4000-a000-000000000020
//   Luana Teste Silva (paciente)          00000000-0000-4000-a000-000000000021
//   Maria Teste Oliveira (paciente)       00000000-0000-4000-a000-000000000022
//   Usuário do Shell, fictício (recepção) 00000000-0000-4000-a000-000000000040
//
// Os UUIDs de disponibilidade, slot, agendamento e histórico são internos
// da Agenda e NÃO vão para o Cadastro.
// ────────────────────────────────────────────────────────────────────────────

// Clínica e serviço
const CLINICA_ID = '00000000-0000-4000-a000-000000000001';
const SERVICO_ID = '00000000-0000-4000-a000-000000000002';

// Profissionais
const PROF_ANA_ID  = '00000000-0000-4000-a000-000000000010'; // Dra. Ana Lima
const PROF_RUI_ID  = '00000000-0000-4000-a000-000000000011'; // Dr. Rui Costa

// Pacientes
const PAC_CARLOS_ID = '00000000-0000-4000-a000-000000000020'; // Carlos Souza Teste
const PAC_LUANA_ID  = '00000000-0000-4000-a000-000000000021'; // Luana Teste Silva
const PAC_MARIA_ID  = '00000000-0000-4000-a000-000000000022'; // Maria Teste Oliveira

// Usuário do Shell (fictício) que registra as ações no sistema (ex.: recepção).
// Vai em historico_status.responsavel_id e agendamentos.cancelado_por_id.
// O Shell não tem usuários de dev com UUID fixo, por isso o valor é inventado.
const USUARIO_SHELL_ID = '00000000-0000-4000-a000-000000000040';

// ─── Agenda dos profissionais ──────────────────────────────────────────────
//
// O seed abre a agenda nos dias úteis (segunda a sexta) das próximas
// SEMANAS_DE_AGENDA semanas, a partir de hoje (fuso de Recife). Sábado e
// domingo ficam sem disponibilidade.
//
// Cada disponibilidade e cada slot tem um UUID derivado de (profissional, data,
// modalidade, hora). Rodar o seed de novo, em outro dia, só ACRESCENTA os dias
// que faltam: nunca move um horário que já existe, então agendamentos criados
// durante os testes continuam consistentes.
const SEMANAS_DE_AGENDA = 4;
const FUSO = 'America/Recife';

/** Turnos de cada profissional. A tarde remota da Dra. Ana é a da US-10 (DS-48). */
const TURNOS = [
  { profissionalId: PROF_ANA_ID, inicio: '08:00', fim: '12:00', modalidade: 'PRESENCIAL' },
  { profissionalId: PROF_ANA_ID, inicio: '14:00', fim: '16:00', modalidade: 'REMOTO' },
  { profissionalId: PROF_RUI_ID, inicio: '08:00', fim: '12:00', modalidade: 'PRESENCIAL' },
];
const DURACAO_SLOT_MIN = 30;

// Agendamentos de exemplo (no primeiro dia útil da agenda)
const AGEND_CARLOS_ID = '00000000-0000-4000-a000-000000000200'; // AGENDADO
const AGEND_LUANA_ID  = '00000000-0000-4000-a000-000000000201'; // CONFIRMADO
const AGEND_MARIA_ID  = '00000000-0000-4000-a000-000000000202'; // CANCELADO

// Histórico de status
const HIST_CARLOS_1_ID = '00000000-0000-4000-a000-000000000300'; // → AGENDADO
const HIST_LUANA_1_ID  = '00000000-0000-4000-a000-000000000301'; // → AGENDADO
const HIST_LUANA_2_ID  = '00000000-0000-4000-a000-000000000302'; // AGENDADO → CONFIRMADO
const HIST_MARIA_1_ID  = '00000000-0000-4000-a000-000000000303'; // → AGENDADO
const HIST_MARIA_2_ID  = '00000000-0000-4000-a000-000000000304'; // AGENDADO → CANCELADO

// ─── Helpers ────────────────────────────────────────────────────────────────

/** UUID determinístico a partir de um texto (mesmo texto → mesmo UUID, em qualquer execução). */
function uuidDe(texto) {
  const h = createHash('md5').update(`seed-agenda:${texto}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Data de hoje (AAAA-MM-DD) no fuso da clínica. */
function hojeEmRecife() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Dias úteis (seg–sex) de hoje até hoje + semanas × 7 dias, no formato AAAA-MM-DD. */
function diasUteis(inicio, semanas) {
  const [ano, mes, dia] = inicio.split('-').map(Number);
  const dias = [];
  for (let i = 0; i < semanas * 7; i += 1) {
    const d = new Date(Date.UTC(ano, mes - 1, dia + i));
    const semana = d.getUTCDay(); // 0 = domingo, 6 = sábado
    if (semana !== 0 && semana !== 6) dias.push(d.toISOString().slice(0, 10));
  }
  return dias;
}

/** Horários de início dos slots entre inicio e fim (HH:mm), de DURACAO_SLOT_MIN em DURACAO_SLOT_MIN. */
function horariosDoTurno(inicio, fim) {
  const minutos = (hora) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));
  const hora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const horarios = [];
  for (let m = minutos(inicio); m + DURACAO_SLOT_MIN <= minutos(fim); m += DURACAO_SLOT_MIN) {
    horarios.push([hora(m), hora(m + DURACAO_SLOT_MIN)]);
  }
  return horarios;
}

/** Expressão SQL de timestamptz para uma hora local de Recife numa data. */
function tsRecife(data, hora) {
  return `(('${data}'::date + '${hora}'::time) AT TIME ZONE '${FUSO}')`;
}

const idDaDisponibilidade = (data, turno) => uuidDe(`disp:${turno.profissionalId}:${data}:${turno.modalidade}:${turno.inicio}`);
const idDoSlot = (data, turno, hora) => uuidDe(`slot:${idDaDisponibilidade(data, turno)}:${hora}`);

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const dias = diasUteis(hojeEmRecife(), SEMANAS_DE_AGENDA);
  const primeiroDia = dias[0];

  await client.connect();

  try {
    await client.query('BEGIN');

    // ── Disponibilidades e slots dos dias úteis ───────────────────────────
    let totalDisponibilidades = 0;
    let totalSlots = 0;
    for (const data of dias) {
      for (const turno of TURNOS) {
        const dispId = idDaDisponibilidade(data, turno);
        const disp = await client.query(`
          INSERT INTO disponibilidades (id, profissional_id, clinica_id, servico_id, data, inicio, fim, modalidade, duracao_slot_min, created_at, updated_at)
          VALUES ('${dispId}', '${turno.profissionalId}', '${CLINICA_ID}', '${SERVICO_ID}', '${data}'::date,
                  '${turno.inicio}'::time, '${turno.fim}'::time, '${turno.modalidade}', ${DURACAO_SLOT_MIN}, now(), now())
          ON CONFLICT DO NOTHING;
        `);
        totalDisponibilidades += disp.rowCount;

        const valores = horariosDoTurno(turno.inicio, turno.fim).map(
          ([inicio, fim]) => `('${idDoSlot(data, turno, inicio)}', '${dispId}', ${tsRecife(data, inicio)}, ${tsRecife(data, fim)}, now(), now())`,
        );
        const slots = await client.query(`
          INSERT INTO slots (id, disponibilidade_id, inicio, fim, created_at, updated_at)
          VALUES ${valores.join(',\n                 ')}
          ON CONFLICT DO NOTHING;
        `);
        totalSlots += slots.rowCount;
      }
    }
    console.log(
      `  ✅ Agenda de ${dias.length} dias úteis (${dias[0]} a ${dias[dias.length - 1]}): ` +
        `${totalDisponibilidades} disponibilidades e ${totalSlots} slots novos (os que já existiam foram mantidos)`,
    );

    // ── Agendamentos de exemplo, no primeiro dia útil ─────────────────────
    // Carlos Souza Teste   → Dra. Ana 08:00, AGENDADO
    // Luana Teste Silva    → Dra. Ana 08:30, CONFIRMADO
    // Maria Teste Oliveira → Dr. Rui 08:00, CANCELADO
    const [manhaAna, , manhaRui] = TURNOS;
    const ts = (hora) => tsRecife(primeiroDia, hora);
    await client.query(`
      INSERT INTO agendamentos (
        id, slot_id, paciente_id, profissional_id, servico_id, clinica_id,
        inicio, fim, tipo_atendimento, modalidade, status,
        motivo, origem_demanda,
        chegada_em, inicio_atendimento_em, fim_atendimento_em,
        cancelado_em, motivo_cancelamento, cancelado_por_id,
        agendamento_origem_id, created_at, updated_at
      ) VALUES
        (
          '${AGEND_CARLOS_ID}', '${idDoSlot(primeiroDia, manhaAna, '08:00')}',
          '${PAC_CARLOS_ID}', '${PROF_ANA_ID}', '${SERVICO_ID}', '${CLINICA_ID}',
          ${ts('08:00')}, ${ts('08:30')},
          'CONSULTA', 'PRESENCIAL', 'AGENDADO',
          'Dor lombar crônica', 'Encaminhamento médico',
          NULL, NULL, NULL,
          NULL, NULL, NULL,
          NULL, now(), now()
        ),
        (
          '${AGEND_LUANA_ID}', '${idDoSlot(primeiroDia, manhaAna, '08:30')}',
          '${PAC_LUANA_ID}', '${PROF_ANA_ID}', '${SERVICO_ID}', '${CLINICA_ID}',
          ${ts('08:30')}, ${ts('09:00')},
          'AVALIACAO', 'PRESENCIAL', 'CONFIRMADO',
          'Avaliação postural', 'Demanda espontânea',
          NULL, NULL, NULL,
          NULL, NULL, NULL,
          NULL, now(), now()
        ),
        (
          '${AGEND_MARIA_ID}', '${idDoSlot(primeiroDia, manhaRui, '08:00')}',
          '${PAC_MARIA_ID}', '${PROF_RUI_ID}', '${SERVICO_ID}', '${CLINICA_ID}',
          ${ts('08:00')}, ${ts('08:30')},
          'RETORNO', 'PRESENCIAL', 'CANCELADO',
          'Retorno pós-cirúrgico', 'Encaminhamento médico',
          NULL, NULL, NULL,
          ${ts('07:30')}, 'Paciente solicitou cancelamento por motivo pessoal', '${USUARIO_SHELL_ID}',
          NULL, now(), now()
        )
      ON CONFLICT (id) DO UPDATE SET
        slot_id                = EXCLUDED.slot_id,
        inicio                 = EXCLUDED.inicio,
        fim                    = EXCLUDED.fim,
        status                 = EXCLUDED.status,
        chegada_em             = EXCLUDED.chegada_em,
        inicio_atendimento_em  = EXCLUDED.inicio_atendimento_em,
        fim_atendimento_em     = EXCLUDED.fim_atendimento_em,
        cancelado_em           = EXCLUDED.cancelado_em,
        motivo_cancelamento    = EXCLUDED.motivo_cancelamento,
        cancelado_por_id       = EXCLUDED.cancelado_por_id,
        updated_at             = EXCLUDED.updated_at;
    `);
    console.log(`  ✅ Agendamentos de exemplo inseridos (3, em ${primeiroDia})`);

    // ── Histórico de Status ───────────────────────────────────────────────
    await client.query(`
      INSERT INTO historico_status (
        id, agendamento_id, status_anterior, status_novo, em, responsavel_id, observacao, created_at, updated_at
      ) VALUES
        -- Carlos: → AGENDADO
        (
          '${HIST_CARLOS_1_ID}', '${AGEND_CARLOS_ID}',
          NULL, 'AGENDADO', ${ts('07:00')},
          '${USUARIO_SHELL_ID}', NULL, now(), now()
        ),
        -- Luana: → AGENDADO
        (
          '${HIST_LUANA_1_ID}', '${AGEND_LUANA_ID}',
          NULL, 'AGENDADO', ${ts('07:00')},
          '${USUARIO_SHELL_ID}', NULL, now(), now()
        ),
        -- Luana: AGENDADO → CONFIRMADO
        (
          '${HIST_LUANA_2_ID}', '${AGEND_LUANA_ID}',
          'AGENDADO', 'CONFIRMADO', ${ts('07:15')},
          '${USUARIO_SHELL_ID}', 'Confirmado via sistema', now(), now()
        ),
        -- Maria: → AGENDADO
        (
          '${HIST_MARIA_1_ID}', '${AGEND_MARIA_ID}',
          NULL, 'AGENDADO', ${ts('06:50')},
          '${USUARIO_SHELL_ID}', NULL, now(), now()
        ),
        -- Maria: AGENDADO → CANCELADO
        (
          '${HIST_MARIA_2_ID}', '${AGEND_MARIA_ID}',
          'AGENDADO', 'CANCELADO', ${ts('07:30')},
          '${USUARIO_SHELL_ID}', 'Paciente solicitou cancelamento por motivo pessoal', now(), now()
        )
      ON CONFLICT (id) DO UPDATE SET
        status_anterior = EXCLUDED.status_anterior,
        status_novo     = EXCLUDED.status_novo,
        em              = EXCLUDED.em,
        responsavel_id  = EXCLUDED.responsavel_id,
        observacao      = EXCLUDED.observacao,
        updated_at      = EXCLUDED.updated_at;
    `);
    console.log('  ✅ Histórico de status inserido (5 registros)');

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('❌ Erro ao executar seed da agenda:', error);
    throw error;
  } finally {
    await client.end();
  }

  console.log('');
  console.log('Seed da aplicação concluído.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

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

// Agendamentos de exemplo (no primeiro dia útil da primeira execução do seed)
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
    // Só acrescenta: o que já existe (mesmo id) fica como está. Um turno que se
    // sobrepõe a uma disponibilidade cadastrada pela tela (outro id) é pulado,
    // junto com os slots dele, em vez de derrubar a transação inteira.
    let totalDisponibilidades = 0;
    let totalSlots = 0;
    const turnosPulados = [];
    for (const data of dias) {
      for (const turno of TURNOS) {
        const dispId = idDaDisponibilidade(data, turno);
        const disp = await client.query(
          `INSERT INTO disponibilidades (id, profissional_id, clinica_id, servico_id, data, inicio, fim, modalidade, duracao_slot_min, created_at, updated_at)
           SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::date, $6::time, $7::time, $8::modalidade, $9, now(), now()
           WHERE NOT EXISTS (
             SELECT 1 FROM disponibilidades d
             WHERE d.profissional_id = $2::uuid AND d.id <> $1::uuid
               AND tsrange(d.data + d.inicio, d.data + d.fim, '[)') && tsrange($5::date + $6::time, $5::date + $7::time, '[)')
           )
           ON CONFLICT (id) DO NOTHING`,
          [dispId, turno.profissionalId, CLINICA_ID, SERVICO_ID, data, turno.inicio, turno.fim, turno.modalidade, DURACAO_SLOT_MIN],
        );
        totalDisponibilidades += disp.rowCount;

        const existe = await client.query('SELECT 1 FROM disponibilidades WHERE id = $1', [dispId]);
        if (existe.rowCount === 0) {
          turnosPulados.push(`${data} ${turno.inicio}-${turno.fim}`);
          continue;
        }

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
    if (turnosPulados.length > 0) {
      console.log(`  ⚠️  ${turnosPulados.length} turno(s) pulado(s) por sobrepor disponibilidade já cadastrada: ${turnosPulados.join(', ')}`);
    }

    // ── Agendamentos de exemplo, no primeiro dia útil da PRIMEIRA execução ─
    // Carlos Souza Teste   → Dra. Ana 08:00, AGENDADO
    // Luana Teste Silva    → Dra. Ana 08:30, CONFIRMADO
    // Maria Teste Oliveira → Dr. Rui 08:00, CANCELADO
    // São criados uma vez e nunca movidos: rodar o seed em outro dia não os leva
    // para o novo primeiro dia (o que poderia colidir com um agendamento feito
    // nos testes e derrubar a transação). Se o slot já estiver ocupado, o
    // exemplo é pulado.
    const [manhaAna, , manhaRui] = TURNOS;
    const ts = (hora) => tsRecife(primeiroDia, hora);
    const exemplos = [
      {
        id: AGEND_CARLOS_ID, slotId: idDoSlot(primeiroDia, manhaAna, '08:00'),
        pacienteId: PAC_CARLOS_ID, profissionalId: PROF_ANA_ID, inicio: '08:00', fim: '08:30',
        tipo: 'CONSULTA', status: 'AGENDADO', motivo: 'Dor lombar crônica', origem: 'Encaminhamento médico',
        cancelamento: null,
        historico: [{ id: HIST_CARLOS_1_ID, de: null, para: 'AGENDADO', em: '07:00', observacao: null }],
      },
      {
        id: AGEND_LUANA_ID, slotId: idDoSlot(primeiroDia, manhaAna, '08:30'),
        pacienteId: PAC_LUANA_ID, profissionalId: PROF_ANA_ID, inicio: '08:30', fim: '09:00',
        tipo: 'AVALIACAO', status: 'CONFIRMADO', motivo: 'Avaliação postural', origem: 'Demanda espontânea',
        cancelamento: null,
        historico: [
          { id: HIST_LUANA_1_ID, de: null, para: 'AGENDADO', em: '07:00', observacao: null },
          { id: HIST_LUANA_2_ID, de: 'AGENDADO', para: 'CONFIRMADO', em: '07:15', observacao: 'Confirmado via sistema' },
        ],
      },
      {
        id: AGEND_MARIA_ID, slotId: idDoSlot(primeiroDia, manhaRui, '08:00'),
        pacienteId: PAC_MARIA_ID, profissionalId: PROF_RUI_ID, inicio: '08:00', fim: '08:30',
        tipo: 'RETORNO', status: 'CANCELADO', motivo: 'Retorno pós-cirúrgico', origem: 'Encaminhamento médico',
        cancelamento: { em: '07:30', motivo: 'Paciente solicitou cancelamento por motivo pessoal' },
        historico: [
          { id: HIST_MARIA_1_ID, de: null, para: 'AGENDADO', em: '06:50', observacao: null },
          { id: HIST_MARIA_2_ID, de: 'AGENDADO', para: 'CANCELADO', em: '07:30', observacao: 'Paciente solicitou cancelamento por motivo pessoal' },
        ],
      },
    ];

    let agendamentosNovos = 0;
    let historicoNovo = 0;
    for (const ex of exemplos) {
      const jaExiste = (await client.query('SELECT 1 FROM agendamentos WHERE id = $1', [ex.id])).rowCount > 0;
      if (!jaExiste) {
        const slotLivre = await client.query(
          `SELECT 1 FROM slots s
           WHERE s.id = $1
             AND NOT EXISTS (
               SELECT 1 FROM agendamentos a
               WHERE a.slot_id = s.id AND a.status NOT IN ('CANCELADO', 'REMARCADO')
             )`,
          [ex.slotId],
        );
        if (slotLivre.rowCount === 0) {
          console.log(`  ⚠️  Agendamento de exemplo ${ex.id} pulado: o slot não existe ou já está ocupado`);
          continue;
        }
        await client.query(
          `INSERT INTO agendamentos (
             id, slot_id, paciente_id, profissional_id, servico_id, clinica_id,
             inicio, fim, tipo_atendimento, modalidade, status,
             motivo, origem_demanda,
             cancelado_em, motivo_cancelamento, cancelado_por_id,
             created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             ${ts(ex.inicio)}, ${ts(ex.fim)}, $7::tipo_atendimento, 'PRESENCIAL', $8::status_agendamento,
             $9, $10,
             ${ex.cancelamento ? ts(ex.cancelamento.em) : 'NULL'}, $11, $12,
             now(), now()
           )
           ON CONFLICT (id) DO NOTHING`,
          [
            ex.id, ex.slotId, ex.pacienteId, ex.profissionalId, SERVICO_ID, CLINICA_ID,
            ex.tipo, ex.status, ex.motivo, ex.origem,
            ex.cancelamento?.motivo ?? null, ex.cancelamento ? USUARIO_SHELL_ID : null,
          ],
        );
        agendamentosNovos += 1;

        for (const h of ex.historico) {
          const r = await client.query(
            `INSERT INTO historico_status (
               id, agendamento_id, status_anterior, status_novo, em, responsavel_id, observacao, created_at, updated_at
             ) VALUES ($1, $2, $3::status_agendamento, $4::status_agendamento, ${ts(h.em)}, $5, $6, now(), now())
             ON CONFLICT (id) DO NOTHING`,
            [h.id, ex.id, h.de, h.para, USUARIO_SHELL_ID, h.observacao],
          );
          historicoNovo += r.rowCount;
        }
      }
    }
    console.log(
      `  ✅ Agendamentos de exemplo: ${agendamentosNovos} novo(s) em ${primeiroDia}, ` +
        `${historicoNovo} registro(s) de histórico (os que já existiam não foram movidos)`,
    );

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

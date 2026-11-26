-- US-03 (DS-21): um slot só pode ter um agendamento que ainda o ocupa.
-- O Prisma não modela índice parcial, por isso ele existe só aqui na migration.
-- O predicado repete STATUS_QUE_LIBERAM_SLOT (apps/api/src/agendamentos/ocupacao-slot.ts):
-- se a constante mudar, crie uma migration que recria este índice com a lista nova.
-- O service já serializa a criação com lock da agenda; o índice fecha a porta para
-- qualquer outra escrita que esqueça o lock. Encaixe (slot_id NULL) não entra no índice.
CREATE UNIQUE INDEX "agendamentos_slot_ocupado_uma_vez"
  ON "agendamentos" ("slot_id")
  WHERE "status" NOT IN ('CANCELADO', 'REMARCADO');

-- US-13 (DS-53): encaixe é um agendamento marcado como tal, sem slot, com quem autorizou.
ALTER TABLE "agendamentos" ADD COLUMN "encaixe" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "agendamentos" ADD COLUMN "encaixe_autorizado_por" TEXT;

-- Todo encaixe tem autorização registrada e nenhum slot; agendamento comum não tem autorização.
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_encaixe_autorizado"
  CHECK (
    ("encaixe" AND "encaixe_autorizado_por" IS NOT NULL AND btrim("encaixe_autorizado_por") <> '' AND "slot_id" IS NULL)
    OR (NOT "encaixe" AND "encaixe_autorizado_por" IS NULL)
  );

-- Contagem de encaixes por profissional e dia (limite por turno).
CREATE INDEX "agendamentos_encaixe_profissional_inicio_idx"
  ON "agendamentos" ("profissional_id", "inicio") WHERE "encaixe";

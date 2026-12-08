-- US-11 (DS-57): estudante vinculado ao atendimento, sempre com preceptor responsável (RN10).
ALTER TABLE "agendamentos" ADD COLUMN "estudante" TEXT;
ALTER TABLE "agendamentos" ADD COLUMN "preceptor_id" UUID;

ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_estudante_com_preceptor"
  CHECK ("estudante" IS NULL OR "preceptor_id" IS NOT NULL);

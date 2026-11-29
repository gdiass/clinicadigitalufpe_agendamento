-- US-10 (DS-49): agendamento remoto guarda a sala virtual criada pelo Telessaúde.
-- Os dois campos ficam juntos: preenchidos no REMOTO, nulos no PRESENCIAL.
ALTER TABLE "agendamentos" ADD COLUMN "sala_virtual_id" TEXT;
ALTER TABLE "agendamentos" ADD COLUMN "link_sala_virtual" TEXT;

ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_sala_virtual_completa"
  CHECK (("sala_virtual_id" IS NULL) = ("link_sala_virtual" IS NULL));

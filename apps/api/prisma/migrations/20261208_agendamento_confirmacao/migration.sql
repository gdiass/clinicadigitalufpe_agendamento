-- US-04 (DS-41): confirmação de presença do paciente, com data/hora e canal.
CREATE TYPE "canal_confirmacao" AS ENUM ('TELEFONE', 'PRESENCIAL', 'MENSAGEM', 'OUTRO');

ALTER TABLE "agendamentos" ADD COLUMN "confirmado_em" TIMESTAMPTZ;
ALTER TABLE "agendamentos" ADD COLUMN "canal_confirmacao" "canal_confirmacao";

-- Os dois campos andam juntos: ou o agendamento foi confirmado (data e canal), ou não.
ALTER TABLE "agendamentos" ADD CONSTRAINT "agendamentos_confirmacao_completa"
  CHECK (("confirmado_em" IS NULL) = ("canal_confirmacao" IS NULL));

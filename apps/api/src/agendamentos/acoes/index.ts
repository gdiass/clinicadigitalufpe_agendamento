import type { Provider, Type } from '@nestjs/common';
import { AtendimentoController } from './atendimento/atendimento.controller';
import { AtendimentoService } from './atendimento/atendimento.service';
import { CancelarAgendamentoController } from './cancelar/cancelar.controller';
import { CancelarAgendamentoService } from './cancelar/cancelar.service';
import { ConfirmarAgendamentoController } from './confirmar/confirmar.controller';
import { ConfirmarAgendamentoService } from './confirmar/confirmar.service';
import { RegistrarChegadaController } from './registrar-chegada/registrar-chegada.controller';
import { RegistrarChegadaService } from './registrar-chegada/registrar-chegada.service';
import { RegistrarFaltaController } from './registrar-falta/registrar-falta.controller';
import { RegistrarFaltaService } from './registrar-falta/registrar-falta.service';
import { VinculoController } from './vinculo/vinculo.controller';
import { VinculoService } from './vinculo/vinculo.service';
import { RemarcarAgendamentoController } from './remarcar/remarcar.controller';
import { RemarcarAgendamentoService } from './remarcar/remarcar.service';

export const ACOES_CONTROLLERS: Type<unknown>[] = [
  ConfirmarAgendamentoController,
  RegistrarChegadaController,
  AtendimentoController,
  RegistrarFaltaController,
  CancelarAgendamentoController,
  VinculoController,
  RemarcarAgendamentoController,
];

export const ACOES_PROVIDERS: Provider[] = [
  ConfirmarAgendamentoService,
  RegistrarChegadaService,
  AtendimentoService,
  RegistrarFaltaService,
  CancelarAgendamentoService,
  VinculoService,
  RemarcarAgendamentoService,
];

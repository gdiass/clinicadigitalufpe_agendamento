import type { Provider, Type } from '@nestjs/common';
import { AtendimentoController } from './atendimento/atendimento.controller';
import { AtendimentoService } from './atendimento/atendimento.service';
import { CancelarAgendamentoController } from './cancelar/cancelar.controller';
import { CancelarAgendamentoService } from './cancelar/cancelar.service';
import { RegistrarChegadaController } from './registrar-chegada/registrar-chegada.controller';
import { RegistrarChegadaService } from './registrar-chegada/registrar-chegada.service';
import { RegistrarFaltaController } from './registrar-falta/registrar-falta.controller';
import { RegistrarFaltaService } from './registrar-falta/registrar-falta.service';
import { VinculoController } from './vinculo/vinculo.controller';
import { VinculoService } from './vinculo/vinculo.service';

export const ACOES_CONTROLLERS: Type<unknown>[] = [
  RegistrarChegadaController,
  AtendimentoController,
  RegistrarFaltaController,
  CancelarAgendamentoController,
  VinculoController,
];

export const ACOES_PROVIDERS: Provider[] = [
  RegistrarChegadaService,
  AtendimentoService,
  RegistrarFaltaService,
  CancelarAgendamentoService,
  VinculoService,
];

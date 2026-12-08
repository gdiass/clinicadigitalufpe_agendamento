import { Module } from '@nestjs/common';
import { CadastroModule } from '../cadastro/cadastro.module';
import { TelessaudeModule } from '../telessaude/telessaude.module';
import { ACOES_CONTROLLERS, ACOES_PROVIDERS } from './acoes';
import { AgendamentoEstadoService } from './agendamento-estado.service';
import { AgendamentosController } from './agendamentos.controller';
import { AgendamentosService } from './agendamentos.service';
import { CriarAgendamentoController } from './criacao/criar-agendamento.controller';
import { CriarAgendamentoService } from './criacao/criar-agendamento.service';

@Module({
  imports: [CadastroModule, TelessaudeModule],
  controllers: [AgendamentosController, CriarAgendamentoController, ...ACOES_CONTROLLERS],
  providers: [AgendamentosService, AgendamentoEstadoService, CriarAgendamentoService, ...ACOES_PROVIDERS],
  exports: [AgendamentosService, AgendamentoEstadoService],
})
export class AgendamentosModule {}

import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { Modalidade, StatusAgendamento } from '@prisma/client';
import { CADASTRO_PROVIDER_TOKEN, type CadastroProvider } from '../../cadastro/cadastro.provider';
import { diaEmRecife, ehDataValida, instanteEmRecife, paraColunaDate, paraMinutos } from '../../disponibilidades/horario';
import { PrismaService } from '../../prisma/prisma.service';
import { INCLUDE_DETALHE, paraAgendamentoDto } from '../agendamento-detalhe';
import { AgendamentoDto } from '../agendamento.dto';
import { conflitoDoPaciente, erroDeCampo } from '../criacao/criar-agendamento.service';
import { STATUS_QUE_LIBERAM_SLOT } from '../ocupacao-slot';
import { travarAgendaDoPaciente, travarAgendaDoProfissional } from '../travas-da-agenda';
import { CriarEncaixeDto, DURACAO_PADRAO_ENCAIXE_MIN } from './encaixe.dto';
import { LIMITE_ENCAIXES_POR_TURNO, turnoDoMinuto } from './turnos';

export const CODIGO_LIMITE_ENCAIXES = 'LIMITE_ENCAIXES_TURNO';
export const MENSAGEM_LIMITE_ENCAIXES = 'Limite de encaixes do turno atingido';
export const CODIGO_SEM_AGENDA_NO_DIA = 'PROFISSIONAL_SEM_AGENDA_NO_DIA';
export const CODIGO_DIA_JA_PASSOU = 'DIA_JA_PASSOU';

const MS_POR_MINUTO = 60 * 1000;

/**
 * Encaixe (US-13, exceção à RN01): agendamento AGENDADO marcado como encaixe, fora dos slots
 * livres (sem slot), na agenda do dia de um profissional, com quem autorizou registrado.
 *
 * - O profissional precisa ter agenda (disponibilidade) no dia; serviço e clínica vêm dela.
 * - O paciente não pode ter outro agendamento no mesmo horário.
 * - Respeita o limite de encaixes por turno, se configurado (ENCAIXE_LIMITE_POR_TURNO).
 * - Não se encaixa em dia que já passou; no próprio dia vale qualquer hora (o paciente pode
 *   estar na recepção agora).
 * - Segue o fluxo normal de estados depois de criado.
 *
 * [VALIDAR COM CLÍNICA] quem pode autorizar, o limite por turno e se o encaixe pode ser remoto
 * (por ora só presencial).
 */
@Injectable()
export class EncaixeService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CADASTRO_PROVIDER_TOKEN) private readonly cadastro: CadastroProvider,
    @Inject(LIMITE_ENCAIXES_POR_TURNO) private readonly limitePorTurno: number | null,
  ) {}

  async criar(dto: CriarEncaixeDto, responsavelId: string): Promise<AgendamentoDto> {
    if (!ehDataValida(dto.data)) {
      throw erroDeCampo('data', 'data não existe no calendário.');
    }
    if (dto.data < diaEmRecife(new Date())) {
      throw new ConflictException({ message: 'Não é possível encaixar em um dia que já passou.', code: CODIGO_DIA_JA_PASSOU });
    }

    const paciente = await this.cadastro.obterPaciente(dto.pacienteId);
    if (!paciente) {
      throw erroDeCampo('pacienteId', 'Paciente não encontrado no Cadastro.');
    }

    const agendaDoDia = await this.prisma.disponibilidade.findMany({
      where: { profissionalId: dto.profissionalId, data: paraColunaDate(dto.data) },
      select: { servicoId: true, clinicaId: true },
    });
    if (agendaDoDia.length === 0) {
      throw new ConflictException({
        message: 'O profissional não tem agenda neste dia. Cadastre a disponibilidade ou escolha outro dia.',
        code: CODIGO_SEM_AGENDA_NO_DIA,
      });
    }
    const servicos = [...new Set(agendaDoDia.map((d) => d.servicoId))];
    const servicoId = dto.servicoId ?? (servicos.length === 1 ? servicos[0] : undefined);
    if (!servicoId) {
      throw erroDeCampo('servicoId', 'O profissional atende mais de um serviço neste dia: escolha o serviço do encaixe.');
    }
    const daAgenda = agendaDoDia.find((d) => d.servicoId === servicoId);
    if (!daAgenda) {
      throw erroDeCampo('servicoId', 'O profissional não atende este serviço neste dia.');
    }

    const minutoInicial = paraMinutos(dto.hora);
    const inicio = instanteEmRecife(dto.data, minutoInicial);
    const fim = new Date(inicio.getTime() + (dto.duracaoMin ?? DURACAO_PADRAO_ENCAIXE_MIN) * MS_POR_MINUTO);
    if (diaEmRecife(new Date(fim.getTime() - 1)) !== dto.data) {
      throw erroDeCampo('hora', 'O encaixe precisa terminar no mesmo dia.');
    }
    const motivo = dto.motivo.trim();
    const autorizadoPor = dto.autorizadoPor.trim();

    const criado = await this.prisma.$transaction(async (tx) => {
      await travarAgendaDoProfissional(tx, dto.profissionalId);
      await travarAgendaDoPaciente(tx, dto.pacienteId);

      const existente = await tx.agendamento.findFirst({
        where: {
          pacienteId: dto.pacienteId,
          status: { notIn: STATUS_QUE_LIBERAM_SLOT },
          inicio: { lt: fim },
          fim: { gt: inicio },
        },
        orderBy: { inicio: 'asc' },
      });
      if (existente) {
        throw conflitoDoPaciente({
          id: existente.id,
          status: existente.status,
          inicio: existente.inicio.toISOString(),
          fim: existente.fim.toISOString(),
          profissional: { id: existente.profissionalId },
        });
      }

      if (this.limitePorTurno !== null) {
        const turno = turnoDoMinuto(minutoInicial);
        const noTurno = await tx.agendamento.count({
          where: {
            profissionalId: dto.profissionalId,
            encaixe: true,
            status: { notIn: STATUS_QUE_LIBERAM_SLOT },
            inicio: { gte: instanteEmRecife(dto.data, turno.inicio), lt: instanteEmRecife(dto.data, turno.fim) },
          },
        });
        if (noTurno >= this.limitePorTurno) {
          throw new ConflictException({
            message: MENSAGEM_LIMITE_ENCAIXES,
            code: CODIGO_LIMITE_ENCAIXES,
            extensions: { limite: this.limitePorTurno, turno: turno.nome },
          });
        }
      }

      return tx.agendamento.create({
        data: {
          slotId: null,
          encaixe: true,
          encaixeAutorizadoPor: autorizadoPor,
          pacienteId: dto.pacienteId,
          profissionalId: dto.profissionalId,
          servicoId,
          clinicaId: daAgenda.clinicaId,
          inicio,
          fim,
          modalidade: Modalidade.PRESENCIAL,
          tipoAtendimento: dto.tipoAtendimento,
          motivo,
          status: StatusAgendamento.AGENDADO,
          historicoStatus: {
            create: {
              statusAnterior: null,
              statusNovo: StatusAgendamento.AGENDADO,
              em: new Date(),
              responsavelId,
              observacao: `Encaixe autorizado por ${autorizadoPor}. Motivo: ${motivo}`,
            },
          },
        },
        include: INCLUDE_DETALHE,
      });
    });
    return paraAgendamentoDto(criado);
  }
}


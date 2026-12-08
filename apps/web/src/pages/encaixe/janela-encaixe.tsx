import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ChevronDown, X } from 'lucide-react';
import { usePacientesDoCadastro } from '@/hooks/use-pacientes-do-cadastro';
import { encaixeControllerCriar } from '@/lib/api-client';
import type { AgendamentoDto, CriarEncaixeDto, TipoAtendimento } from '@/lib/api-client/models';
import { mensagemDoErro, textoTipoAtendimento } from '../agendamento-detalhe/formatacao';

const TIPOS: TipoAtendimento[] = ['CONSULTA', 'AVALIACAO', 'PROCEDIMENTO', 'RETORNO'];

/** Mensagens do Gherkin da US-13 e dos campos obrigatórios da T10. */
export const MENSAGEM_SEM_AUTORIZACAO = 'Informe quem autorizou o encaixe';
export const MENSAGEM_CAMPOS_OBRIGATORIOS = 'Preencha paciente, profissional, data, horário e motivo.';

/** Envia o encaixe (US-13) e devolve o agendamento criado, ou lança o ProblemDetails. */
export async function enviarEncaixe(dados: CriarEncaixeDto): Promise<AgendamentoDto> {
  const resposta = await encaixeControllerCriar(dados);
  if (resposta.status === 201) return resposta.data;
  throw resposta.data;
}

/** Valida a T10 antes de enviar; devolve a mensagem de erro ou null. */
export function validarEncaixe(dados: Partial<CriarEncaixeDto>): string | null {
  if (!dados.pacienteId || !dados.profissionalId || !dados.data || !dados.hora || !dados.motivo?.trim()) {
    return MENSAGEM_CAMPOS_OBRIGATORIOS;
  }
  if (!dados.autorizadoPor?.trim()) return MENSAGEM_SEM_AUTORIZACAO;
  return null;
}

export interface JanelaEncaixeProps {
  profissionais: { id: string; nome: string }[];
  profissionalInicial: string;
  dataInicial: string;
  /** Profissional não escolhe outro profissional: o filtro vem do perfil. */
  profissionalTravado?: boolean;
  /** Agenda de demonstração (modo standalone): valida e fecha sem chamar a API. */
  simulado?: boolean;
  onCriado: (agendamento: AgendamentoDto | null) => void;
  onFechar: () => void;
}

/**
 * T10 — Encaixe (US-13): paciente, profissional, dia, horário, tipo, quem autorizou e motivo.
 * Cria um agendamento marcado como ENCAIXE fora dos slots livres; a API confere o limite do turno
 * e o conflito do paciente.
 */
export function JanelaEncaixe({
  profissionais,
  profissionalInicial,
  dataInicial,
  profissionalTravado = false,
  simulado = false,
  onCriado,
  onFechar,
}: JanelaEncaixeProps) {
  const pacientesQuery = usePacientesDoCadastro();
  const pacientes = pacientesQuery.data ?? [];
  const [pacienteId, setPacienteId] = useState('');
  const [profissionalId, setProfissionalId] = useState(profissionalInicial || profissionais[0]?.id || '');
  const [data, setData] = useState(dataInicial);
  const [hora, setHora] = useState('');
  const [tipoAtendimento, setTipoAtendimento] = useState<TipoAtendimento>('CONSULTA');
  const [autorizadoPor, setAutorizadoPor] = useState('');
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');

  const mutacao = useMutation({
    mutationFn: enviarEncaixe,
    onSuccess: (agendamento) => onCriado(agendamento),
    onError: (falha) => setErro(mensagemDoErro(falha, 'Não foi possível registrar o encaixe. Tente novamente.')),
  });
  const enviando = mutacao.isPending;

  useEffect(() => {
    function fecharComEsc(evento: KeyboardEvent) {
      if (evento.key === 'Escape' && !enviando) onFechar();
    }
    window.addEventListener('keydown', fecharComEsc);
    return () => window.removeEventListener('keydown', fecharComEsc);
  }, [enviando, onFechar]);

  function confirmar() {
    const dados: CriarEncaixeDto = {
      pacienteId,
      profissionalId,
      data,
      hora,
      tipoAtendimento,
      autorizadoPor: autorizadoPor.trim(),
      motivo: motivo.trim(),
    };
    const problema = validarEncaixe(dados);
    if (problema) {
      setErro(problema);
      return;
    }
    setErro('');
    if (simulado) {
      onCriado(null);
      return;
    }
    mutacao.mutate(dados);
  }

  const limparErro = () => setErro('');

  return (
    <div
      className="agenda-modal-backdrop"
      role="presentation"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget && !enviando) onFechar();
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="titulo-novo-encaixe" aria-busy={enviando} className="agenda-modal">
        <header className="agenda-modal-header">
          <h2 id="titulo-novo-encaixe">Novo encaixe</h2>
          <button type="button" aria-label="Fechar modal" className="agenda-modal-close" onClick={onFechar} disabled={enviando}>
            <X aria-hidden="true" />
          </button>
        </header>

        <p className="agenda-modal-description">
          O encaixe ocupa um horário extra da agenda do profissional, mesmo sem horário livre, e fica identificado
          como <strong>ENCAIXE</strong>. Registre quem autorizou.
        </p>

        <form
          onSubmit={(evento) => {
            evento.preventDefault();
            confirmar();
          }}
        >
          <label className="agenda-modal-field agenda-modal-patient">
            <span>Paciente</span>
            <span className="agenda-modal-select-wrap">
              <select
                aria-label="Paciente do encaixe"
                value={pacienteId}
                onChange={(evento) => {
                  setPacienteId(evento.target.value);
                  limparErro();
                }}
              >
                <option value="" disabled>
                  {pacientesQuery.isLoading ? 'Carregando pacientes...' : 'Selecione o paciente'}
                </option>
                {pacientes.map((paciente) => (
                  <option key={paciente.id} value={paciente.id}>
                    {paciente.nome} · nasc. {paciente.dataNascimento.split('-').reverse().join('/')}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
          </label>

          <label className="agenda-modal-field">
            <span>Profissional</span>
            <span className="agenda-modal-select-wrap">
              <select
                aria-label="Profissional do encaixe"
                value={profissionalId}
                disabled={profissionalTravado}
                onChange={(evento) => {
                  setProfissionalId(evento.target.value);
                  limparErro();
                }}
              >
                <option value="" disabled>
                  Selecione o profissional
                </option>
                {profissionais.map((profissional) => (
                  <option key={profissional.id} value={profissional.id}>
                    {profissional.nome}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
          </label>

          <div className="agenda-modal-row">
            <label className="agenda-modal-field">
              <span>Data</span>
              <input
                aria-label="Data do encaixe"
                type="date"
                value={data}
                onChange={(evento) => {
                  if (evento.target.value) setData(evento.target.value);
                  limparErro();
                }}
              />
            </label>

            <label className="agenda-modal-field">
              <span>Horário</span>
              <input
                aria-label="Horário do encaixe"
                type="time"
                value={hora}
                onChange={(evento) => {
                  setHora(evento.target.value);
                  limparErro();
                }}
              />
            </label>
          </div>

          <label className="agenda-modal-field">
            <span>Tipo de atendimento</span>
            <span className="agenda-modal-select-wrap">
              <select
                aria-label="Tipo de atendimento do encaixe"
                value={tipoAtendimento}
                onChange={(evento) => setTipoAtendimento(evento.target.value as TipoAtendimento)}
              >
                {TIPOS.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {textoTipoAtendimento(tipo)}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
          </label>

          <label className="agenda-modal-field">
            <span>
              Quem autorizou <em>(obrigatório)</em>
            </span>
            <input
              aria-label="Quem autorizou o encaixe"
              value={autorizadoPor}
              maxLength={120}
              placeholder="Ex.: o próprio profissional"
              onChange={(evento) => {
                setAutorizadoPor(evento.target.value);
                limparErro();
              }}
            />
          </label>

          <label className="agenda-modal-field">
            <span>
              Motivo do encaixe <em>(obrigatório)</em>
            </span>
            <textarea
              aria-label="Motivo do encaixe"
              value={motivo}
              maxLength={500}
              onChange={(evento) => {
                setMotivo(evento.target.value);
                limparErro();
              }}
              rows={3}
            />
          </label>

          {erro && (
            <p className="agenda-modal-error" role="alert">
              {erro}
            </p>
          )}

          <footer className="agenda-modal-actions">
            <button type="button" className="agenda-modal-secondary" onClick={onFechar} disabled={enviando}>
              Voltar
            </button>
            <button type="submit" className="agenda-modal-primary" disabled={enviando}>
              {enviando ? 'Registrando…' : 'Confirmar encaixe'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}

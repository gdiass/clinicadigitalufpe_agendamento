import { type FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ActionFeedback, EmptyState, ErrorState, LoadingState } from '@/components/ui/state-feedback';
import { usePerfil } from '@/hooks/use-perfil';
import {
  cadastroControllerListarClinicas,
  cadastroControllerListarProfissionais,
  cadastroControllerListarServicos,
  disponibilidadesControllerCriar,
  disponibilidadesControllerListar,
} from '@/lib/api-client';
import type { CreateDisponibilidadeDto, DisponibilidadeDto, Modalidade } from '@/lib/api-client/models';
import { diaNaClinica, formatarHora, mensagemDoErro, textoModalidade } from '../agendamento-detalhe/formatacao';
import './disponibilidade-page.css';

/** Durações de slot oferecidas. [VALIDAR COM CLÍNICA] fixa por serviço ou definida pelo profissional. */
export const DURACOES_DE_SLOT = [15, 20, 30, 40, 45, 50, 60];
/** Quantos dias a lista mostra a partir do dia escolhido. */
export const DIAS_DA_LISTA = 7;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

/** Mensagem do Gherkin da US-01, conferida também antes de enviar. */
export const MENSAGEM_FIM_ANTES_DO_INICIO = 'A hora de fim deve ser posterior à hora de início';

/** "AAAA-MM-DD" somado de `dias` dias (no calendário, sem fuso). */
export function somarDias(data: string, dias: number): string {
  const [ano, mes, dia] = data.split('-').map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia) + dias * MS_POR_DIA).toISOString().slice(0, 10);
}

/** "terça-feira, 06/10" de um dia "AAAA-MM-DD". */
export function rotuloDoDia(data: string): string {
  const [ano, mes, dia] = data.split('-').map(Number);
  const local = new Date(ano, mes - 1, dia);
  const semana = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' }).format(local);
  return `${semana}, ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}`;
}

/** Texto do erro da API: o detalhe e, se houver, as mensagens por campo. */
function textoDoErro(erro: unknown): string {
  const campos = (erro as { errors?: Record<string, string[]> } | undefined)?.errors;
  const detalhe = mensagemDoErro(erro, 'Não foi possível salvar a disponibilidade. Tente novamente.');
  if (!campos) return detalhe;
  const mensagens = Object.values(campos).flat();
  // Erro de um campo só (ex.: sobreposição, fim antes do início): a mensagem já é o detalhe.
  return mensagens.length === 1 && mensagens[0] === detalhe ? detalhe : [detalhe, ...mensagens].join(' ');
}

function DisponibilidadeCartao({ disponibilidade, nomeServico }: { disponibilidade: DisponibilidadeDto; nomeServico: string }) {
  return (
    <li className="t09-cartao">
      <div className="t09-cartao-topo">
        <div>
          <p className="t09-cartao-dia">{rotuloDoDia(disponibilidade.data)}</p>
          <p className="t09-cartao-janela">
            {disponibilidade.inicio} – {disponibilidade.fim} · {nomeServico} · {textoModalidade(disponibilidade.modalidade)}
          </p>
        </div>
        <p className="t09-cartao-ocupacao">
          {disponibilidade.slotsOcupados} de {disponibilidade.totalSlots} ocupados · consultas de{' '}
          {disponibilidade.duracaoSlotMin} min
        </p>
      </div>
      <ul className="t09-slots" aria-label={`Horários de ${rotuloDoDia(disponibilidade.data)}, ${disponibilidade.inicio}`}>
        {disponibilidade.slots.map((slot) => (
          <li key={slot.id} className={slot.ocupado ? 't09-slot t09-slot--ocupado' : 't09-slot'}>
            {formatarHora(slot.inicio)} {slot.ocupado ? 'ocupado' : 'livre'}
          </li>
        ))}
      </ul>
    </li>
  );
}

/** T09 — Disponibilidade (US-01): cadastrar janelas de atendimento e ver as da semana, com os slots ocupados. */
export function DisponibilidadePage() {
  const queryClient = useQueryClient();
  const { perfil, profissionalId: profissionalDoPerfil, isLoading: perfilCarregando } = usePerfil();
  const ehProfissional = perfil === 'PROFISSIONAL';

  const [profissionalEscolhido, setProfissionalEscolhido] = useState('');
  const [servicoId, setServicoId] = useState('');
  const [clinicaEscolhida, setClinicaEscolhida] = useState('');
  const [data, setData] = useState(() => diaNaClinica(new Date()));
  const [inicio, setInicio] = useState('08:00');
  const [fim, setFim] = useState('12:00');
  const [modalidade, setModalidade] = useState<Modalidade>('PRESENCIAL');
  const [duracaoSlotMin, setDuracaoSlotMin] = useState(30);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const profissionaisQuery = useQuery({
    queryKey: ['cadastro', 'profissionais'],
    queryFn: async () => {
      const resposta = await cadastroControllerListarProfissionais();
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
  });
  const servicosQuery = useQuery({
    queryKey: ['cadastro', 'servicos'],
    queryFn: async () => {
      const resposta = await cadastroControllerListarServicos();
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
  });
  const clinicasQuery = useQuery({
    queryKey: ['cadastro', 'clinicas'],
    queryFn: async () => {
      const resposta = await cadastroControllerListarClinicas();
      if (resposta.status === 200) return resposta.data;
      throw resposta.data;
    },
  });

  const profissionais = profissionaisQuery.data ?? [];
  const servicos = servicosQuery.data ?? [];
  const clinicas = clinicasQuery.data ?? [];
  // O profissional só cadastra a própria disponibilidade; a recepção escolhe de quem.
  const profissionalId = ehProfissional ? (profissionalDoPerfil ?? '') : profissionalEscolhido || profissionais[0]?.id || '';
  const servicoEscolhido = servicoId || servicos[0]?.id || '';
  const clinicaId = clinicaEscolhida || clinicas[0]?.id || '';
  const profissionalSemVinculo = !perfilCarregando && ehProfissional && !profissionalDoPerfil;

  const listaQuery = useQuery({
    queryKey: ['disponibilidades', profissionalId, data],
    queryFn: async () => {
      const resposta = await disponibilidadesControllerListar({
        profissionalId,
        dataInicio: data,
        dataFim: somarDias(data, DIAS_DA_LISTA - 1),
        pageSize: 100,
      });
      if (resposta.status === 200) return resposta.data.data;
      throw resposta.data;
    },
    enabled: Boolean(profissionalId) && !perfilCarregando,
  });

  const criarMutacao = useMutation({
    mutationFn: async (dados: CreateDisponibilidadeDto) => {
      const resposta = await disponibilidadesControllerCriar(dados);
      if (resposta.status === 201) return resposta.data;
      throw resposta.data;
    },
    onSuccess: (criada) => {
      setErro('');
      setSucesso(`Disponibilidade salva: ${rotuloDoDia(criada.data)}, das ${criada.inicio} às ${criada.fim}.`);
      void queryClient.invalidateQueries({ queryKey: ['disponibilidades'] });
      void queryClient.invalidateQueries({ queryKey: ['agenda'] });
    },
    onError: (falha) => {
      setSucesso('');
      setErro(textoDoErro(falha));
    },
  });

  function salvar(evento: FormEvent) {
    evento.preventDefault();
    setSucesso('');
    if (!profissionalId || !servicoEscolhido || !clinicaId || !data || !inicio || !fim) {
      setErro('Preencha profissional, serviço, clínica, data, início e fim.');
      return;
    }
    if (fim <= inicio) {
      setErro(MENSAGEM_FIM_ANTES_DO_INICIO);
      return;
    }
    setErro('');
    criarMutacao.mutate({
      profissionalId,
      servicoId: servicoEscolhido,
      clinicaId,
      data,
      inicio,
      fim,
      modalidade,
      duracaoSlotMin,
    });
  }

  const nomeServico = (id: string) => servicos.find((s) => s.id === id)?.nome ?? 'Serviço';
  const limpar = () => {
    setErro('');
    setSucesso('');
  };

  return (
    <div className="t09">
      <Link to="/schedules/home" className="t09-voltar">
        <ArrowLeft size={16} aria-hidden="true" />
        Voltar para a agenda
      </Link>

      <header className="t09-cartao-base">
        <p className="t09-sobretitulo">Oferta</p>
        <h1 className="t09-titulo">Disponibilidade</h1>
        <p className="t09-subtitulo">
          Cadastre as janelas de atendimento. A recepção só marca pacientes nos horários que você oferece.
        </p>
      </header>

      {profissionalSemVinculo ? (
        <EmptyState
          title="Usuário sem profissional vinculado"
          description="Seu usuário ainda não está vinculado a um profissional do Cadastro. Fale com a coordenação da clínica."
        />
      ) : (
        <div className="t09-colunas">
          <form className="t09-cartao-base t09-formulario" onSubmit={salvar} aria-labelledby="t09-nova">
            <h2 id="t09-nova" className="t09-secao-titulo">
              Nova disponibilidade
            </h2>

            <label className="t09-campo">
              <span>Profissional</span>
              <select
                aria-label="Profissional"
                value={profissionalId}
                disabled={ehProfissional}
                onChange={(evento) => {
                  setProfissionalEscolhido(evento.target.value);
                  limpar();
                }}
              >
                {profissionais.length === 0 && <option value="">Carregando profissionais...</option>}
                {ehProfissional && !profissionais.some((p) => p.id === profissionalId) && profissionalId && (
                  <option value={profissionalId}>Você</option>
                )}
                {profissionais.map((profissional) => (
                  <option key={profissional.id} value={profissional.id}>
                    {profissional.nome}
                  </option>
                ))}
              </select>
            </label>

            <label className="t09-campo">
              <span>Serviço</span>
              <select aria-label="Serviço" value={servicoEscolhido} onChange={(evento) => setServicoId(evento.target.value)}>
                {servicos.map((servico) => (
                  <option key={servico.id} value={servico.id}>
                    {servico.nome}
                  </option>
                ))}
              </select>
            </label>

            {clinicas.length > 1 && (
              <label className="t09-campo">
                <span>Clínica</span>
                <select aria-label="Clínica" value={clinicaId} onChange={(evento) => setClinicaEscolhida(evento.target.value)}>
                  {clinicas.map((clinica) => (
                    <option key={clinica.id} value={clinica.id}>
                      {clinica.nome}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="t09-campo">
              <span>Data</span>
              <input
                aria-label="Data"
                type="date"
                value={data}
                onChange={(evento) => {
                  if (evento.target.value) setData(evento.target.value);
                  limpar();
                }}
              />
            </label>

            <div className="t09-linha">
              <label className="t09-campo">
                <span>Início</span>
                <input
                  aria-label="Início"
                  type="time"
                  value={inicio}
                  onChange={(evento) => {
                    setInicio(evento.target.value);
                    limpar();
                  }}
                />
              </label>
              <label className="t09-campo">
                <span>Fim</span>
                <input
                  aria-label="Fim"
                  type="time"
                  value={fim}
                  onChange={(evento) => {
                    setFim(evento.target.value);
                    limpar();
                  }}
                />
              </label>
            </div>

            <div className="t09-linha">
              <label className="t09-campo">
                <span>Modalidade</span>
                <select
                  aria-label="Modalidade"
                  value={modalidade}
                  onChange={(evento) => setModalidade(evento.target.value as Modalidade)}
                >
                  <option value="PRESENCIAL">Presencial</option>
                  <option value="REMOTO">Remoto</option>
                </select>
              </label>
              <label className="t09-campo">
                <span>Duração da consulta</span>
                <select
                  aria-label="Duração da consulta"
                  value={duracaoSlotMin}
                  onChange={(evento) => {
                    setDuracaoSlotMin(Number(evento.target.value));
                    limpar();
                  }}
                >
                  {DURACOES_DE_SLOT.map((minutos) => (
                    <option key={minutos} value={minutos}>
                      {minutos} min
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {erro && (
              <p role="alert" className="t09-erro">
                {erro}
              </p>
            )}
            {sucesso && <ActionFeedback type="success" message={sucesso} onClose={() => setSucesso('')} />}

            <button type="submit" className="t09-salvar" disabled={criarMutacao.isPending}>
              {criarMutacao.isPending ? 'Salvando...' : 'Salvar disponibilidade'}
            </button>
          </form>

          <section className="t09-cartao-base" aria-labelledby="t09-lista">
            <h2 id="t09-lista" className="t09-secao-titulo">
              Disponibilidades de {rotuloDoDia(data)} a {rotuloDoDia(somarDias(data, DIAS_DA_LISTA - 1))}
            </h2>
            {listaQuery.isLoading ? (
              <LoadingState message="Carregando disponibilidades..." />
            ) : listaQuery.isError ? (
              <ErrorState
                title="Não foi possível carregar as disponibilidades"
                message={mensagemDoErro(listaQuery.error, 'Tente novamente em instantes.')}
                onRetry={() => void listaQuery.refetch()}
              />
            ) : (listaQuery.data ?? []).length === 0 ? (
              <p className="t09-vazio">Nenhuma disponibilidade cadastrada neste período.</p>
            ) : (
              <ul className="t09-lista">
                {listaQuery.data!.map((disponibilidade) => (
                  <DisponibilidadeCartao
                    key={disponibilidade.id}
                    disponibilidade={disponibilidade}
                    nomeServico={nomeServico(disponibilidade.servicoId)}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

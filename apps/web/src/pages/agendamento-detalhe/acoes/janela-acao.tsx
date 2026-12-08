import { type ReactNode, useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import './acoes.css';

export interface JanelaAcaoProps {
  titulo: string;
  descricao: ReactNode;
  rotuloConfirmar: string;
  rotuloVoltar?: string;
  /** Cor do botão de confirmar: vermelho para ações que encerram o agendamento, padrão para as demais. */
  varianteConfirmar?: 'default' | 'destructive';
  enviando: boolean;
  erro?: string;
  onConfirmar: () => void;
  onFechar: () => void;
  children: ReactNode;
}

/**
 * Janela de confirmação das ações da T05 (falta, cancelamento…): fundo escurecido, Esc e clique
 * fora fecham (exceto enquanto envia), foco no primeiro campo ao abrir.
 */
export function JanelaAcao({
  titulo,
  descricao,
  rotuloConfirmar,
  rotuloVoltar = 'Voltar',
  varianteConfirmar = 'destructive',
  enviando,
  erro,
  onConfirmar,
  onFechar,
  children,
}: JanelaAcaoProps) {
  const tituloId = useId();
  const janelaRef = useRef<HTMLDivElement>(null);
  // Guarda os valores atuais em refs: o efeito do Esc não precisa ser refeito a cada render do pai.
  const onFecharRef = useRef(onFechar);
  const enviandoRef = useRef(enviando);
  onFecharRef.current = onFechar;
  enviandoRef.current = enviando;

  // Foco só ao abrir. Refazer a cada render tiraria o cursor de quem está digitando.
  useEffect(() => {
    janelaRef.current?.querySelector<HTMLElement>('select, input, textarea')?.focus();
  }, []);

  useEffect(() => {
    function fecharComEsc(evento: KeyboardEvent) {
      if (evento.key === 'Escape' && !enviandoRef.current) onFecharRef.current();
    }
    window.addEventListener('keydown', fecharComEsc);
    return () => window.removeEventListener('keydown', fecharComEsc);
  }, []);

  return (
    <div
      className="janela-fundo"
      role="presentation"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget && !enviando) onFechar();
      }}
    >
      <div ref={janelaRef} role="dialog" aria-modal="true" aria-labelledby={tituloId} className="janela-acao">
        <div className="janela-cabecalho">
          <div>
            <h2 id={tituloId} className="janela-titulo">
              {titulo}
            </h2>
            <p className="janela-texto">{descricao}</p>
          </div>
          <button type="button" aria-label="Fechar" onClick={onFechar} disabled={enviando} className="janela-fechar">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {children}

        {erro && (
          <p role="alert" className="janela-erro">
            {erro}
          </p>
        )}

        <div className="janela-acao-botoes">
          <Button variant="outline" onClick={onFechar} disabled={enviando}>
            {rotuloVoltar}
          </Button>
          <Button variant={varianteConfirmar} onClick={onConfirmar} isLoading={enviando}>
            {rotuloConfirmar}
          </Button>
        </div>
      </div>
    </div>
  );
}

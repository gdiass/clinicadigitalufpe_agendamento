import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardList, Stethoscope } from 'lucide-react';
import type { Perfil } from '../../hooks/use-perfil';

const DEV_PERFIL_KEY = 'dev_perfil';

const ROTULO_DO_PERFIL: Record<Perfil, string> = {
  RECEPCAO: 'Recepção',
  PROFISSIONAL: 'Profissional (Dra. Ana)',
};

/** Cores diferentes para o perfil atual saltar aos olhos: azul na Recepção, verde no Profissional. */
const COR_DO_PERFIL: Record<Perfil, string> = {
  RECEPCAO: 'bg-info-subtle text-info-text border border-info-line',
  PROFISSIONAL: 'bg-success-subtle text-success-text border border-success-line',
};

function getStoredDevPerfil(): Perfil {
  if (typeof window === 'undefined') return 'RECEPCAO';
  try {
    const stored = window.localStorage.getItem(DEV_PERFIL_KEY);
    if (stored === 'PROFISSIONAL' || stored === 'RECEPCAO') {
      return stored;
    }
  } catch {
    // Falha silenciosa no acesso ao localStorage
  }
  return 'RECEPCAO';
}

function DevProfileSelectorInner({ className }: { className?: string }) {
  const queryClient = useQueryClient();
  const [perfilAtual, setPerfilAtual] = useState<Perfil>(getStoredDevPerfil);

  useEffect(() => {
    // Garante valor inicial no localStorage se não houver
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(DEV_PERFIL_KEY);
        if (!stored) {
          window.localStorage.setItem(DEV_PERFIL_KEY, 'RECEPCAO');
        }
      } catch {
        // ignore
      }
    }
  }, []);

  const trocarPerfil = async (novoPerfil: Perfil) => {
    if (novoPerfil === perfilAtual) return;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(DEV_PERFIL_KEY, novoPerfil);
      }
    } catch {
      // ignore
    }
    setPerfilAtual(novoPerfil);
    await queryClient.invalidateQueries();
  };

  return (
    <aside
      aria-label="Seletor de Perfil em Desenvolvimento"
      className={`bg-surface-subtle border-b border-line px-4 py-2 text-xs flex items-center justify-between ${className ?? ''}`}
    >
      <div className="flex items-center gap-2">
        <span className="font-semibold text-warning-text bg-warning-subtle px-2 py-0.5 rounded uppercase tracking-wider text-[10px]">
          Dev Mode
        </span>
        <span className="text-muted">Você está como:</span>
        <span
          data-testid="dev-perfil-atual"
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${COR_DO_PERFIL[perfilAtual]}`}
        >
          {perfilAtual === 'RECEPCAO' ? (
            <ClipboardList size={14} aria-hidden="true" />
          ) : (
            <Stethoscope size={14} aria-hidden="true" />
          )}
          {ROTULO_DO_PERFIL[perfilAtual]}
        </span>
      </div>
      <div className="inline-flex rounded-lg border border-line p-0.5 bg-canvas" role="group" aria-label="Trocar perfil">
        {(['RECEPCAO', 'PROFISSIONAL'] as const).map((perfil) => {
          const ativo = perfilAtual === perfil;
          return (
            <button
              key={perfil}
              type="button"
              aria-pressed={ativo}
              onClick={() => trocarPerfil(perfil)}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-md text-xs transition-colors ${
                ativo
                  ? 'bg-primary text-primary-contrast font-bold shadow-xs'
                  : 'text-body font-medium hover:text-heading hover:bg-surface-hover'
              }`}
              data-testid={perfil === 'RECEPCAO' ? 'dev-select-recepcao' : 'dev-select-profissional'}
            >
              {ativo && <Check size={14} aria-hidden="true" />}
              {ROTULO_DO_PERFIL[perfil]}
            </button>
          );
        })}
      </div>
    </aside>
  );
}

export function DevProfileSelector({ className }: { className?: string } = {}) {
  if (!import.meta.env.DEV || typeof document === 'undefined') {
    return null;
  }

  return <DevProfileSelectorInner className={className} />;
}

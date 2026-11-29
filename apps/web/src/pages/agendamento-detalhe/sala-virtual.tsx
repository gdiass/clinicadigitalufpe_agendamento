import { Video } from 'lucide-react';
import './sala-virtual.css';

/**
 * Link de entrada na sala virtual do Telessaúde (US-10). Abre em nova aba para a
 * recepção ou o profissional não perderem a tela da agenda.
 */
export function LinkSalaVirtual({ link, rotulo = 'Entrar na sala virtual' }: { link: string; rotulo?: string }) {
  return (
    <a href={link} target="_blank" rel="noopener noreferrer" className="sala-virtual-link">
      <Video size={16} aria-hidden="true" />
      {rotulo}
      <span className="sr-only"> (abre em nova aba)</span>
    </a>
  );
}

import React from 'react';
import { Loader2, Send, X } from 'lucide-react';
import type { ResumoLote } from '../services/envioReserva';

// "Lançar pendentes": um botão e o resumo no fim. Quem envia é o useEnvioCargas.

interface Props {
    pendentes: number;
    lote: { rodando: boolean; feitos: number; total: number; resumo: ResumoLote | null };
    onLancar: () => void;
    onFecharResumo: () => void;
}

const BarraLancarPendentes: React.FC<Props> = ({ pendentes, lote, onLancar, onFecharResumo }) => (
    <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onLancar} disabled={lote.rodando || pendentes === 0}
            title="Envia ao Pipefy e ao Ramper só o que ainda não foi. Nunca reenvia o que já saiu."
            className="flex items-center gap-1.5 text-xs font-semibold text-white bg-[#1d6fb8] hover:bg-[#175a94] disabled:bg-[#e5e7eb] disabled:text-[#9ca3af] px-3 py-1.5 rounded-lg transition-colors">
            {lote.rodando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" strokeWidth={1.75} />}
            {lote.rodando ? `Lançando ${lote.feitos}/${lote.total}…` : `Lançar pendentes (${pendentes})`}
        </button>
        {lote.resumo && (
            <span className="flex items-center gap-2 text-xs bg-[#f9fafb] border border-[#e5e7eb] rounded-lg px-3 py-1.5">
                <span className="text-emerald-700 font-semibold">{lote.resumo.enviadas} enviada(s)</span>
                <span className="text-[#6b7280]">· {lote.resumo.jaEstavam} já estavam</span>
                <span className={lote.resumo.erros.length ? 'text-red-600 font-semibold' : 'text-[#6b7280]'}>· {lote.resumo.erros.length} com erro</span>
                <button type="button" onClick={onFecharResumo} className="text-[#9ca3af] hover:text-[#111827]" aria-label="Fechar resumo"><X className="w-3.5 h-3.5" /></button>
            </span>
        )}
    </div>
);

export default BarraLancarPendentes;

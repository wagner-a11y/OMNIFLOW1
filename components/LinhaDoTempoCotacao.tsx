import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { carregarLinhaDoTempo, type EventoLinhaDoTempo } from '../services/linhaDoTempo';

// Linha do tempo de AÇÕES de uma cotação — visível a todos. A trilha campo a
// campo (cotacao_alteracao) é outra coisa e continua só para master.

const COR: Record<EventoLinhaDoTempo['tipo'], string> = {
    entrada: 'bg-[#1d6fb8]',
    edicao: 'bg-amber-500',
    envio_pipefy: 'bg-emerald-500',
    envio_ramper: 'bg-violet-500',
};

const LinhaDoTempoCotacao: React.FC<{ cotacaoId: string }> = ({ cotacaoId }) => {
    const [eventos, setEventos] = useState<EventoLinhaDoTempo[] | null>(null);
    const [erro, setErro] = useState<string | null>(null);
    useEffect(() => {
        let vivo = true;
        setEventos(null); setErro(null);
        carregarLinhaDoTempo(cotacaoId)
            .then(e => { if (vivo) setEventos(e); })
            .catch(e => { if (vivo) setErro((e as Error).message); });
        return () => { vivo = false; };
    }, [cotacaoId]);

    if (erro) return <p className="text-xs text-red-600">{erro}</p>;
    if (!eventos) return <p className="text-xs text-[#6b7280] flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…</p>;
    return (
        <ol className="relative border-l border-[#e5e7eb] ml-1.5 space-y-3">
            {eventos.map((e, i) => (
                <li key={i} className="ml-4">
                    <span className={`absolute -left-[5px] mt-1 w-2.5 h-2.5 rounded-full ${COR[e.tipo]}`} />
                    <p className="text-xs font-medium text-[#111827]">{e.rotulo}</p>
                    <p className="text-[11px] text-[#6b7280]">
                        {e.por || 'usuário não registrado'} · {e.em ? new Date(e.em).toLocaleString('pt-BR') : 'data não registrada'}
                    </p>
                </li>
            ))}
        </ol>
    );
};

export default LinhaDoTempoCotacao;

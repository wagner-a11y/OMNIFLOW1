import React, { useRef, useState } from 'react';
import { Loader2, PlusCircle, X } from 'lucide-react';
import {
    criarTodas, textoConfirmacao, type LinhaCriavel, type PlanoCriarTodas, type ResultadoCriacao, type ResumoCriarTodas,
} from '../utils/criarTodas';

// "Criar todas as cotações" — mesmo botão nas três telas do FAST. Quem cria é a
// função de UMA linha de cada tela (com a checagem de DT no banco), uma por vez.

interface Props<T extends LinhaCriavel> {
    plano: PlanoCriarTodas<T>;
    criarUma: (l: T) => Promise<ResultadoCriacao[]>;
    /** A cada linha: a tela move a criada para "Já lançadas" na hora. */
    aoCriarLinha: (r: ResultadoCriacao[]) => void;
    aoTerminar: (resumo: ResumoCriarTodas) => void | Promise<void>;
    desabilitado?: boolean;
}

function BotaoCriarTodas<T extends LinhaCriavel>({ plano, criarUma, aoCriarLinha, aoTerminar, desabilitado }: Props<T>) {
    const [confirmando, setConfirmando] = useState(false);
    const [rodando, setRodando] = useState<{ feitos: number; total: number } | null>(null);
    const [resumo, setResumo] = useState<ResumoCriarTodas | null>(null);

    // Duplo clique no "Criar" da confirmação: a 2ª chamada sai aqui (e, se
    // escapar, criarTodas também recusa execução simultânea).
    const travado = useRef(false);
    const executar = async () => {
        if (travado.current) return;
        travado.current = true;
        setConfirmando(false);
        setResumo(null);
        setRodando({ feitos: 0, total: plano.criar.length });
        const r = await criarTodas(plano, criarUma, (feitos, total, rs) => {
            setRodando({ feitos, total });
            aoCriarLinha(rs);
        });
        setRodando(null);
        try {
            if (r) { setResumo(r); await aoTerminar(r); }
        } finally {
            travado.current = false;
        }
    };

    return (
        <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => setConfirmando(true)}
                disabled={desabilitado || !!rodando || plano.criar.length === 0}
                title="Cria só as linhas novas com preço, uma por vez. DT já lançada é pulada."
                className="flex items-center gap-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-[#e5e7eb] disabled:text-[#9ca3af] px-3 py-1.5 rounded-lg transition-colors">
                {rodando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlusCircle className="w-3.5 h-3.5" strokeWidth={1.75} />}
                {rodando ? `Criando ${rodando.feitos}/${rodando.total}…` : `Criar todas as cotações (${plano.criar.length})`}
            </button>
            {resumo && (
                <span className="flex items-center gap-2 text-xs bg-[#f9fafb] border border-[#e5e7eb] rounded-lg px-3 py-1.5">
                    <span className="text-emerald-700 font-semibold">{resumo.criadas} criada(s)</span>
                    <span className="text-[#6b7280]">· {resumo.jaExistiam} já existiam</span>
                    <span className="text-[#6b7280]">· {resumo.semPreco} sem preço</span>
                    <span className={resumo.erros.length ? 'text-red-600 font-semibold' : 'text-[#6b7280]'}>· {resumo.erros.length} erro(s)</span>
                    <button type="button" onClick={() => setResumo(null)} className="text-[#9ca3af] hover:text-[#111827]" aria-label="Fechar resumo"><X className="w-3.5 h-3.5" /></button>
                </span>
            )}
            {resumo && resumo.erros.length > 0 && (
                <span className="w-full text-[11px] text-red-700">
                    {resumo.erros.map(e => `DT ${e.dt}: ${e.erro}`).join(' · ')}
                </span>
            )}
            {confirmando && (
                <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setConfirmando(false)}>
                    <div className="bg-white rounded-xl p-6 max-w-md w-full" onClick={e => e.stopPropagation()}>
                        <h3 className="text-base font-semibold text-[#111827] mb-2">{textoConfirmacao(plano)}</h3>
                        <p className="text-xs text-[#6b7280] mb-5">
                            Grava no OmniFlow, uma por vez. DT já lançada é pulada, não duplicada. {plano.jaLancadas} linha(s) já lançada(s) ficam como estão.
                        </p>
                        <div className="flex gap-2 justify-end">
                            <button type="button" onClick={() => setConfirmando(false)} className="px-4 py-2.5 rounded-lg text-xs font-semibold text-[#6b7280] hover:bg-[#f3f4f6]">Cancelar</button>
                            <button type="button" onClick={executar} className="px-4 py-2.5 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700">Criar {plano.criar.length}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default BotaoCriarTodas;

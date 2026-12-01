// =====================================================================
// CONFIGURAÇÃO DA META ANUAL — aba do modal "Painel de Parâmetros"
// =====================================================================
// SÓ MASTER. Quem garante é a RLS de system_config (sc_update com is_master);
// o `ehMaster` aqui é conveniência: operador não vê campo nenhum.
//
// Rascunho local + botão salvar (e não grava-a-cada-tecla como as outras abas):
// são vários campos que fazem sentido juntos — ligar o painel com a meta pela
// metade jogaria um número errado na parede no meio da digitação.
// =====================================================================
import React, { useEffect, useState } from 'react';
import { GANCHO_PADRAO, type MetaAnualConfig } from '../supabase/functions/_shared/metaAnual';
import { updateMetaAnualConfig } from '../services/database';

const ANO = '2026';
const MESES = Array.from({ length: 12 }, (_, i) => `${ANO}-${String(i + 1).padStart(2, '0')}`);

const nomeMes = (mes: string): string => {
    const [a, m] = mes.split('-').map(Number);
    return new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(a, m - 1, 15)));
};

/** Aceita "1.303.689,49", "1303689,49" e "1303689.49". Vazio -> null. */
const lerValor = (s: string): number | null => {
    const t = s.trim();
    if (!t) return null;
    const normal = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
    const n = Number(normal);
    return Number.isFinite(n) ? n : null;
};

const mostrarValor = (n: number | undefined): string =>
    n === undefined ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const ConfigMetaAnual: React.FC<{
    ehMaster: boolean;
    /** null = colunas não existem ainda (migration não rodou) ou leitura falhou. */
    config: MetaAnualConfig | null;
    onSalvo: (cfg: MetaAnualConfig) => void;
    onFeedback: (msg: string, tipo?: 'success' | 'error') => void;
}> = ({ ehMaster, config, onSalvo, onFeedback }) => {
    const [ativa, setAtiva] = useState(false);
    const [valor, setValor] = useState('');
    const [gancho, setGancho] = useState('');
    const [meses, setMeses] = useState<Record<string, string>>({});
    const [salvando, setSalvando] = useState(false);

    // Recarrega o rascunho quando a config muda (abrir o modal, realtime).
    useEffect(() => {
        if (!config) return;
        setAtiva(config.ativa);
        setValor(mostrarValor(config.valor));
        setGancho(config.gancho);
        setMeses(Object.fromEntries(MESES.map(m => [m, mostrarValor(config.mesesFixos[m])])));
    }, [config]);

    if (!ehMaster) return null;

    if (!config) {
        return (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-sm text-amber-800">
                A meta anual ainda não existe no banco. Rode <code className="font-mono">migrations_meta_anual.sql</code> no
                SQL Editor do Supabase e reabra esta tela.
            </div>
        );
    }

    const valorNum = lerValor(valor);
    const fixos: Record<string, number> = {};
    let mesTorto: string | null = null;
    for (const m of MESES) {
        const bruto = meses[m] ?? '';
        if (!bruto.trim()) continue;
        const n = lerValor(bruto);
        if (n === null) mesTorto = m; else fixos[m] = n;
    }
    const soma = Object.values(fixos).reduce((a, v) => a + v, 0);

    const salvar = async () => {
        if (salvando) return;
        if (valorNum === null || valorNum <= 0) { onFeedback('Meta anual precisa ser um valor maior que zero.', 'error'); return; }
        if (mesTorto) { onFeedback(`Valor inválido em ${nomeMes(mesTorto)}.`, 'error'); return; }
        const cfg: MetaAnualConfig = { ativa, valor: valorNum, mesesFixos: fixos, gancho: gancho.trim() || GANCHO_PADRAO };
        setSalvando(true);
        try {
            const r = await updateMetaAnualConfig(cfg);
            if (!r.success) { onFeedback(`Não consegui salvar a meta: ${r.error}`, 'error'); return; }
            onSalvo(cfg);
            onFeedback(ativa ? 'Meta anual salva. Painel ligado.' : 'Meta anual salva. Painel desligado.');
        } finally {
            setSalvando(false);
        }
    };

    const campo = 'w-full p-3 bg-white rounded-lg border border-[#e5e7eb] font-medium text-[#111827] outline-none focus:border-[#1d6fb8]';

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between bg-[#f9fafb] p-6 rounded-xl border shadow-sm">
                <div>
                    <p className="text-[11px] font-medium uppercase text-[#111827] tracking-widest">Painel da meta anual</p>
                    <p className="text-[10px] font-medium text-[#6b7280] mt-1">Liga no Dashboard e no Painel TV, sem deploy. Só aparece ligado.</p>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-checked={ativa}
                    onClick={() => setAtiva(a => !a)}
                    className={`relative w-14 h-8 rounded-full transition-colors ${ativa ? 'bg-emerald-500' : 'bg-[#d1d5db]'}`}
                >
                    <span className={`absolute top-1 w-6 h-6 rounded-full bg-white shadow transition-all ${ativa ? 'left-7' : 'left-1'}`} />
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-[#f9fafb] p-6 rounded-xl border shadow-sm">
                    <label className="text-[10px] font-medium text-[#6b7280] uppercase block mb-2">Meta anual {ANO} (R$)</label>
                    <input className={`${campo} text-2xl`} inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="24.000.000,00" />
                </div>
                <div className="bg-[#f9fafb] p-6 rounded-xl border shadow-sm">
                    <label className="text-[10px] font-medium text-[#6b7280] uppercase block mb-2">Frase da campanha</label>
                    <input className={campo} value={gancho} onChange={e => setGancho(e.target.value)} placeholder={GANCHO_PADRAO} maxLength={140} />
                    <p className="text-[9px] font-medium text-[#9ca3af] mt-2 uppercase tracking-tight">Vazio = frase padrão.</p>
                </div>
            </div>

            <div className="bg-[#f9fafb] p-6 rounded-xl border shadow-sm">
                <div className="flex items-baseline justify-between mb-4">
                    <p className="text-[10px] font-medium text-[#6b7280] uppercase">Meses fechados (número do financeiro)</p>
                    <p className="text-[11px] font-medium text-[#111827]">Soma: R$ {mostrarValor(soma)}</p>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                    {MESES.map(m => (
                        <div key={m}>
                            <label className="text-[10px] font-medium text-[#6b7280] uppercase block mb-1 capitalize">{nomeMes(m)}</label>
                            <input
                                className={`${campo} text-sm ${m === mesTorto ? 'border-red-400' : ''}`}
                                inputMode="decimal"
                                value={meses[m] ?? ''}
                                onChange={e => setMeses(s => ({ ...s, [m]: e.target.value }))}
                                placeholder="—"
                            />
                        </div>
                    ))}
                </div>
                <p className="text-[10px] font-medium text-[#9ca3af] mt-4">
                    Mês em branco não entra como fechado. O mês corrente em branco é somado AO VIVO (TMS + NFS do mês, o mesmo número do painel do mês).
                    Preencher o mês corrente congela o valor e para de somar o ao vivo.
                </p>
            </div>

            <div className="flex justify-end">
                <button
                    type="button"
                    onClick={salvar}
                    disabled={salvando}
                    className="px-6 py-3 bg-[#1d6fb8] hover:bg-[#155a99] disabled:opacity-50 text-white rounded-lg font-medium text-xs uppercase tracking-wider"
                >
                    {salvando ? 'salvando…' : 'Salvar meta'}
                </button>
            </div>
        </div>
    );
};

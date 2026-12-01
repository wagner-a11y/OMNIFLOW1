// =====================================================================
// HISTÓRICO DE FATURAMENTO — corpo do bloco "Faturamento do mês" no Dashboard
// =====================================================================
// Recebe tudo já lido do Supabase (faturamento_diario + faturamento_ajuste_manual)
// e só desenha: o mês escolhido dia a dia, os números de apoio, a comparação com
// o mês anterior (ou o ritmo, no mês corrente) e a tabela de tendência mensal.
// Nenhuma chamada de rede aqui, e nenhuma ao TMS em lugar nenhum.
//
// Barras em div, sem biblioteca de gráfico — mesma linguagem do gráfico da
// semana do Painel TV: escala relativa à maior barra, piso de 2% para o dia que
// faturou pouco, toco de 4% para dia vazio e tracejado para dia que não chegou.
// =====================================================================
import React from 'react';
import { ChevronLeft, ChevronRight, Info } from 'lucide-react';
import {
    type DiaFaturamento, type ResumoMes, type Ritmo,
    detalharMes, nomeMes, nomeMesCurto, mesAnterior,
} from '../utils/faturamentoHistorico';

const formatCur = (v: number): string =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatCompacto = (v: number): string => {
    if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
    if (v >= 1_000) return `${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
    return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
};

const formatPct = (p: number): string =>
    `${p > 0 ? '+' : ''}${p.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

// Verde quando sobe, vermelho quando cai. Zero exato fica neutro.
const corVariacao = (p: number): string => (p > 0 ? 'text-emerald-600' : p < 0 ? 'text-red-600' : 'text-[#6b7280]');

const Variacao: React.FC<{ pct: number | null }> = ({ pct }) =>
    pct === null ? <span className="text-[#d1d5db]">—</span> : <span className={`font-semibold ${corVariacao(pct)}`}>{formatPct(pct)}</span>;

// ---------------------------------------------------------------------
// Seletor: setas + lista. `meses` vem do mais recente para o mais antigo.
// ---------------------------------------------------------------------
export const SeletorMes: React.FC<{
    meses: string[];
    mes: string;
    mesAtual: string;
    onChange: (mes: string) => void;
}> = ({ meses, mes, mesAtual, onChange }) => {
    const i = meses.indexOf(mes);
    const maisAntigo = i === -1 ? undefined : meses[i + 1];
    const maisNovo = i > 0 ? meses[i - 1] : undefined;
    const seta = 'p-1 rounded-md bg-white/15 hover:bg-white/25 disabled:opacity-30 disabled:hover:bg-white/15 transition-colors';
    return (
        <div className="flex items-center gap-1.5">
            <button type="button" className={seta} disabled={!maisAntigo} onClick={() => maisAntigo && onChange(maisAntigo)} aria-label="Mês anterior">
                <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <select
                value={mes}
                onChange={e => onChange(e.target.value)}
                aria-label="Mês do faturamento"
                className="bg-white/15 border border-white/30 rounded-md px-2 py-0.5 text-[11px] font-medium text-white outline-none focus:border-white/70 capitalize [&>option]:text-[#111827]"
            >
                {meses.map(m => (
                    <option key={m} value={m}>{nomeMes(m)}{m === mesAtual ? ' (atual)' : ''}</option>
                ))}
            </select>
            <button type="button" className={seta} disabled={!maisNovo} onClick={() => maisNovo && onChange(maisNovo)} aria-label="Próximo mês">
                <ChevronRight className="w-3.5 h-3.5" />
            </button>
        </div>
    );
};

// ---------------------------------------------------------------------
// Corpo: mês escolhido + tabela mensal
// ---------------------------------------------------------------------
export const FaturamentoHistorico: React.FC<{
    mes: string;
    mesAtual: string;
    hoje: string;                 // 'YYYY-MM-DD' BRT
    dias: DiaFaturamento[];
    resumos: ResumoMes[];         // mais recente primeiro
    ritmo: Ritmo | null;
    onSelecionarMes: (mes: string) => void;
}> = ({ mes, mesAtual, hoje, dias, resumos, ritmo, onSelecionarMes }) => {
    const resumo = resumos.find(r => r.mes === mes) ?? null;
    const anterior = resumos.find(r => r.mes === mesAnterior(mes)) ?? null;
    const emAndamento = mes === mesAtual;
    const det = detalharMes(mes, dias, hoje);
    const maxValor = det.dias.reduce((m, d) => (d.valor > m ? d.valor : m), 0);
    const maxTotal = resumos.reduce((m, r) => (r.total > m ? r.total : m), 0);

    return (
        <div className="p-6 space-y-6">
            {!resumo || resumo.semDado ? (
                <div className="flex items-center gap-2 text-sm text-[#6b7280] bg-[#f9fafb] border border-dashed border-[#e5e7eb] rounded-xl px-4 py-6 justify-center">
                    <Info className="w-4 h-4" />
                    Sem faturamento registrado para {nomeMes(mes)}.
                </div>
            ) : (
                <>
                    {/* Gráfico: TODOS os dias do mês */}
                    <div>
                        <div className="flex items-baseline justify-between mb-2">
                            <p className="text-[11px] font-medium uppercase tracking-wider text-[#6b7280]">
                                CT-e por dia · <span className="capitalize">{nomeMes(mes)}</span>
                            </p>
                            <p className="text-[11px] font-medium text-[#9ca3af]">só TMS; a NFS não tem data por dia</p>
                        </div>
                        <div className="flex items-end gap-[3px] h-36">
                            {det.dias.map(d => {
                                const pct = maxValor > 0 && d.valor > 0 ? Math.max(2, (d.valor / maxValor) * 100) : 0;
                                const ehMelhor = det.melhorDia?.dia === d.dia;
                                return (
                                    <div
                                        key={d.dia}
                                        className="flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1"
                                        title={`${d.numero}/${mes.slice(5)}: ${d.valor > 0 ? `R$ ${formatCur(d.valor)} · ${d.ctes} CT-e` : d.futuro ? 'ainda não chegou' : 'sem emissão'}`}
                                    >
                                        <span className={`text-[9px] leading-none whitespace-nowrap hidden lg:block ${ehMelhor || d.hoje ? 'text-emerald-700 font-semibold' : 'text-[#9ca3af] font-medium'}`}>
                                            {d.valor > 0 ? formatCompacto(d.valor) : ''}
                                        </span>
                                        <div className="w-full flex-1 flex flex-col justify-end">
                                            <div
                                                className={
                                                    d.futuro
                                                        ? 'w-full rounded-t-sm border border-dashed border-[#d1d5db]'
                                                        : d.hoje
                                                            ? 'w-full rounded-t-sm bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.45)]'
                                                            : d.valor > 0
                                                                ? 'w-full rounded-t-sm bg-emerald-400/70'
                                                                : 'w-full rounded-t-sm bg-[#e5e7eb]'
                                                }
                                                style={{ height: d.futuro || d.valor === 0 ? '4%' : `${pct}%`, transition: 'height 0.6s ease' }}
                                            />
                                        </div>
                                        <span className={`text-[9px] leading-none ${d.hoje ? 'text-emerald-700 font-bold' : 'text-[#9ca3af] font-medium'}`}>
                                            {d.numero}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Números de apoio + comparação */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="bg-[#f9fafb] border border-[#e5e7eb] rounded-xl p-3">
                            <p className="text-[10px] font-medium uppercase tracking-wider text-[#6b7280]">Melhor dia</p>
                            <p className="text-base font-semibold text-[#111827] mt-0.5">{det.melhorDia ? `R$ ${formatCur(det.melhorDia.valor)}` : '—'}</p>
                            <p className="text-[10px] font-medium text-[#9ca3af]">{det.melhorDia ? `dia ${det.melhorDia.numero} · ${det.melhorDia.ctes} CT-e` : 'sem emissão'}</p>
                        </div>
                        <div className="bg-[#f9fafb] border border-[#e5e7eb] rounded-xl p-3">
                            <p className="text-[10px] font-medium uppercase tracking-wider text-[#6b7280]">Média por dia com emissão</p>
                            <p className="text-base font-semibold text-[#111827] mt-0.5">{det.mediaPorDiaComEmissao !== null ? `R$ ${formatCur(det.mediaPorDiaComEmissao)}` : '—'}</p>
                            <p className="text-[10px] font-medium text-[#9ca3af]">só TMS</p>
                        </div>
                        <div className="bg-[#f9fafb] border border-[#e5e7eb] rounded-xl p-3">
                            <p className="text-[10px] font-medium uppercase tracking-wider text-[#6b7280]">Dias com emissão</p>
                            <p className="text-base font-semibold text-[#111827] mt-0.5">{det.diasComEmissao}</p>
                            <p className="text-[10px] font-medium text-[#9ca3af]">de {det.dias.length} no mês</p>
                        </div>
                        {emAndamento ? (
                            // Mês corrente: comparar o parcial com o mês anterior INTEIRO seria uma
                            // queda falsa. Vale o ritmo: acumulado até hoje x anterior até o mesmo dia.
                            <div className="bg-[#f9fafb] border border-[#e5e7eb] rounded-xl p-3">
                                <p className="text-[10px] font-medium uppercase tracking-wider text-[#6b7280]">Ritmo x mês anterior</p>
                                {ritmo ? (
                                    <>
                                        <p className={`text-base font-semibold mt-0.5 ${corVariacao(ritmo.diferenca)}`}>
                                            {ritmo.diferenca >= 0 ? '+' : '−'} R$ {formatCur(Math.abs(ritmo.diferenca))}
                                            {ritmo.pct !== null && <span className="text-xs ml-1">({formatPct(ritmo.pct)})</span>}
                                        </p>
                                        <p className="text-[10px] font-medium text-[#9ca3af]">
                                            TMS até dia {ritmo.ateDia}: R$ {formatCur(ritmo.acumulado)} x R$ {formatCur(ritmo.acumuladoAnterior)}
                                            {ritmo.ateDiaAnterior !== ritmo.ateDia ? ` (até dia ${ritmo.ateDiaAnterior})` : ''}
                                        </p>
                                    </>
                                ) : (
                                    <p className="text-[11px] font-medium text-[#9ca3af] mt-1">sem mês anterior gravado para comparar</p>
                                )}
                            </div>
                        ) : (
                            <div className="bg-[#f9fafb] border border-[#e5e7eb] rounded-xl p-3">
                                <p className="text-[10px] font-medium uppercase tracking-wider text-[#6b7280]">x mês anterior</p>
                                {anterior && !anterior.semDado && resumo.varTotalPct !== null ? (
                                    <>
                                        <p className={`text-base font-semibold mt-0.5 ${corVariacao(resumo.total - anterior.total)}`}>
                                            {resumo.total - anterior.total >= 0 ? '+' : '−'} R$ {formatCur(Math.abs(resumo.total - anterior.total))}
                                            <span className="text-xs ml-1">({formatPct(resumo.varTotalPct)})</span>
                                        </p>
                                        <p className="text-[10px] font-medium text-[#9ca3af] capitalize">{nomeMes(anterior.mes)}: R$ {formatCur(anterior.total)}</p>
                                    </>
                                ) : (
                                    <p className="text-[11px] font-medium text-[#9ca3af] mt-1">sem mês anterior gravado para comparar</p>
                                )}
                            </div>
                        )}
                    </div>

                    {!emAndamento && (
                        <p className="text-[11px] font-medium text-[#9ca3af] flex items-center gap-1.5">
                            <Info className="w-3.5 h-3.5" />
                            Posição registrada no fechamento do mês. O número oficial é o do financeiro.
                        </p>
                    )}
                </>
            )}

            {/* ===== Tendência mensal ===== */}
            <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#6b7280] mb-2">Histórico mensal</p>
                <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                        <thead>
                            <tr className="text-[10px] uppercase tracking-wider text-[#9ca3af] border-b border-[#e5e7eb]">
                                <th className="text-left font-medium py-2 pr-3">Mês</th>
                                <th className="text-right font-medium py-2 px-3">Total</th>
                                <th className="font-medium py-2 px-3 w-[18%] hidden md:table-cell"></th>
                                <th className="text-right font-medium py-2 px-3">Var. total</th>
                                <th className="text-right font-medium py-2 px-3">TMS</th>
                                <th className="text-right font-medium py-2 px-3">NFS</th>
                                <th className="text-right font-medium py-2 px-3">CT-es</th>
                                <th className="text-right font-medium py-2 px-3">Ticket médio</th>
                                <th className="text-right font-medium py-2 pl-3">Var. ticket</th>
                            </tr>
                        </thead>
                        <tbody>
                            {resumos.map(r => {
                                const selecionado = r.mes === mes;
                                const largura = maxTotal > 0 && r.total > 0 ? Math.max(2, (r.total / maxTotal) * 100) : 0;
                                return (
                                    <tr
                                        key={r.mes}
                                        onClick={() => onSelecionarMes(r.mes)}
                                        className={`cursor-pointer border-b border-[#f3f4f6] transition-colors ${selecionado ? 'bg-emerald-50' : 'hover:bg-[#f9fafb]'}`}
                                    >
                                        <td className="py-2 pr-3 whitespace-nowrap">
                                            <span className={`font-medium ${selecionado ? 'text-emerald-700' : 'text-[#111827]'}`}>{nomeMesCurto(r.mes)}</span>
                                            {r.emAndamento && <span className="ml-1.5 text-[9px] font-semibold uppercase tracking-wider text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">em andamento</span>}
                                        </td>
                                        <td className="py-2 px-3 text-right font-semibold text-[#111827] whitespace-nowrap">{r.semDado ? '—' : `R$ ${formatCur(r.total)}`}</td>
                                        <td className="py-2 px-3 hidden md:table-cell">
                                            <div className="h-1.5 rounded-full bg-[#f3f4f6]">
                                                <div className={`h-full rounded-full ${r.emAndamento ? 'bg-emerald-300' : 'bg-emerald-500/70'}`} style={{ width: `${largura}%` }} />
                                            </div>
                                        </td>
                                        <td className="py-2 px-3 text-right whitespace-nowrap"><Variacao pct={r.varTotalPct} /></td>
                                        <td className="py-2 px-3 text-right text-[#374151] whitespace-nowrap">{r.semDado ? '—' : formatCur(r.tms)}</td>
                                        <td className="py-2 px-3 text-right text-[#374151] whitespace-nowrap">{r.nfs ? formatCur(r.nfs) : '—'}</td>
                                        <td className="py-2 px-3 text-right text-[#374151]">{r.semDado ? '—' : r.ctes.toLocaleString('pt-BR')}</td>
                                        <td className="py-2 px-3 text-right text-[#374151] whitespace-nowrap">{r.ticket !== null ? formatCur(r.ticket) : '—'}</td>
                                        <td className="py-2 pl-3 text-right whitespace-nowrap"><Variacao pct={r.varTicketPct} /></td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                <p className="text-[10px] font-medium text-[#9ca3af] mt-2">
                    Total = TMS + NFS fora do TMS. Ticket médio = TMS ÷ CT-es (a NFS fica fora, não é CT-e). Mês em andamento não mostra variação; para ele vale o ritmo. Clique numa linha para abrir o mês.
                </p>
            </div>
        </div>
    );
};

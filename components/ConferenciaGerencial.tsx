import React, { useState } from 'react';
import { ChevronDown, ShieldCheck } from 'lucide-react';
import type { ConferenciaGerencialResultado, Fechamento } from '../utils/conferenciaGerencial';
import type { CustosOcultosResultado } from '../utils/custosOcultos';

/**
 * CONFERÊNCIA GERENCIAL — SÓ MASTER.
 * Quem renderiza (App) já filtra por role === 'master'; este componente nem é
 * montado para operador, então nenhum número daqui chega à tela dele.
 * Só exibe: as contas vêm prontas (motor de preço, Custos Ocultos e
 * utils/conferenciaGerencial). Nada aqui volta para preço, PDF, Pipefy ou Ramper.
 */

export interface ItemIncluso {
    label: string;
    valor: number;
}

interface Props {
    gerencial: ConferenciaGerencialResultado;
    ocultos: CustosOcultosResultado;
    icmsPercent: number;
    icmsRS: number;
    /** Itens que o cliente paga (mesma lista da composição ao cliente). */
    inclusos: ItemIncluso[];
    /** Ad valorem cobrado do cliente (calcData.adValoremSelling). */
    seguroCobradoRS: number;
    /** Custo da apólice que a margem já desconta (calcData.adValoremCost). */
    seguroApoliceRS: number;
    /** Do frete final à margem gerencial, linha a linha (utils/conferenciaGerencial). */
    fechamento: Fechamento;
    formatCur: (n: number) => string;
}

const pct = (n: number, casas = 1) => `${n.toFixed(casas).replace('.', ',')}%`;

const Linha: React.FC<{ tem: boolean; label: string; detalhe?: string; valor?: string; cor?: string }> = ({ tem, label, detalhe, valor, cor }) => (
    <div className="flex items-center justify-between gap-3 py-1.5 border-b border-[#eef2f7] last:border-0">
        <span className="flex items-center gap-2 text-xs text-[#374151]">
            <span className={`inline-flex w-4 h-4 items-center justify-center rounded-full text-[10px] font-semibold ${tem ? 'bg-emerald-100 text-emerald-700' : 'bg-[#f3f4f6] text-[#9ca3af]'}`}>{tem ? '✓' : '–'}</span>
            <span className={tem ? '' : 'text-[#9ca3af]'}>{label}</span>
            {detalhe && <span className="text-[#9ca3af]">· {detalhe}</span>}
        </span>
        {valor && <span className={`text-xs font-medium whitespace-nowrap ${cor ?? 'text-[#111827]'}`}>{valor}</span>}
    </div>
);

const ConferenciaGerencial: React.FC<Props> = ({ gerencial, ocultos, icmsPercent, icmsRS, inclusos, seguroCobradoRS, seguroApoliceRS, fechamento, formatCur }) => {
    const [aberto, setAberto] = useState(false);
    const R = (n: number) => `R$ ${formatCur(n)}`;
    const prazoTxt = ocultos.prazoDias === null ? 'prazo não informado' : ocultos.prazoDias === 0 ? 'à vista' : `${ocultos.prazoDias} dias a ${pct(ocultos.taxaAntecipacao, 2)}`;

    return (
        <div className="mt-6 rounded-xl border border-[#c7d2fe] bg-[#f8faff]">
            <button onClick={() => setAberto(a => !a)} className="w-full flex items-center justify-between gap-2 px-4 py-3">
                <span className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#4f46e5]" strokeWidth={1.75} />
                    <span className="text-xs font-medium text-[#111827]">Conferência Gerencial</span>
                    <span className="text-[9px] font-medium uppercase tracking-widest text-[#4f46e5] bg-[#e0e7ff] px-2 py-0.5 rounded-md">Só master</span>
                </span>
                <span className="flex items-center gap-3">
                    {!aberto && <span className="text-xs text-[#6b7280]">Gerencial <span className="font-medium text-[#4f46e5]">{pct(gerencial.margemGerencialPercent)}</span></span>}
                    <ChevronDown className={`w-4 h-4 text-[#6b7280] transition-transform ${aberto ? 'rotate-180' : ''}`} />
                </span>
            </button>

            {aberto && (
                <div className="px-4 pb-4 space-y-4">
                    {/* Comercial x Gerencial lado a lado */}
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-lg border border-[#e5e7eb] bg-white p-3 text-center">
                            <p className="text-[10px] uppercase tracking-wide text-[#6b7280]">Margem comercial (líquida)</p>
                            <p className="text-xl font-medium text-[#111827] mt-1">{pct(gerencial.margemComercialPercent)}</p>
                            <p className="text-[11px] text-[#6b7280]">{R(ocultos.lucroLiquido)}</p>
                        </div>
                        <div className="rounded-lg border border-[#c7d2fe] bg-white p-3 text-center">
                            <p className="text-[10px] uppercase tracking-wide text-[#4f46e5]">Margem gerencial</p>
                            <p className="text-xl font-medium text-[#4f46e5] mt-1">{pct(gerencial.margemGerencialPercent)}</p>
                            <p className="text-[11px] text-[#6b7280]">{R(gerencial.lucroGerencialRS)}</p>
                        </div>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-white border border-[#e5e7eb] px-3 py-2">
                        <span className="text-xs text-[#374151]">
                            (+) Crédito presumido de ICMS
                            <span className="text-[#9ca3af]"> · {pct(gerencial.creditoPresumidoPercent, 0)} de {R(icmsRS)} (ICMS {pct(icmsPercent, 1)})</span>
                        </span>
                        <span className={`text-sm font-medium ${gerencial.ganhoCreditoRS > 0 ? 'text-emerald-600' : 'text-[#9ca3af]'}`}>+ {R(gerencial.ganhoCreditoRS)}</span>
                    </div>

                    {/* O que tem / não tem neste frete */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-lg bg-white border border-[#e5e7eb] p-3">
                            <p className="text-[10px] uppercase tracking-wide text-[#6b7280] mb-1.5">Incluso ao cliente</p>
                            {inclusos.map((i, k) => (
                                <Linha key={k} tem={i.valor > 0} label={i.label} valor={i.valor > 0 ? R(i.valor) : 'não tem'} cor={i.valor > 0 ? undefined : 'text-[#9ca3af]'} />
                            ))}
                            <Linha tem={icmsRS > 0} label={`ICMS (${pct(icmsPercent, 1)})`} valor={icmsRS > 0 ? R(icmsRS) : 'isento'} cor={icmsRS > 0 ? undefined : 'text-[#9ca3af]'} />
                            <Linha tem={false} label="Carga e descarga" valor="não incluso" cor="text-[#9ca3af]" />
                        </div>
                        <div className="rounded-lg bg-white border border-[#e5e7eb] p-3">
                            <p className="text-[10px] uppercase tracking-wide text-[#6b7280] mb-1.5">Ganhos e custos internos</p>
                            <Linha tem={gerencial.ganhoCreditoRS > 0} label="Crédito presumido ICMS" valor={gerencial.ganhoCreditoRS > 0 ? `+ ${R(gerencial.ganhoCreditoRS)}` : 'não tem'} cor={gerencial.ganhoCreditoRS > 0 ? 'text-emerald-600' : 'text-[#9ca3af]'} />
                            <Linha tem={ocultos.custoComissao > 0} label="Comissão" detalhe={pct(ocultos.comissaoPercent, 2)} valor={ocultos.custoComissao > 0 ? `− ${R(ocultos.custoComissao)}` : 'não tem'} cor={ocultos.custoComissao > 0 ? 'text-red-500' : 'text-[#9ca3af]'} />
                            <Linha tem={ocultos.custoAntecipacao > 0} label="Antecipação" detalhe={prazoTxt} valor={ocultos.custoAntecipacao > 0 ? `− ${R(ocultos.custoAntecipacao)}` : 'não tem'} cor={ocultos.custoAntecipacao > 0 ? 'text-red-500' : 'text-[#9ca3af]'} />
                            <Linha tem={seguroApoliceRS > 0} label="Custo do seguro (apólice)" valor={seguroApoliceRS > 0 ? `− ${R(seguroApoliceRS)}` : 'não tem'} cor={seguroApoliceRS > 0 ? 'text-red-500' : 'text-[#9ca3af]'} />
                            <Linha tem={fechamento.ganhoSeguro !== 0} label="Ganho no seguro" detalhe={`cobrado ${R(seguroCobradoRS)} − apólice ${R(seguroApoliceRS)}`}
                                valor={`${fechamento.ganhoSeguro >= 0 ? '+' : '−'} ${R(Math.abs(fechamento.ganhoSeguro))}`}
                                cor={fechamento.ganhoSeguro > 0 ? 'text-emerald-600' : fechamento.ganhoSeguro < 0 ? 'text-red-500' : 'text-[#9ca3af]'} />
                        </div>
                    </div>

                    {/* Fechamento: tudo que é receita, custo e ganho, até a gerencial */}
                    <div className="rounded-lg bg-white border border-[#e5e7eb] p-3">
                        <p className="text-[10px] uppercase tracking-wide text-[#6b7280] mb-1.5">Fechamento do frete</p>
                        {fechamento.linhas.map((l, k) => (
                            <div key={k} className={`flex items-center justify-between py-1 ${l.tipo === 'subtotal' ? 'border-t border-[#d1d5db] mt-1 pt-1.5 font-medium text-[#111827]' : 'text-[#374151]'}`}>
                                <span className="text-xs">{l.tipo === 'custo' ? '(−) ' : l.tipo === 'ganho' ? '(+) ' : l.tipo === 'subtotal' ? '= ' : ''}{l.label}</span>
                                <span className={`text-xs ${l.tipo === 'custo' ? 'text-red-500' : l.tipo === 'ganho' ? 'text-emerald-600' : l.tipo === 'subtotal' && l.label === 'Margem gerencial' ? 'text-[#4f46e5]' : 'text-[#111827]'}`}>
                                    {l.tipo === 'custo' ? '− ' : l.tipo === 'ganho' ? '+ ' : ''}{R(l.valor)}
                                </span>
                            </div>
                        ))}
                    </div>
                    <p className="text-[9px] font-medium uppercase tracking-tight text-[#9ca3af]">
                        Visão interna. Não altera o preço ao cliente, o PDF, o Pipefy, o Ramper nem a margem do comercial.
                    </p>
                </div>
            )}
        </div>
    );
};

export default ConferenciaGerencial;

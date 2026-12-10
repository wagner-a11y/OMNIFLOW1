import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, Info, Loader2, RefreshCw } from 'lucide-react';
import {
    CotacaoHistorico, LIMITE_HISTORICO, carregarHistoricoFastDelivery, corDaMargem,
} from '../services/fastDelivery';
import { quemEnviou } from '../services/linhaDoTempo';
import { filtrarOrdenarCargas, veiculosPresentes, type OrdemCargas } from '../utils/ordenarCargas';
import SeloEnvio, { type AlvoEnvio } from './SeloEnvio';
import { useEnvioCargas } from './useEnvioCargas';
import FiltroCargas from './FiltroCargas';
import BarraLancarPendentes from './BarraLancarPendentes';
import LinhaDoTempoCotacao from './LinhaDoTempoCotacao';

// ============================================================================
// HISTÓRICO DAS CARGAS SUZANO — serve as duas operações.
//
// A tabela, o status de envio e a trava anti-duplicação são idênticos no Fast e
// nas Demais Plantas; o que muda é UMA string, a operação pela qual se filtra.
// Por isso este componente existe: a segunda tela não copiou o histórico da
// primeira, ela usa este mesmo.
//
// O STATUS VEM DO BANCO, não de useState. É o que faz o "enviado" continuar
// verdadeiro depois de um F5, em outra aba ou em outra máquina — e o que
// impede o card duplicado que o Fast vinha criando em silêncio.
// ============================================================================

interface Props {
    /** 'FAST_DELIVERY' ou 'DEMAIS_PLANTAS'. */
    operacao: string;
    marginThreshold: number;
    /**
     * Muda de valor para forçar releitura. Serve para a prévia avisar que
     * acabou de enviar uma carga e o histórico precisa refletir isso.
     */
    recarregarEm?: number;
    /** Master pode liberar uma reserva de envio presa. */
    ehMaster?: boolean;
}

type QuemEnviou = Awaited<ReturnType<typeof quemEnviou>>;

const brl = (v: number | null) =>
    v === null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const dataCurta = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isFinite(d.getTime())
        ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '—';
};

const CORES = {
    verde: 'text-emerald-600',
    ambar: 'text-amber-600',
    vermelho: 'text-red-600',
    neutro: 'text-[#9ca3af]',
} as const;

const HistoricoSuzano: React.FC<Props> = ({ operacao, marginThreshold, recarregarEm, ehMaster }) => {
    const [historico, setHistorico] = useState<CotacaoHistorico[] | null>(null);
    const [carregando, setCarregando] = useState(false);
    const [erro, setErro] = useState<string | null>(null);
    /** Quem enviou e reservas ativas (colunas da migration; vazio antes dela). */
    const [quem, setQuem] = useState<QuemEnviou>(new Map());
    const [veiculo, setVeiculo] = useState('');
    const [ordem, setOrdem] = useState<OrdemCargas>('padrao');
    const [linhaDoTempo, setLinhaDoTempo] = useState<string | null>(null);

    const recarregar = async () => {
        setCarregando(true); setErro(null);
        try {
            const lista = await carregarHistoricoFastDelivery(operacao);
            setHistorico(lista);
            setQuem(await quemEnviou(lista.map(c => c.id)));
        } catch (e) {
            setErro((e as Error).message);
        } finally {
            setCarregando(false);
        }
    };

    useEffect(() => { void recarregar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [operacao, recarregarEm]);

    // Envio pela MESMA função com reserva atômica (services/envioReserva.ts),
    // e a lista RELIDA do banco depois de cada ação.
    const envio = useEnvioCargas(recarregar);

    const visiveis = useMemo(() => filtrarOrdenarCargas(historico ?? [], {
        veiculo: c => c.tipoVeiculo, margem: c => c.margemPercent, destino: c => c.destino,
    }, veiculo, ordem), [historico, veiculo, ordem]);
    const pendentesVisiveis = visiveis.filter(c => !c.pipefySentAt || !c.ramperSentAt);

    const renderEnvio = (c: CotacaoHistorico, alvo: AlvoEnvio) => {
        const q = quem.get(c.id);
        return (
            <SeloEnvio
                alvo={alvo}
                enviadoEm={alvo === 'pipefy' ? c.pipefySentAt : c.ramperSentAt}
                enviadoPor={alvo === 'pipefy' ? q?.pipefy : q?.ramper}
                link={alvo === 'pipefy' ? (c.pipefyCardUrl || (c.pipefyCardId ? `https://app.pipefy.com/open-cards/${c.pipefyCardId}` : null)) : null}
                reservadoEm={alvo === 'pipefy' ? q?.pipefyReservadoEm : q?.ramperReservadoEm}
                ocupado={envio.ocupado(c, alvo)}
                erro={envio.erroDe(c, alvo)}
                aviso={envio.avisoDe(c, alvo)}
                onEnviar={() => envio.enviar(c, alvo)}
                onLiberar={ehMaster ? () => envio.liberar(c, alvo) : undefined}
            />
        );
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-normal text-[#6b7280]">
                    {historico
                        ? `${historico.length} carga(s) já lançada(s)${historico.length === LIMITE_HISTORICO ? ' (as mais recentes)' : ''}`
                        : 'Cargas já lançadas.'}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                <FiltroCargas
                    veiculos={veiculosPresentes(historico ?? [], c => c.tipoVeiculo)}
                    veiculo={veiculo} ordem={ordem} onVeiculo={setVeiculo} onOrdem={setOrdem}
                />
                <BarraLancarPendentes pendentes={pendentesVisiveis.length} lote={envio.lote}
                    onLancar={() => envio.lancar(pendentesVisiveis)} onFecharResumo={envio.fecharResumo} />
                <button type="button" onClick={recarregar} disabled={carregando}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#6b7280] bg-white border border-[#e5e7eb] hover:bg-[#f9fafb] disabled:text-[#9ca3af] transition-colors">
                    {carregando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />}
                    {carregando ? 'Carregando…' : 'Atualizar'}
                </button>
                </div>
            </div>

            {erro && (
                <div className="bg-red-50 border border-red-300 text-red-900 px-6 py-3 rounded-xl flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-red-600" strokeWidth={1.75} />
                    <p className="text-sm font-medium">{erro}</p>
                </div>
            )}

            {historico && !historico.length && !carregando && (
                <div className="bg-white border border-[#e5e7eb] rounded-xl px-6 py-8 text-center">
                    <p className="text-sm font-medium text-[#6b7280]">Nenhuma carga lançada ainda nesta operação.</p>
                    <p className="text-xs font-normal text-[#9ca3af] mt-1">
                        As cargas aparecem aqui depois de criadas na aba Prévia.
                    </p>
                </div>
            )}

            {!!historico?.length && (
                <div className="bg-white border border-[#e5e7eb] rounded-xl overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full">
                            <thead className="bg-[#f9fafb] text-[10px] uppercase text-[#6b7280]">
                                <tr>
                                    <th className="px-3 py-2 text-left font-medium">Criada</th>
                                    <th className="px-3 py-2 text-left font-medium">DT / proposta</th>
                                    <th className="px-3 py-2 text-left font-medium">Origem → destino</th>
                                    <th className="px-3 py-2 text-left font-medium">Veículo</th>
                                    <th className="px-3 py-2 text-right font-medium">Recebido</th>
                                    <th className="px-3 py-2 text-right font-medium">A pagar</th>
                                    <th className="px-3 py-2 text-right font-medium">Margem</th>
                                    <th className="px-3 py-2 text-left font-medium">Pipefy</th>
                                    <th className="px-3 py-2 text-left font-medium">Ramper</th>
                                    <th className="px-3 py-2 text-left font-medium">Histórico</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[#f3f4f6]">
                                {visiveis.map(c => (
                                    <React.Fragment key={c.id}>
                                    <tr className="hover:bg-[#f9fafb]">
                                        <td className="px-3 py-2 text-xs whitespace-nowrap">
                                            {/* 0 = data desconhecida: cargas criadas antes de o insert
                                                gravar created_at, e cujo id também não carrega o
                                                instante. "—" é melhor do que mostrar 1970. */}
                                            {c.criadaEm ? dataCurta(new Date(c.criadaEm).toISOString()) : '—'}
                                        </td>
                                        <td className="px-3 py-2 font-mono text-xs">
                                            {c.dt || '—'}
                                            <span className="block text-[10px] text-[#9ca3af]">{c.proposta}</span>
                                        </td>
                                        <td className="px-3 py-2 text-xs">
                                            {c.destino || '—'}
                                            <span className="block text-[10px] text-[#9ca3af]">{c.cliente}</span>
                                        </td>
                                        <td className="px-3 py-2 text-xs">
                                            {c.tipoVeiculo ?? '—'}
                                            {c.carroceria && <span className="text-[#6b7280]"> · {c.carroceria}</span>}
                                        </td>
                                        <td className="px-3 py-2 text-xs text-right font-medium">{brl(c.valorRecebido)}</td>
                                        <td className="px-3 py-2 text-xs text-right font-medium">{brl(c.valorAPagar)}</td>
                                        <td className={`px-3 py-2 text-xs text-right font-semibold ${CORES[corDaMargem(c.margemPercent, marginThreshold)]}`}>
                                            {brl(c.margem)}
                                            <span className="block text-[10px] font-medium">
                                                {c.margemPercent === null ? '' : `${c.margemPercent.toFixed(1)}%`}
                                            </span>
                                        </td>
                                        <td className="px-3 py-2 text-xs">{renderEnvio(c, 'pipefy')}</td>
                                        <td className="px-3 py-2 text-xs">{renderEnvio(c, 'ramper')}</td>
                                        <td className="px-3 py-2 text-xs">
                                            <button type="button" onClick={() => setLinhaDoTempo(v => (v === c.id ? null : c.id))}
                                                className="flex items-center gap-1 text-[10px] font-semibold text-[#1d6fb8] hover:underline">
                                                <Clock className="w-3 h-3" strokeWidth={1.75} /> {linhaDoTempo === c.id ? 'fechar' : 'ver'}
                                            </button>
                                        </td>
                                    </tr>
                                    {linhaDoTempo === c.id && (
                                        <tr className="bg-[#f9fafb]">
                                            <td colSpan={10} className="px-6 py-4"><LinhaDoTempoCotacao cotacaoId={c.id} /></td>
                                        </tr>
                                    )}
                                    </React.Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {!!historico?.length && (
                <p className="text-[11px] font-normal text-[#9ca3af] flex items-start gap-2">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.75} />
                    O histórico só lista e reenvia — não cria cotação nem recalcula valor.
                    O status de envio vem do banco: se disser “enviado”, há card lá, e clicar
                    de novo não cria outro. A margem usa o mesmo limiar da cotação ({marginThreshold}%).
                </p>
            )}
        </div>
    );
};

export default HistoricoSuzano;

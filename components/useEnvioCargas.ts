import { useState } from 'react';
import { CotacaoHistorico, enviarCargaAoPipefy, enviarCargaAoRamper } from '../services/fastDelivery';
import { lancarPendentes, liberarReservaEnvio, type ResumoLote } from '../services/envioReserva';
import type { AlvoEnvio } from './SeloEnvio';

// Estado de envio de uma lista de cargas (prévia ou histórico) e as ações:
// enviar uma, lançar as pendentes, liberar reserva (master). Todas passam pela
// MESMA função de envio, com a reserva atômica. Depois de cada ação a lista é
// RELIDA do banco (`recarregar`): o selo mostra o que o banco diz, não um palpite.

export function useEnvioCargas(recarregar: () => Promise<void>) {
    const [enviando, setEnviando] = useState<Record<string, boolean>>({});
    const [erro, setErro] = useState<Record<string, string>>({});
    const [aviso, setAviso] = useState<Record<string, string>>({});
    const [lote, setLote] = useState<{ rodando: boolean; feitos: number; total: number; resumo: ResumoLote | null }>({ rodando: false, feitos: 0, total: 0, resumo: null });

    const chave = (c: CotacaoHistorico, alvo: AlvoEnvio) => `${c.id}:${alvo}`;

    const enviarUma = (c: CotacaoHistorico, alvo: AlvoEnvio) => (alvo === 'pipefy' ? enviarCargaAoPipefy(c) : enviarCargaAoRamper(c));

    const enviar = async (c: CotacaoHistorico, alvo: AlvoEnvio) => {
        const k = chave(c, alvo);
        if (enviando[k] || lote.rodando) return;
        setEnviando(p => ({ ...p, [k]: true }));
        setErro(p => { const q = { ...p }; delete q[k]; return q; });
        try {
            const r = await enviarUma(c, alvo);
            if (r.jaEnviado) setAviso(p => ({ ...p, [k]: 'Já estava enviada — nada foi mandado de novo.' }));
            else if (r.erro) setErro(p => ({ ...p, [k]: r.erro! }));
            else if (r.aviso) setAviso(p => ({ ...p, [k]: r.aviso! }));
        } catch (e) {
            setErro(p => ({ ...p, [k]: (e as Error).message }));
        } finally {
            setEnviando(p => ({ ...p, [k]: false }));
            await recarregar();
        }
    };

    const lancar = async (cargas: CotacaoHistorico[]) => {
        if (lote.rodando) return;
        const porId = new Map(cargas.map(c => [c.id, c]));
        setLote({ rodando: true, feitos: 0, total: 0, resumo: null });
        try {
            const resumo = await lancarPendentes(
                [...porId.values()].map(c => ({ id: c.id, pipefyEnviado: !!c.pipefySentAt, ramperEnviado: !!c.ramperSentAt })),
                (id, destino) => enviarUma(porId.get(id)!, destino),
                (feitos, total) => setLote(l => ({ ...l, feitos, total })),
            );
            for (const e of resumo.erros) setErro(p => ({ ...p, [`${e.id}:${e.destino}`]: e.erro }));
            setLote({ rodando: false, feitos: 0, total: 0, resumo });
        } catch (e) {
            setLote({ rodando: false, feitos: 0, total: 0, resumo: { enviadas: 0, jaEstavam: 0, erros: [{ id: '-', destino: 'pipefy', erro: (e as Error).message }] } });
        } finally {
            await recarregar();
        }
    };

    const liberar = async (c: CotacaoHistorico, alvo: AlvoEnvio) => {
        const ok = await liberarReservaEnvio(c.id, alvo);
        if (!ok) setErro(p => ({ ...p, [chave(c, alvo)]: 'Não consegui liberar (só master, e só envio ainda não registrado).' }));
        await recarregar();
    };

    return {
        enviar, lancar, liberar,
        ocupado: (c: CotacaoHistorico, alvo: AlvoEnvio) => !!enviando[chave(c, alvo)] || lote.rodando,
        erroDe: (c: CotacaoHistorico, alvo: AlvoEnvio) => erro[chave(c, alvo)],
        avisoDe: (c: CotacaoHistorico, alvo: AlvoEnvio) => aviso[chave(c, alvo)],
        lote,
        fecharResumo: () => setLote(l => ({ ...l, resumo: null })),
    };
}

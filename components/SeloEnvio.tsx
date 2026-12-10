import React from 'react';

// ============================================================================
// SELO DE ENVIO (Pipefy / Ramper) de UMA carga — compartilhado pela prévia do
// FAST (SP, Cariacica) e pelo histórico (FAST, Cariacica, Demais Plantas).
//
// Só desenha. Quem envia é o useEnvioCargas, pela função com reserva atômica.
// Enviado = selo verde, sem botão: não existe caminho para reenviar daqui.
// ============================================================================

export type AlvoEnvio = 'pipefy' | 'ramper';

interface Props {
    alvo: AlvoEnvio;
    enviadoEm: string | null;
    enviadoPor?: string | null;
    link?: string | null;
    /** Reserva ativa (envio em andamento em outra aba/usuário/lote). */
    reservadoEm?: string | null;
    ocupado?: boolean;
    erro?: string;
    aviso?: string;
    onEnviar: () => void;
    /** Só master: solta uma reserva presa. */
    onLiberar?: () => void;
}

const NOME: Record<AlvoEnvio, string> = { pipefy: 'Pipefy', ramper: 'Ramper' };
const RESERVA_MS = 5 * 60 * 1000;

const dataCurta = (iso: string | null | undefined) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isFinite(d.getTime())
        ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
        : '—';
};

const SeloEnvio: React.FC<Props> = ({ alvo, enviadoEm, enviadoPor, link, reservadoEm, ocupado, erro, aviso, onEnviar, onLiberar }) => {
    if (enviadoEm) {
        return (
            <div className="flex flex-col items-start gap-0.5">
                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">✓ {NOME[alvo]} enviado</span>
                <span className="text-[10px] text-[#6b7280]">{dataCurta(enviadoEm)}{enviadoPor ? ` · ${enviadoPor}` : ''}</span>
                {aviso && <span className="text-[10px] font-medium text-amber-700 max-w-[180px] block">{aviso}</span>}
                {link && (
                    <a href={link} target="_blank" rel="noopener noreferrer" className="text-[10px] font-semibold text-[#1d6fb8] hover:underline">abrir card</a>
                )}
            </div>
        );
    }
    // Pipefy: a reserva expira em 5 min. Ramper: não expira (só o master libera).
    const reservaAtiva = !!reservadoEm && (alvo === 'ramper' || Date.now() - new Date(reservadoEm).getTime() < RESERVA_MS);
    return (
        <div className="flex flex-col items-start gap-0.5">
            <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                {reservaAtiva ? (alvo === 'ramper' ? '🔒 Ramper travado — master confere e libera' : `⏳ ${NOME[alvo]} em andamento`) : `${NOME[alvo]} pendente`}
            </span>
            <button type="button" disabled={ocupado || reservaAtiva} onClick={onEnviar}
                className="text-[10px] font-semibold text-white bg-[#1d6fb8] hover:bg-[#175a94] disabled:bg-[#e5e7eb] disabled:text-[#9ca3af] px-2 py-1 rounded transition-colors">
                {ocupado ? 'enviando…' : `Enviar ao ${NOME[alvo]}`}
            </button>
            {reservaAtiva && onLiberar && (
                <button type="button" onClick={onLiberar} className="text-[10px] font-semibold text-red-600 hover:underline"
                    title="Use só depois de conferir no destino que o card NÃO foi criado">
                    liberar envio travado
                </button>
            )}
            {erro && <span className="text-[10px] font-medium text-red-600 max-w-[200px] block">{erro}</span>}
        </div>
    );
};

export default SeloEnvio;

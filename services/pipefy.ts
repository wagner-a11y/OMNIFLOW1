import { supabase } from './supabase';

// Cria o card de operação no Pipefy (server-side, lê o secret). Surface do erro real do corpo
// da Edge Function (invoke devolve só "non-2xx status code"). dryRun=true valida o mapeamento
// sem criar card. NÃO toca no Ramper.
export interface PipefyCardPayload {
    rota: string;
    receita: number;
    freteTerceiro: number;
    valorCarga: number;
    peso?: number;
    veiculo?: string;
    mercadoria?: string;
    implemento?: string;
    dataColeta?: string;
    dataEntrega?: string;
    dataFechamento?: string;
    localColeta?: string;
    localEntrega?: string;
    observacoes?: string;
    referencia?: string;
    /**
     * Numero de REMESSA da Suzano -> campo "Remessa" do card (short_text,
     * pesquisavel na busca do Pipefy). Separado do `referencia`, que leva a DT
     * SAP para "Solicitacao (STE, Coleta, etc)". Vazio = campo omitido.
     */
    remessa?: string;
    outrasNecessidades?: string;
    cliente?: string;          // nome (vai no título/resumo)
    clienteId?: string;        // id do registro da tabela Clientes (vínculo da conexão); vazio = sem vínculo
    solicitante?: string;
    solicitanteId?: string;    // id do registro da tabela Solicitantes
    mercadoriaNovaUsada?: string;       // select Nova/Usada
    outrasNecessidadesSelect?: string;  // select Compulog/Comprovei
    necessidadeGR?: string[];           // checklist (lista dos marcados)
    titulo?: string;
    dryRun?: boolean;
    /**
     * Qual operação está mandando ('FAST_DELIVERY', 'DEMAIS_PLANTAS'…).
     *
     * A Edge Function usa isto para escolher o Pipe e a fase de destino. NÃO se
     * manda pipe_id daqui de propósito: se o destino viesse do front, um engano
     * mandaria carga para um Pipe qualquer e o card nasceria fora do fluxo sem
     * ninguém notar. O servidor decide; aqui só se diz quem está falando.
     *
     * Ausente = Pipe de sempre, que é o caso da cotação normal.
     */
    operacao?: string;
}

// Busca read-only nas tabelas do Pipefy pro autocomplete. Fail-soft: erro/rede -> lista vazia,
// nunca lança (não pode travar a cotação). O token fica só no servidor.
export const searchPipefyRecords = async (
    tipo: 'cliente' | 'solicitante', q: string
): Promise<{ id: string; title: string }[]> => {
    try {
        const { data, error } = await supabase.functions.invoke('pipefy-create-card', { body: { action: 'search', tipo, q } });
        if (error || !data?.ok || !Array.isArray(data.results)) return [];
        return data.results;
    } catch {
        return [];
    }
};

export interface PipefyBoardCard {
    id: string;
    cliente: string;
    rota: string;
    referencia: string;
    coleta: string;       // "DD/MM/YYYY HH:mm" (formato do Pipefy)
    faseId: string;
    faseNome: string;
    desde: string | null; // ISO (quando entrou na fase atual)
}

// Painel de acompanhamento (read-only). Fail-soft: erro/rede -> null (a tela mantém o último estado).
export const getPipefyBoard = async (): Promise<PipefyBoardCard[] | null> => {
    try {
        const { data, error } = await supabase.functions.invoke('pipefy-create-card', { body: { action: 'board' } });
        if (error || !data?.ok || !Array.isArray(data.cards)) return null;
        return data.cards as PipefyBoardCard[];
    } catch {
        return null;
    }
};

export const createPipefyCard = async (
    payload: PipefyCardPayload
): Promise<{ ok?: boolean; cardId?: string; cardUrl?: string; title?: string; dryRun?: boolean; fields_attributes?: any[]; error?: string; status?: number }> => {
    try {
        const { data, error } = await supabase.functions.invoke('pipefy-create-card', { body: payload });
        if (error) {
            let msg = error.message;
            try { const b = await (error as any).context?.json?.(); if (b?.error) msg = b.error; } catch { /* noop */ }
            // Status HTTP da Edge: é o que diz se a falha foi LIMPA (4xx, nada
            // criado) ou ambígua (5xx/sem resposta). A reserva de envio usa isto.
            const status = (error as { context?: { status?: number } }).context?.status;
            return { error: msg, status };
        }
        if (data?.error) return { error: data.error };
        return data;
    } catch (e: any) {
        return { error: e?.message || 'Falha ao criar card no Pipefy.' };
    }
};

import { supabase } from './supabase';

// Cria um card (oportunidade) no Ramper Pipeline via Edge Function. O token nunca trafega no frontend.
export const createRamperCard = async (payload: {
    title: string;
    value?: number;
    basePrice?: number;
    organizationName?: string;
    personName?: string;
    stageId?: string | number;
    stageName?: string;
    // Campos personalizados da Oportunidade + data do card (chaves resolvidas na Edge Function).
    solicitante?: string;
    tipoDeVeiculo?: string;
    documento?: string;
    valorCarga?: number;
    closeIn?: string; // AAAA-MM-DD (data de criação da cotação)
    responsavelEmail?: string; // e-mail do criador do frete (casa com user_id do Ramper na Edge Function)
    // Relatório do frete (utils/relatorioFrete.ts). A Edge soma ao history ("Notas").
    nota?: string;
}) => {
    try {
        const { data, error } = await supabase.functions.invoke('create-ramper-card', { body: payload });
        if (error) {
            // supabase.functions.invoke devolve só "non-2xx status code"; lê o erro real do corpo.
            let msg = error.message;
            try { const b = await (error as any).context?.json?.(); if (b?.error) msg = b.error; } catch { /* noop */ }
            // Status HTTP da Edge: é o que diz se a falha foi LIMPA (4xx, nada
            // criado) ou ambígua (5xx/sem resposta). A reserva de envio usa isto.
            const status = (error as { context?: { status?: number } }).context?.status;
            return { error: msg, status };
        }
        if (data?.error) return { error: data.error };
        return data;
    } catch (error: any) {
        return { error: error?.message || 'Erro ao chamar a integração Ramper.' };
    }
};

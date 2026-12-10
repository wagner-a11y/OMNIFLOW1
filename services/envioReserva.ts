// ============================================================================
// ENVIO COM RESERVA ATÔMICA (Pipefy / Ramper)
//
// Card duplicado no Pipefy é o pior resultado possível. A trava antiga era
// "consulta, depois envia": dois cliques, duas abas ou o lote junto com um
// clique manual passavam os dois pela consulta. Agora:
//
//   1. RESERVA no banco (RPC reservar_envio): um UPDATE condicional único, com
//      hora do servidor. Só UM chamador consegue. Os outros recebem
//      'ja_enviado' (não manda, avisa) ou 'em_andamento' (não manda, avisa).
//   2. Só quem reservou chama a Edge.
//   3. Resultado:
//        sucesso       -> grava sent_at + sent_by e solta a reserva;
//        erro LIMPO    -> (a Edge recusou, nada foi criado) solta a reserva na
//                         hora: pode reenviar já;
//        erro AMBÍGUO  -> (timeout, 5xx, sem resposta: PODE ter criado) mantém
//                         a reserva. Pipefy: expira em 5 min. Ramper: NÃO
//                         expira — só o master libera, depois de conferir.
//
// A lógica (enviarComReserva) recebe o acesso ao banco por parâmetro: o teste
// usa uma porta em memória e prova que, com duas chamadas simultâneas, a Edge
// é chamada UMA vez. Em produção a porta é o Supabase.
// ============================================================================
import { supabase } from './supabase';

export type DestinoEnvio = 'pipefy' | 'ramper';
export type EstadoReserva = 'reservado' | 'ja_enviado' | 'em_andamento' | 'nao_encontrada';

export interface ResultadoEnvioReserva {
    ok?: true;
    /** Já estava enviada no banco — nada foi mandado de novo. */
    jaEnviado?: true;
    /** Outro envio desta carga está em andamento (outra aba, outro usuário, o lote). */
    emAndamento?: true;
    erro?: string;
    aviso?: string;
}

/** O que a chamada à Edge devolveu, já traduzido. */
export type ResultadoChamada =
    | { ok: true; campos: Record<string, unknown>; aviso?: string }
    | { ok: false; erro: string; limpo: boolean };

/** Acesso ao banco. Produção = Supabase; teste = memória. */
export interface PortaReserva {
    reservar(id: string, destino: DestinoEnvio): Promise<EstadoReserva | { erro: string }>;
    liberar(id: string, destino: DestinoEnvio): Promise<boolean>;
    /** Grava o sucesso (campos + sent_at + sent_by) e solta a reserva. Devolve erro ou null. */
    concluir(id: string, destino: DestinoEnvio, campos: Record<string, unknown>): Promise<string | null>;
    /** Evento na trilha (best-effort: nunca derruba o envio). */
    registrarEvento?(id: string, destino: DestinoEnvio, referencia: string | null): Promise<void>;
}

const NOME: Record<DestinoEnvio, string> = { pipefy: 'Pipefy', ramper: 'Ramper' };

/**
 * A falha foi LIMPA (nada foi criado do outro lado)?
 *
 * Conservador de propósito: na dúvida, é AMBÍGUA — segurar a reserva por 5
 * minutos custa uma espera; soltar cedo demais pode custar um card duplicado.
 *   Pipefy: a Edge só responde 4xx em validação ANTES do createCard (token,
 *           corpo, pipe, campos obrigatórios). 5xx inclui falha no próprio
 *           createCard, que pode ter criado o card.
 *   Ramper: a Edge responde 500 para tudo; limpo só quando o próprio Ramper
 *           recusou a oportunidade com 4xx ("Ramper /opportunities 4xx").
 */
export function falhaLimpa(destino: DestinoEnvio, status: number | undefined, mensagem: string): boolean {
    if (destino === 'pipefy') return status !== undefined && status >= 400 && status < 500;
    return /Ramper \/opportunities 4\d\d/.test(mensagem) || (status !== undefined && status >= 400 && status < 500);
}

/** Envia UMA carga a UM destino, com reserva. Nunca chama a Edge sem reservar. */
export async function enviarComReserva(
    id: string,
    destino: DestinoEnvio,
    chamar: () => Promise<ResultadoChamada>,
    porta: PortaReserva = portaSupabase,
): Promise<ResultadoEnvioReserva> {
    const reserva = await porta.reservar(id, destino);
    if (typeof reserva !== 'string') return { erro: reserva.erro };
    if (reserva === 'ja_enviado') return { ok: true, jaEnviado: true };
    if (reserva === 'nao_encontrada') return { erro: 'Cotação não encontrada — recarregue a lista.' };
    if (reserva === 'em_andamento') {
        return {
            emAndamento: true,
            erro: destino === 'ramper'
                ? 'Envio desta carga ao Ramper em andamento ou travado. Nada foi mandado. Se travou, só o master libera, depois de conferir no Ramper.'
                : 'Já existe um envio desta carga ao Pipefy em andamento (outra aba, outro usuário ou o lote). Nada foi mandado. Se travou, a reserva expira em 5 min ou o master libera.',
        };
    }

    let r: ResultadoChamada;
    try {
        r = await chamar();
    } catch (e) {
        // Exceção = sem resposta confiável: ambíguo, mantém a reserva.
        r = { ok: false, erro: (e as Error).message || 'Falha sem resposta.', limpo: false };
    }

    if (!r.ok) {
        if (r.limpo) {
            await porta.liberar(id, destino);
            return { erro: `${NOME[destino]} recusou: ${r.erro}. Nada foi criado — pode corrigir e reenviar.` };
        }
        return {
            erro: destino === 'ramper'
                // Ramper: a reserva NÃO expira (ver migrations_envio_reserva.sql).
                ? `Sem confirmação do Ramper (${r.erro}). A oportunidade PODE ter sido criada. O envio fica TRAVADO até o master conferir no Ramper e clicar "liberar envio travado".`
                : `Sem confirmação do Pipefy (${r.erro}). O card PODE ter sido criado: confira lá antes de reenviar. O envio fica travado por 5 min; o master pode liberar.`,
        };
    }

    const falhaGravar = await porta.concluir(id, destino, r.campos);
    if (falhaGravar) {
        // O card existe. A reserva continua (não foi solta): ninguém reenvia
        // nos próximos 5 min. O aviso diz a verdade para ninguém clicar de novo.
        return { erro: `Card criado no ${NOME[destino]}, mas não consegui registrar o envio: ${falhaGravar}. NÃO mande de novo — avise o master.` };
    }
    if (porta.registrarEvento) {
        const ref = (r.campos.pipefy_card_id ?? r.campos.ramper_opportunity_id ?? null) as string | null;
        await porta.registrarEvento(id, destino, ref).catch(() => undefined);
    }
    return { ok: true, aviso: r.aviso };
}

// ----------------------------------------------------------------------------
// Porta de produção (Supabase). As funções SQL estão em migrations_envio_reserva.sql.
// ----------------------------------------------------------------------------

const ESTADOS: ReadonlySet<string> = new Set(['reservado', 'ja_enviado', 'em_andamento', 'nao_encontrada']);

async function usuarioAtual(): Promise<{ id: string | null; nome: string | null }> {
    const { data } = await supabase.auth.getSession();
    const id = data.session?.user.id ?? null;
    if (!id) return { id: null, nome: null };
    const { data: p } = await supabase.from('profiles').select('name').eq('id', id).maybeSingle();
    return { id, nome: p?.name ? String(p.name) : (data.session?.user.email ?? null) };
}

export const portaSupabase: PortaReserva = {
    async reservar(id, destino) {
        const { data, error } = await supabase.rpc('reservar_envio', { p_id: id, p_destino: destino });
        if (error) return { erro: `Não consegui reservar o envio (${error.message}). Nada foi mandado.` };
        const estado = String(data);
        return ESTADOS.has(estado) ? (estado as EstadoReserva) : { erro: `Resposta inesperada da reserva: ${estado}` };
    },
    async liberar(id, destino) {
        const { data, error } = await supabase.rpc('liberar_envio', { p_id: id, p_destino: destino });
        return !error && data === true;
    },
    async concluir(id, destino, campos) {
        const { id: uid } = await usuarioAtual();
        const agora = new Date().toISOString();
        const extra = destino === 'pipefy'
            ? { pipefy_sent_at: agora, pipefy_sent_by: uid, pipefy_envio_reservado_em: null, pipefy_envio_reservado_por: null }
            : { ramper_sent_at: agora, ramper_sent_by: uid, ramper_envio_reservado_em: null, ramper_envio_reservado_por: null };
        const { error } = await supabase.from('freight_calculations').update({ ...campos, ...extra }).eq('id', id);
        return error ? error.message : null;
    },
    async registrarEvento(id, destino, referencia) {
        const { id: uid, nome } = await usuarioAtual();
        if (!uid) return;
        const { data: c } = await supabase.from('freight_calculations').select('proposal_number, status').eq('id', id).maybeSingle();
        await supabase.from('cotacao_alteracao').insert([{
            cotacao_id: id,
            proposta_numero: c?.proposal_number ?? null,
            alterado_por: uid,
            alterado_por_nome: nome,
            status_no_momento: c?.status ?? null,
            mudancas: [{ campo: `envio_${destino}`, label: `Enviado ao ${NOME[destino]}`, de: null, para: referencia }],
        }]);
    },
};

/** Master: solta à força uma reserva presa (caso ambíguo já conferido no destino). */
export async function liberarReservaEnvio(id: string, destino: DestinoEnvio): Promise<boolean> {
    return portaSupabase.liberar(id, destino);
}

// ----------------------------------------------------------------------------
// LANÇAR PENDENTES (em massa)
// Uma carga por vez, um destino por vez, pela MESMA função de envio (com a
// reserva). Pula o que a lista já sabe que saiu; o que a lista acha pendente
// mas o banco diz que saiu volta como "já estava" — nunca reenvia.
// ----------------------------------------------------------------------------

export interface CargaParaLote {
    id: string;
    pipefyEnviado: boolean;
    ramperEnviado: boolean;
}

export interface ResumoLote {
    enviadas: number;
    jaEstavam: number;
    erros: Array<{ id: string; destino: DestinoEnvio; erro: string }>;
}

export async function lancarPendentes(
    cargas: CargaParaLote[],
    enviar: (id: string, destino: DestinoEnvio) => Promise<ResultadoEnvioReserva>,
    aoAvancar?: (feitos: number, total: number) => void,
): Promise<ResumoLote> {
    const tarefas: Array<{ id: string; destino: DestinoEnvio }> = [];
    let jaEstavam = 0;
    for (const c of cargas) {
        if (c.pipefyEnviado) jaEstavam++; else tarefas.push({ id: c.id, destino: 'pipefy' });
        if (c.ramperEnviado) jaEstavam++; else tarefas.push({ id: c.id, destino: 'ramper' });
    }
    const resumo: ResumoLote = { enviadas: 0, jaEstavam, erros: [] };
    let feitos = 0;
    for (const t of tarefas) {
        const r = await enviar(t.id, t.destino);
        if (r.jaEnviado) resumo.jaEstavam++;
        else if (r.ok) resumo.enviadas++;
        else resumo.erros.push({ id: t.id, destino: t.destino, erro: r.erro ?? 'erro desconhecido' });
        aoAvancar?.(++feitos, tarefas.length);
    }
    return resumo;
}

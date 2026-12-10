// ============================================================================
// LINHA DO TEMPO DA COTAÇÃO — as AÇÕES, visíveis a todos.
//
// Dois níveis, como combinado:
//   * Linha do tempo (todos): quem deu entrada / criou, quem editou e quando,
//     quem enviou ao Pipefy e ao Ramper. Sai das colunas da própria cotação e
//     da RPC linha_do_tempo_cotacao, que devolve SÓ quem/quando das edições.
//   * Trilha campo a campo (cotacao_alteracao): continua SÓ master, intocada.
//
// Tolerante: antes da migration (colunas sent_by e a RPC ainda não existem),
// a linha do tempo sai com o que houver — criação, última edição e datas de
// envio — em vez de quebrar a tela.
// ============================================================================
import { supabase } from './supabase';

export type TipoEvento = 'entrada' | 'edicao' | 'envio_pipefy' | 'envio_ramper';

export interface EventoLinhaDoTempo {
    tipo: TipoEvento;
    rotulo: string;
    por: string | null;
    /** ISO. null = data desconhecida (cotação antiga). */
    em: string | null;
}

export interface DadosLinhaDoTempo {
    criadaEm: number | null;          // created_at (epoch ms)
    criadaPor: string | null;         // created_by_name
    operacao: string | null;
    atualizadaEm: string | null;      // updated_at
    atualizadaPor: string | null;     // updated_by_name
    pipefySentAt: string | null;
    pipefySentPor: string | null;
    ramperSentAt: string | null;
    ramperSentPor: string | null;
    /** Da RPC (todas as edições e os envios registrados na trilha). null = RPC indisponível. */
    trilha: Array<{ evento: string; porNome: string | null; em: string }> | null;
}

const ROTULO: Record<TipoEvento, string> = {
    entrada: 'Deu entrada / criou',
    edicao: 'Editou',
    envio_pipefy: 'Enviou ao Pipefy',
    envio_ramper: 'Enviou ao Ramper',
};

/** Monta a linha do tempo em ordem cronológica, sem duplicar eventos. PURO. */
export function montarLinhaDoTempo(d: DadosLinhaDoTempo): EventoLinhaDoTempo[] {
    const ev: EventoLinhaDoTempo[] = [];
    const entrada = d.operacao ? 'Deu entrada (importou a planilha)' : 'Criou a cotação';
    ev.push({
        tipo: 'entrada', rotulo: entrada, por: d.criadaPor,
        em: d.criadaEm ? new Date(d.criadaEm).toISOString() : null,
    });

    if (d.trilha) {
        // A trilha tem TODAS as edições; os envios gravados por ela também.
        for (const t of d.trilha) {
            const tipo: TipoEvento = t.evento === 'envio_pipefy' || t.evento === 'envio_ramper' ? t.evento : 'edicao';
            ev.push({ tipo, rotulo: ROTULO[tipo], por: t.porNome, em: t.em });
        }
    } else if (d.atualizadaEm && d.atualizadaPor) {
        // Sem a RPC: só a última edição conhecida pela própria cotação.
        ev.push({ tipo: 'edicao', rotulo: 'Editou (última edição)', por: d.atualizadaPor, em: d.atualizadaEm });
    }

    // Envios pelas colunas da cotação: valem também para envios ANTERIORES à
    // trilha de envio. Só entram se a trilha não trouxe o mesmo envio.
    const temNaTrilha = (t: TipoEvento) => ev.some(e => e.tipo === t);
    if (d.pipefySentAt && !temNaTrilha('envio_pipefy')) {
        ev.push({ tipo: 'envio_pipefy', rotulo: ROTULO.envio_pipefy, por: d.pipefySentPor, em: d.pipefySentAt });
    }
    if (d.ramperSentAt && !temNaTrilha('envio_ramper')) {
        ev.push({ tipo: 'envio_ramper', rotulo: ROTULO.envio_ramper, por: d.ramperSentPor, em: d.ramperSentAt });
    }

    const t = (e: EventoLinhaDoTempo) => (e.em ? new Date(e.em).getTime() : 0);
    return ev.sort((a, b) => t(a) - t(b));
}

const texto = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));

/** Nomes por id (profiles é legível por autenticados). */
async function nomesPorId(ids: Array<string | null>): Promise<Map<string, string>> {
    const unicos = [...new Set(ids.filter((x): x is string => !!x))];
    const mapa = new Map<string, string>();
    if (!unicos.length) return mapa;
    const { data } = await supabase.from('profiles').select('id, name').in('id', unicos);
    for (const p of data ?? []) mapa.set(String(p.id), String(p.name ?? ''));
    return mapa;
}

export async function carregarLinhaDoTempo(cotacaoId: string): Promise<EventoLinhaDoTempo[]> {
    const { data: c, error } = await supabase
        .from('freight_calculations')
        .select('created_at, created_by_name, operacao, updated_at, updated_by_name, pipefy_sent_at, ramper_sent_at')
        .eq('id', cotacaoId)
        .maybeSingle();
    if (error) throw new Error(`Não consegui ler a cotação: ${error.message}`);
    if (!c) throw new Error('Cotação não encontrada.');

    // Colunas novas (migration): se ainda não existem, segue sem elas.
    let pipefyPor: string | null = null;
    let ramperPor: string | null = null;
    const quem = await supabase.from('freight_calculations').select('pipefy_sent_by, ramper_sent_by').eq('id', cotacaoId).maybeSingle();
    if (!quem.error && quem.data) {
        const nomes = await nomesPorId([texto(quem.data.pipefy_sent_by), texto(quem.data.ramper_sent_by)]);
        pipefyPor = nomes.get(String(quem.data.pipefy_sent_by)) ?? null;
        ramperPor = nomes.get(String(quem.data.ramper_sent_by)) ?? null;
    }

    const rpc = await supabase.rpc('linha_do_tempo_cotacao', { p_id: cotacaoId });
    const trilha = rpc.error || !Array.isArray(rpc.data)
        ? null
        : (rpc.data as Array<Record<string, unknown>>).map(r => ({
            evento: String(r.evento ?? 'edicao'),
            porNome: texto(r.por_nome),
            em: String(r.em),
        }));

    return montarLinhaDoTempo({
        criadaEm: c.created_at ? Number(c.created_at) : null,
        criadaPor: texto(c.created_by_name),
        operacao: texto(c.operacao),
        atualizadaEm: texto(c.updated_at),
        atualizadaPor: texto(c.updated_by_name),
        pipefySentAt: texto(c.pipefy_sent_at),
        pipefySentPor: pipefyPor,
        ramperSentAt: texto(c.ramper_sent_at),
        ramperSentPor: ramperPor,
        trilha,
    });
}

/** Quem enviou, por cotação (colunas da migration). Mapa vazio se ainda não existem. */
export async function quemEnviou(ids: string[]): Promise<Map<string, { pipefy: string | null; ramper: string | null; pipefyReservadoEm: string | null; ramperReservadoEm: string | null }>> {
    const out = new Map<string, { pipefy: string | null; ramper: string | null; pipefyReservadoEm: string | null; ramperReservadoEm: string | null }>();
    if (!ids.length) return out;
    const { data, error } = await supabase
        .from('freight_calculations')
        .select('id, pipefy_sent_by, ramper_sent_by, pipefy_envio_reservado_em, ramper_envio_reservado_em')
        .in('id', ids);
    if (error || !data) return out;
    const nomes = await nomesPorId(data.flatMap(r => [texto(r.pipefy_sent_by), texto(r.ramper_sent_by)]));
    for (const r of data) {
        out.set(String(r.id), {
            pipefy: r.pipefy_sent_by ? nomes.get(String(r.pipefy_sent_by)) ?? null : null,
            ramper: r.ramper_sent_by ? nomes.get(String(r.ramper_sent_by)) ?? null : null,
            pipefyReservadoEm: texto(r.pipefy_envio_reservado_em),
            ramperReservadoEm: texto(r.ramper_envio_reservado_em),
        });
    }
    return out;
}

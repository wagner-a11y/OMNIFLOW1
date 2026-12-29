// ============================================================================
// CALCULADORA DE ARMAZENAGEM — acesso ao banco (tabela armazenagem_cotacao).
//
// Número AR-AAAA-####, autoria (criado/atualizado por, nomes, datas), versão e
// lixeira são do BANCO (trigger armazenagem_cotacao_antes_gravar): este módulo
// não manda nenhum deles. Editar só o criador ou o master (RLS); DELETE físico
// não existe. A regra de montar/ler o registro mora em utils/armazenagem.ts.
// ============================================================================
import { supabase } from './supabase';
import {
    ehDuplicataRecente, JANELA_DUPLICATA_MS, lerRegistroArmazenagem, montarRegistroArmazenagem,
    type CotacaoArmazenagem,
} from '../utils/armazenagem';

type Registro = ReturnType<typeof montarRegistroArmazenagem>;

/** Histórico: fora da lixeira, as 500 mais recentes (a busca é no navegador). */
export const listarCotacoesArmazenagem = async (): Promise<CotacaoArmazenagem[] | null> => {
    const { data, error } = await supabase
        .from('armazenagem_cotacao')
        .select('*')
        .is('deleted_at', null)
        .order('criado_em', { ascending: false })
        .limit(500);
    if (error) { console.error('armazenagem_cotacao (lista):', error); return null; }
    return ((data ?? []) as Record<string, unknown>[]).map(lerRegistroArmazenagem);
};

export type ResultadoGravacao =
    | { ok: true; cotacao: CotacaoArmazenagem; duplicata?: boolean }
    | { ok: false; erro: string; conflito?: boolean };

/**
 * Anti-duplicata (mesma ideia do frete): a mesma cotação do mesmo autor
 * gravada há poucos segundos não entra de novo — clique duplo, retry de rede.
 * Fail-open: se a checagem falhar, deixa gravar.
 */
const duplicataRecente = async (autorId: string, reg: Registro): Promise<CotacaoArmazenagem | null> => {
    try {
        const desde = new Date(Date.now() - JANELA_DUPLICATA_MS).toISOString();
        const { data, error } = await supabase
            .from('armazenagem_cotacao')
            .select('*')
            .eq('criado_por', autorId)
            .is('deleted_at', null)
            .gte('criado_em', desde)
            .limit(20);
        if (error || !data) return null;
        const hit = (data as Record<string, unknown>[]).find(r => ehDuplicataRecente(reg, {
            preco_final: r.preco_final as number, paletes: r.paletes as number,
            cliente: (r.cliente as string | null) ?? null, rota: (r.rota as string | null) ?? null, dt: (r.dt as string | null) ?? null,
        }));
        return hit ? lerRegistroArmazenagem(hit) : null;
    } catch { return null; }
};

export const criarCotacaoArmazenagem = async (autorId: string, reg: Registro): Promise<ResultadoGravacao> => {
    const dup = await duplicataRecente(autorId, reg);
    if (dup) return { ok: true, cotacao: dup, duplicata: true };
    const { data, error } = await supabase.from('armazenagem_cotacao').insert([reg]).select('*').single();
    if (error || !data) return { ok: false, erro: error?.message || 'Não foi possível salvar.' };
    return { ok: true, cotacao: lerRegistroArmazenagem(data as Record<string, unknown>) };
};

/**
 * Edição com trava de versão: só grava se a versão que a tela abriu ainda é a
 * atual. Se outra pessoa salvou antes (ou a RLS barrou: não é o criador nem
 * master), nada é gravado e a tela avisa.
 */
export const atualizarCotacaoArmazenagem = async (id: string, versaoAberta: number, reg: Registro): Promise<ResultadoGravacao> => {
    const { data, error } = await supabase
        .from('armazenagem_cotacao')
        .update(reg)
        .eq('id', id)
        .eq('versao', versaoAberta)
        .select('*');
    if (error) return { ok: false, erro: error.message };
    const linha = (data ?? [])[0] as Record<string, unknown> | undefined;
    if (linha) return { ok: true, cotacao: lerRegistroArmazenagem(linha) };

    // Nada gravado: descobre por quê, para a mensagem ser útil.
    const { data: atual } = await supabase.from('armazenagem_cotacao').select('*').eq('id', id).maybeSingle();
    if (!atual) return { ok: false, erro: 'Cotação não encontrada.' };
    const c = lerRegistroArmazenagem(atual as Record<string, unknown>);
    if (c.versao !== versaoAberta) {
        const quando = new Date(c.atualizadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
        return { ok: false, conflito: true, erro: `${c.atualizadoPorNome || 'Outra pessoa'} salvou esta cotação em ${quando}. Reabra para ver a versão atual; nada foi gravado.` };
    }
    return { ok: false, erro: 'Sem permissão: só quem criou ou o master edita esta cotação.' };
};

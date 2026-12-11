// "Criar todas as cotações" — o plano e a execução, PUROS (servem às três
// telas do FAST: SP, Cariacica e Demais Plantas).
//
// Plano: entram só as linhas NOVAS e PRONTAS. Ficam de fora, e são contadas:
//   * já lançadas (DT que já virou cotação) e repetidas no mesmo arquivo;
//   * sem preço (sem valor a pagar ao terceiro);
//   * com outra pendência (equipamento, planta, recebido...).
// Aviso de volume NÃO é pendência: a linha é cotável e entra.
//
// Execução: UMA POR VEZ, pela MESMA função de criação de uma linha (que
// consulta a DT no banco antes de gravar). Uma trava em memória impede duas
// execuções ao mesmo tempo na mesma tela (duplo clique).

export interface LinhaCriavel {
    referencia: string;
    pendencias: Array<{ motivo: string }>;
    valorAPagar: number | null;
    jaLancada?: string | null;
    repetidaNoArquivo?: boolean;
}

export interface PlanoCriarTodas<T> {
    criar: T[];
    semPreco: number;
    outrasPendencias: number;
    jaLancadas: number;
}

export function planoCriarTodas<T extends LinhaCriavel>(linhas: T[], jaCriadasAgora: ReadonlySet<string> = new Set()): PlanoCriarTodas<T> {
    const plano: PlanoCriarTodas<T> = { criar: [], semPreco: 0, outrasPendencias: 0, jaLancadas: 0 };
    const vistas = new Set<string>();
    for (const l of linhas) {
        if (l.jaLancada || l.repetidaNoArquivo || jaCriadasAgora.has(l.referencia) || vistas.has(l.referencia)) { plano.jaLancadas++; continue; }
        if (l.pendencias.length) {
            if (l.valorAPagar === null) plano.semPreco++; else plano.outrasPendencias++;
            continue;
        }
        vistas.add(l.referencia);
        plano.criar.push(l);
    }
    return plano;
}

/** Texto da confirmação. */
export function textoConfirmacao(p: PlanoCriarTodas<unknown>): string {
    const partes = [`${p.semPreco} sem preço`];
    if (p.outrasPendencias) partes.push(`${p.outrasPendencias} com outra pendência`);
    return `Criar ${p.criar.length} cotações? (${partes.join(' e ')} serão puladas)`;
}

export interface ResultadoCriacao {
    dt: string;
    ok: boolean;
    jaExistia?: boolean;
    proposta?: string;
    erro?: string;
}

export interface ResumoCriarTodas {
    criadas: number;
    jaExistiam: number;
    semPreco: number;
    erros: Array<{ dt: string; erro: string }>;
    /** DT -> proposta das criadas e das que já existiam. */
    propostas: Map<string, string>;
    resultados: ResultadoCriacao[];
}

let emAndamento = false;

/**
 * Cria uma por vez. Devolve null se já houver uma execução em andamento
 * (segundo clique): não cria nada e não duplica.
 */
export async function criarTodas<T extends LinhaCriavel>(
    plano: PlanoCriarTodas<T>,
    criarUma: (l: T) => Promise<ResultadoCriacao[]>,
    aoAvancar?: (feitos: number, total: number, r: ResultadoCriacao[]) => void,
): Promise<ResumoCriarTodas | null> {
    if (emAndamento) return null;
    emAndamento = true;
    const resumo: ResumoCriarTodas = { criadas: 0, jaExistiam: 0, semPreco: plano.semPreco, erros: [], propostas: new Map(), resultados: [] };
    try {
        let feitos = 0;
        for (const l of plano.criar) {
            let rs: ResultadoCriacao[];
            try {
                rs = await criarUma(l);
            } catch (e) {
                rs = [{ dt: l.referencia, ok: false, erro: (e as Error).message }];
            }
            if (!rs.length) rs = [{ dt: l.referencia, ok: false, erro: 'Linha não foi criada (pendência).' }];
            for (const r of rs) {
                resumo.resultados.push(r);
                if (!r.ok) resumo.erros.push({ dt: r.dt, erro: r.erro ?? 'erro desconhecido' });
                else if (r.jaExistia) resumo.jaExistiam++;
                else resumo.criadas++;
                if (r.ok && r.proposta) resumo.propostas.set(r.dt, r.proposta);
            }
            aoAvancar?.(++feitos, plano.criar.length, rs);
        }
        return resumo;
    } finally {
        emAndamento = false;
    }
}

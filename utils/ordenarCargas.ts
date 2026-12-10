// Filtro por veículo e ordenação das listas de carga do FAST (prévia e
// histórico, em todas as modalidades). PURO: recebe como ler cada campo, então
// serve tanto para a linha da prévia quanto para a cotação do histórico.

export type OrdemCargas = 'padrao' | 'veiculo' | 'margem' | 'destino';

export interface AcessoCarga<T> {
    veiculo: (t: T) => string | null;
    /** Margem em %, para ordenar da maior para a menor. */
    margem: (t: T) => number | null;
    destino: (t: T) => string;
}

/** Do menor para o maior: é como a operação pensa a frota. */
const PORTE = ['FIORINO', 'VAN', 'HR', 'VUC', '3/4', 'TOCO', 'TRUCK', 'BITRUCK', 'CARRETA'];
const chave = (v: string | null) => (v ?? '').toUpperCase().replace(/\s+/g, '');
const porte = (v: string | null) => {
    const i = PORTE.indexOf(chave(v));
    return i < 0 ? PORTE.length : i;
};

/** Veículos presentes, em ordem de porte (desconhecidos no fim, por nome). '' some. */
export function veiculosPresentes<T>(itens: T[], veiculo: (t: T) => string | null): string[] {
    // Um por veículo: "3/4" e "3/4 " são o mesmo (o filtro compara sem espaço).
    const porChave = new Map<string, string>();
    for (const v of itens.map(veiculo)) if (v && v.trim() && !porChave.has(chave(v))) porChave.set(chave(v), v.trim());
    return [...porChave.values()].sort((a, b) => porte(a) - porte(b) || a.localeCompare(b, 'pt-BR'));
}

/**
 * @param veiculo '' = todos. Compara sem caixa e sem espaço ("3/4 " = "3/4").
 * @param ordem 'padrao' mantém a ordem recebida.
 */
export function filtrarOrdenarCargas<T>(itens: T[], acesso: AcessoCarga<T>, veiculo: string, ordem: OrdemCargas): T[] {
    const alvo = chave(veiculo);
    const filtrados = alvo ? itens.filter(t => chave(acesso.veiculo(t)) === alvo) : [...itens];
    if (ordem === 'padrao') return filtrados;
    const comIndice = filtrados.map((t, i) => ({ t, i }));
    comIndice.sort((a, b) => {
        let d = 0;
        if (ordem === 'veiculo') {
            d = porte(acesso.veiculo(a.t)) - porte(acesso.veiculo(b.t))
                || chave(acesso.veiculo(a.t)).localeCompare(chave(acesso.veiculo(b.t)), 'pt-BR');
        } else if (ordem === 'margem') {
            const ma = acesso.margem(a.t), mb = acesso.margem(b.t);
            d = ma === null && mb === null ? 0 : ma === null ? 1 : mb === null ? -1 : mb - ma;
        } else {
            d = acesso.destino(a.t).localeCompare(acesso.destino(b.t), 'pt-BR', { sensitivity: 'base' });
        }
        return d || a.i - b.i;   // estável: empate mantém a ordem de antes
    });
    return comIndice.map(x => x.t);
}

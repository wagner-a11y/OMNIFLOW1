// ============================================================================
// SUZANO FAST CARIACICA — o que é só desta modalidade.
//
// Todo o resto (parser, prévia, gravação, envio) é o do FAST SP, em
// services/fastDelivery.ts, com a modalidade { FAST_CARIACICA, CARIACICA }.
// Aqui fica só a SEPARAÇÃO das linhas: quando o Excel do OTM traz a coluna
// "ID Origem", entram só as linhas cuja planta (de-para de plantas, cadastrado
// pelo master) resolve para Cariacica.
//
// Não altera o Demais Plantas: só LÊ o nome da coluna e o de-para de plantas.
// ============================================================================
import { abrirPlanilhaOtm, campo, normalizarDestino, ORIGEM_CARIACICA, OPERACAO_FAST_CARIACICA, type ModalidadeFast } from './fastDelivery';
import { COLUNAS_DEMAIS_PLANTAS } from './demaisPlantas';
import { traduzirPlanta, rotuloPlanta, type MapaPlantas } from './suzanoPlanta';

export const MODALIDADE_CARIACICA: ModalidadeFast = { operacao: OPERACAO_FAST_CARIACICA, origem: ORIGEM_CARIACICA };

/** Só a coluna de origem: os mesmos nomes aceitos pelas Demais Plantas. */
const COLUNA_ID_ORIGEM: Record<string, string[]> = { idOrigem: COLUNAS_DEMAIS_PLANTAS.idOrigem };

export type ModoFiltroPlanta = 'sem-coluna' | 'origem-unica' | 'por-planta' | 'outra-planta';

export interface FiltroPlanta {
    modo: ModoFiltroPlanta;
    /** undefined = entram todas as linhas. */
    manterLinha?: (bruto: Record<string, unknown>) => boolean;
    /** Linhas do arquivo que ficaram de fora (de outra planta ou sem planta). */
    linhasFora: number;
    /** Códigos de planta presentes que o de-para ainda não conhece. */
    codigosSemPlanta: string[];
    /** Texto para a tela. null = nada a avisar. */
    aviso: string | null;
}

const ehCariacica = (cidade: string): boolean => normalizarDestino(cidade) === ORIGEM_CARIACICA;

/**
 * Decide quais linhas do Excel são de Cariacica.
 *
 *   sem coluna "ID Origem"  -> todas (a planilha veio só de Cariacica)
 *   um código só            -> todas, SALVO se ele já está cadastrado como
 *                              OUTRA cidade: aí é arquivo da tela errada e não
 *                              entra nenhuma (importar SP como Cariacica
 *                              mandaria carga com origem e preço errados)
 *   vários códigos          -> só as linhas cuja planta resolve para Cariacica;
 *                              código sem cadastro fica de fora e é listado
 */
export function filtroDaPlanta(buffer: ArrayBuffer, plantas: MapaPlantas): FiltroPlanta {
    const { bruto, mapa } = abrirPlanilhaOtm(buffer, COLUNA_ID_ORIGEM);
    if (!bruto.length || !mapa.idOrigem) {
        return { modo: 'sem-coluna', linhasFora: 0, codigosSemPlanta: [], aviso: null };
    }
    const codigoDa = (l: Record<string, unknown>) => String(campo(l, mapa, 'idOrigem') ?? '').trim();
    const codigos = [...new Set(bruto.map(codigoDa).filter(Boolean))];
    const semPlanta = codigos.filter(c => !traduzirPlanta(plantas, c));

    if (codigos.length <= 1) {
        const planta = codigos[0] ? traduzirPlanta(plantas, codigos[0]) : null;
        if (planta && !ehCariacica(planta.cidade)) {
            return {
                modo: 'outra-planta',
                manterLinha: () => false,
                linhasFora: bruto.length,
                codigosSemPlanta: [],
                aviso: `Esta planilha é da planta ${codigos[0]} (${rotuloPlanta(planta)}), não de Cariacica. Nenhuma linha foi importada — use a tela da operação certa.`,
            };
        }
        return {
            modo: 'origem-unica',
            linhasFora: 0,
            codigosSemPlanta: semPlanta,
            aviso: semPlanta.length
                ? `Origem única (${semPlanta[0]}), ainda sem cadastro no de-para de plantas: todas as linhas entram como Cariacica.`
                : null,
        };
    }

    const manter = new Set(codigos.filter(c => {
        const p = traduzirPlanta(plantas, c);
        return !!p && ehCariacica(p.cidade);
    }));
    const manterLinha = (l: Record<string, unknown>) => manter.has(codigoDa(l));
    const linhasFora = bruto.filter(l => !manterLinha(l)).length;
    const partes: string[] = [];
    if (linhasFora) partes.push(`${linhasFora} de ${bruto.length} linhas são de outras plantas e ficaram de fora.`);
    if (semPlanta.length) partes.push(`Código(s) sem cadastro no de-para de plantas: ${semPlanta.join(', ')} — se for Cariacica, cadastre em "Plantas (origem)" e suba de novo.`);
    if (!manter.size) partes.push('Nenhum código desta planilha está cadastrado como Cariacica.');
    return { modo: 'por-planta', manterLinha, linhasFora, codigosSemPlanta: semPlanta, aviso: partes.length ? partes.join(' ') : null };
}

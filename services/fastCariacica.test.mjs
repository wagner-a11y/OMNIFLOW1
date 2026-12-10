// Suzano Fast Cariacica: separação de linhas por planta, título do card e
// isolamento do FAST SP (sem filtro, sem título novo, preço só da origem dele).
import * as XLSX from 'xlsx';
import { filtroDaPlanta, MODALIDADE_CARIACICA } from './fastCariacica.ts';
import {
    lerExcelOtm, tituloCardPipefy, OPERACAO, ORIGEM_FIXA, OPERACAO_FAST_CARIACICA, ORIGEM_CARIACICA,
    TITULO_CARD_CARIACICA, montarCotacaoSuzano,
} from './fastDelivery.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};

const planilha = (linhas) => {
    const ws = XLSX.utils.json_to_sheet(linhas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'OTM');
    const u8 = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    return u8 instanceof ArrayBuffer ? u8 : new Uint8Array(u8).buffer;
};
const linha = (dt, cidade, idOrigem) => ({
    'DT SAP': dt, 'Data Coleta': '10/12/2026 08:00', 'Cidade de Destino': cidade, UF: 'ES', 'Nome Destino': 'Cliente X',
    'Tipo Equipamento': 'EQ34', Peso: 1200, 'Volume M³': 10, 'Custo Frete': 900, PK: `SUZANO.${dt}`,
    ...(idOrigem !== undefined ? { 'ID Origem': idOrigem } : {}),
});
const planta = (codigo, cidade, uf) => [codigo, { codigo, cidade, uf, codIbge: null, pipefyClienteId: null, pipefyClienteNome: null }];
const plantas = new Map([planta('FAB_CAR_1', 'Cariacica', 'ES'), planta('FAB_MOG_1110', 'Mogi das Cruzes', 'SP')]);

// Apoio de Cariacica: o de-para de equipamento é global; o preço é o da origem.
const apoio = (destino, aPagar, nossoFrete) => ({
    equipamentos: new Map([['EQ34', { tipo_veiculo: '3/4', carroceria: 'Baú' }]]),
    capacidades: new Map(), limiarVolume: 0.9,
    precos: new Map([[`${destino}|3/4`, { destino, tipo_veiculo: '3/4', nosso_frete: nossoFrete, a_pagar: aPagar, sobra: nossoFrete - aPagar, km: 20, pedagio: 0 }]]),
    destinos: new Set([destino]),
});

// ---------- 1. sem coluna ID Origem: todas entram ----------
const semColuna = planilha([linha('101', 'Vila Velha'), linha('102', 'Serra')]);
const f1 = filtroDaPlanta(semColuna, plantas);
eq('sem coluna: modo', f1.modo, 'sem-coluna');
eq('sem coluna: sem filtro', f1.manterLinha, undefined);
eq('sem coluna: lê as 2', lerExcelOtm(semColuna, apoio('VILA VELHA', 600, 900), f1.manterLinha).linhas.length, 2);

// ---------- 2. vários códigos: só Cariacica ----------
const mista = planilha([linha('201', 'Vila Velha', 'FAB_CAR_1'), linha('202', 'Cotia', 'FAB_MOG_1110'), linha('203', 'Serra', 'FAB_CAR_1'), linha('204', 'Itu', 'FAB_XYZ_9')]);
const f2 = filtroDaPlanta(mista, plantas);
eq('mista: modo', f2.modo, 'por-planta');
eq('mista: 2 fora', f2.linhasFora, 2);
eq('mista: código sem cadastro listado', f2.codigosSemPlanta, ['FAB_XYZ_9']);
const l2 = lerExcelOtm(mista, apoio('VILA VELHA', 600, 900), f2.manterLinha).linhas;
eq('mista: entram só as DTs de Cariacica', l2.map(l => l.referencia), ['201', '203']);
eq('mista: linha do Excel preservada', l2.map(l => l.linhaExcel), [2, 4]);
eq('mista: aviso existe', typeof f2.aviso, 'string');

// ---------- 3. origem única ----------
const soCariacica = planilha([linha('301', 'Vila Velha', 'FAB_CAR_1'), linha('302', 'Serra', 'FAB_CAR_1')]);
const f3 = filtroDaPlanta(soCariacica, plantas);
eq('única Cariacica: entra tudo, sem aviso', [f3.modo, f3.manterLinha, f3.aviso], ['origem-unica', undefined, null]);
const soNova = planilha([linha('311', 'Vila Velha', 'FAB_NOVA_1')]);
const f3b = filtroDaPlanta(soNova, plantas);
eq('única sem cadastro: entra tudo com aviso', [f3b.modo, f3b.manterLinha, typeof f3b.aviso], ['origem-unica', undefined, 'string']);
const soMogi = planilha([linha('321', 'Cotia', 'FAB_MOG_1110'), linha('322', 'Itu', 'FAB_MOG_1110')]);
const f3c = filtroDaPlanta(soMogi, plantas);
eq('única de OUTRA planta: não entra nenhuma', [f3c.modo, f3c.linhasFora], ['outra-planta', 2]);
eq('única de outra planta: prévia vazia', lerExcelOtm(soMogi, apoio('COTIA', 1, 2), f3c.manterLinha).linhas.length, 0);

// ---------- 4. preço: a linha casa só com a tabela que foi carregada ----------
const prev = lerExcelOtm(semColuna, apoio('VILA VELHA', 600, 900)).linhas[0];
eq('Cariacica: a pagar da tabela', prev.valorAPagar, 600);
const semPreco = lerExcelOtm(semColuna, { ...apoio('OUTRA', 1, 2) }).linhas[0];
eq('destino fora da tabela da origem: sem preço (pendência)', [semPreco.valorAPagar, semPreco.pendencias.length > 0], [null, true]);

// ---------- 5. título do card ----------
eq('Cariacica: título fixo, leve', tituloCardPipefy(OPERACAO_FAST_CARIACICA, '3/4'), TITULO_CARD_CARIACICA);
eq('Cariacica: título fixo, pesado', tituloCardPipefy(OPERACAO_FAST_CARIACICA, 'TRUCK'), 'Suzano Fast Cariacica');
eq('SP leve segue Suzano Fast', tituloCardPipefy(OPERACAO, '3/4'), 'Suzano Fast');
eq('SP pesado segue Suzano Mogi', tituloCardPipefy(OPERACAO, 'TRUCK'), 'Suzano Mogi');
eq('Demais Plantas segue sem título', tituloCardPipefy('DEMAIS_PLANTAS', '3/4'), '');

// ---------- 6. modalidade e gravação ----------
eq('modalidade Cariacica', MODALIDADE_CARIACICA, { operacao: 'FAST_CARIACICA', origem: 'CARIACICA' });
eq('SP intocado', [OPERACAO, ORIGEM_FIXA, ORIGEM_CARIACICA], ['FAST_DELIVERY', 'GUARULHOS', 'CARIACICA']);
const cot = montarCotacaoSuzano({
    id: '1', proposta: 'CT-2026-0001', dt: '301', origem: ORIGEM_CARIACICA, destino: 'Vila Velha/ES', clienteLocal: 'Cliente X',
    tipoVeiculo: '3/4', carroceria: 'Baú', coletaEm: null, entregaEm: null, peso: 1200, observacoes: null, remessa: '301',
    valorRecebido: 900, valorAPagar: 600, km: 20, margem: 300, margemPercent: 33.3, operacao: OPERACAO_FAST_CARIACICA, autor: {},
});
eq('cotação grava origem CARIACICA e operação FAST_CARIACICA', [cot.origin, cot.operacao], ['CARIACICA', 'FAST_CARIACICA']);
eq('veiculo_tipo_operacao do de-para global', cot.veiculo_tipo_operacao, '3/4');

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);

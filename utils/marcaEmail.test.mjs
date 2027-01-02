// Testes da MARCA DE E-MAIL ao salvar uma cotação aberta na calculadora.
// Roda: npx tsx --import ./scripts/testing/registerStub.mjs utils/marcaEmail.test.mjs
//
// Caminho real de ponta a ponta, com o stub do Supabase:
//   linha do banco -> getFreightCalculations (mapFreightRow) -> cotação aberta
//   -> objeto salvo (como o App monta) -> updateFreightCalculation -> o que iria
//   para o banco (__SUPABASE_WRITES__).
import { readFileSync } from 'node:fs';
import { marcaEmailDe } from './marcaEmail.ts';
import { getFreightCalculations, updateFreightCalculation } from '../services/database.ts';

let pass = 0, fail = 0;
const ok = (label, cond, extra = '') => {
    console.log(`${cond ? 'OK  ' : 'FAIL'} | ${label}${cond ? '' : `  ${extra}`}`);
    cond ? pass++ : fail++;
};

// Uma cotação de e-mail como a gmail-intake grava (campos relevantes + o mínimo).
const linhaEmail = {
    id: '1767360000000123', proposal_number: 'EM-2027-0001', status: 'pending',
    origem_entrada: 'email', gmail_message_id: '19a1b2c3d4e5f6a7', gmail_confianca: 0.85,
    origin: 'Telêmaco Borba/PR', destination: 'Jundiaí/SP', vehicle_type: 'Carreta LS',
    distance_km: 0, weight: 0, goods_value: 0, base_freight: 0, tolls: 0, extra_costs: 0,
    insurance_percent: 0, ad_valorem: 0, profit_margin: 0, icms_percent: 0,
    pis_percent: 0, cofins_percent: 0, csll_percent: 0, irpj_percent: 0,
    suggested_freight: 0, total_freight: 0, real_profit: 0, real_margin_percent: 0,
    destinations: [], created_at: 1767360000000, created_by: null,
};
const linhaCalculadora = { ...linhaEmail, id: '2', proposal_number: 'CT-2027-0001', origem_entrada: null, gmail_message_id: null, gmail_confianca: null };
const linhaConfZero = { ...linhaEmail, id: '3', proposal_number: 'EM-2027-0002', gmail_message_id: 'zzz', gmail_confianca: 0 };

globalThis.__SUPABASE_FIXTURES__ = { freight_calculations: [linhaEmail, linhaCalculadora, linhaConfZero] };
const historico = await getFreightCalculations();
const aberta = historico.find(q => q.id === linhaEmail.id);

ok('leitura: a cotação aberta traz as três marcas do banco',
    aberta?.origemEntrada === 'email' && aberta?.gmailMessageId === '19a1b2c3d4e5f6a7' && aberta?.gmailConfianca === 0.85,
    JSON.stringify({ o: aberta?.origemEntrada, m: aberta?.gmailMessageId, c: aberta?.gmailConfianca }));

// O App monta o objeto salvo a partir do FORMULÁRIO, não da cotação aberta:
// o que não for copiado explicitamente some. Simula isso tirando as marcas.
const doFormulario = (q) => {
    const { origemEntrada, gmailMessageId, gmailConfianca, ...resto } = q;
    return { ...resto, totalFreight: 12345.67, updatedByName: 'Teste' };
};

const gravado = async (calc) => {
    globalThis.__SUPABASE_WRITES__ = [];
    const r = await updateFreightCalculation(calc);
    const w = globalThis.__SUPABASE_WRITES__.find(x => x.tabela === 'freight_calculations' && (x.op === 'update' || x.op === 'upsert'));
    const v = Array.isArray(w?.valores) ? w.valores[0] : w?.valores;
    return { r, v };
};

// 1. O bug, documentado: sem preservar, as três iriam vazias para o banco.
{
    const { v } = await gravado(doFormulario(aberta));
    ok('bug reproduzido: sem a preservação, as três marcas seriam regravadas vazias',
        v && v.origem_entrada === null && v.gmail_message_id === null && v.gmail_confianca === null,
        JSON.stringify(v && { o: v.origem_entrada, m: v.gmail_message_id, c: v.gmail_confianca }));
}

// 2. O conserto: aberta e salva de novo, mantém as três.
{
    const { r, v } = await gravado({ ...doFormulario(aberta), ...marcaEmailDe(aberta) });
    ok('salvar de novo: update bem-sucedido', r?.success === true, JSON.stringify(r));
    ok('salvar de novo: origem_entrada = email', v?.origem_entrada === 'email', String(v?.origem_entrada));
    ok('salvar de novo: gmail_message_id mantido', v?.gmail_message_id === '19a1b2c3d4e5f6a7', String(v?.gmail_message_id));
    ok('salvar de novo: gmail_confianca mantida', v?.gmail_confianca === 0.85, String(v?.gmail_confianca));
    ok('salvar de novo: o preço novo vai junto (não é só preservação)', v?.total_freight === 12345.67, String(v?.total_freight));

    // Salva duas vezes seguidas (reabrir o que acabou de salvar) e continua lá.
    const reaberta = { ...doFormulario(aberta), ...marcaEmailDe(aberta) };
    const { v: v2 } = await gravado({ ...doFormulario(reaberta), ...marcaEmailDe(reaberta) });
    ok('salvar duas vezes: as três continuam', v2?.origem_entrada === 'email' && v2?.gmail_message_id === '19a1b2c3d4e5f6a7' && v2?.gmail_confianca === 0.85);
}

// 3. Confiança 0 é valor, não ausência.
{
    const q = historico.find(x => x.id === linhaConfZero.id);
    const { v } = await gravado({ ...doFormulario(q), ...marcaEmailDe(q) });
    ok('confiança 0 preservada como 0 (não vira null)', v?.gmail_confianca === 0, String(v?.gmail_confianca));
}

// 4. Quem não veio de e-mail continua sem marca (não inventa).
{
    const q = historico.find(x => x.id === linhaCalculadora.id);
    const { v } = await gravado({ ...doFormulario(q), ...marcaEmailDe(q) });
    ok('cotação da calculadora continua sem marca de e-mail',
        v?.origem_entrada === null && v?.gmail_message_id === null && v?.gmail_confianca === null);
}

// 5. Cotação nova (nada aberto).
{
    const m = marcaEmailDe(undefined);
    ok('cotação nova: marcas vazias', m.origemEntrada === undefined && m.gmailMessageId === undefined && m.gmailConfianca === null);
}

// 6. O App usa o helper no objeto salvo (guarda contra alguém tirar a linha).
{
    const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf-8');
    const i = app.indexOf("tipoPrecificacao: modoTabelado ? 'tabelado' : existingQuote?.tipoPrecificacao");
    const trecho = i >= 0 ? app.slice(i, i + 600) : '';
    ok('App.tsx: o objeto salvo espalha marcaEmailDe(existingQuote)', trecho.includes('...marcaEmailDe(existingQuote)'));
}

console.log(`\n${pass} ok, ${fail} falha(s)`);
process.exit(fail ? 1 : 0);

// Cliente do card no Pipefy, por operação. O pipe "Fretes - Suzano Fast" põe no
// card o NOME do campo Cliente (não o título enviado), então é o Cliente que
// decide se o card aparece como "Suzano Fast" ou "Suzano Fast Cariacica".
import {
    clienteESolicitanteDoCard, tituloCardPipefy, CLIENTE_PIPEFY_ID_CARIACICA,
    OPERACAO_FAST_CARIACICA, SOLICITANTE_PIPEFY_ID,
} from './fastDelivery.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) ok++; else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};

// O cadastro do cliente Suzano Fast (SP) no banco aponta para o registro do SP.
globalThis.__SUPABASE_FIXTURES__ = { customers: { pipefy_client_id: '1422163251' } };

const carga = (operacao, extras = {}) => ({ operacao, origem: 'X', tipoVeiculo: 'Fiorino', ...extras });

// ---------- Cariacica: Cliente próprio ----------
{
    const q = await clienteESolicitanteDoCard(carga(OPERACAO_FAST_CARIACICA, { origem: 'CARIACICA', tipoVeiculo: 'Truck' }));
    eq('Cariacica: id do registro', q.clienteId, '1489933545');
    eq('Cariacica: constante = id', CLIENTE_PIPEFY_ID_CARIACICA, '1489933545');
    eq('Cariacica: nome', q.cliente, 'Suzano Fast Cariacica');
    eq('Cariacica: solicitante do Fast', q.solicitanteId, SOLICITANTE_PIPEFY_ID);
    eq('Cariacica: título enviado segue igual', tituloCardPipefy(OPERACAO_FAST_CARIACICA, 'Truck'), 'Suzano Fast Cariacica');
}

// ---------- SP: continua "Suzano Fast" ----------
{
    const q = await clienteESolicitanteDoCard(carga('FAST_DELIVERY', { origem: 'GUARULHOS' }));
    eq('SP: id do cadastro', q.clienteId, '1422163251');
    eq('SP: nome', q.cliente, 'Suzano Fast');
    eq('SP: solicitante', q.solicitanteId, SOLICITANTE_PIPEFY_ID);
    eq('SP leve: título', tituloCardPipefy('FAST_DELIVERY', 'Fiorino'), 'Suzano Fast');
    eq('SP pesado: título', tituloCardPipefy('FAST_DELIVERY', 'Truck'), 'Suzano Mogi');
}

// ---------- Demais Plantas: nunca pega o registro de Cariacica ----------
{
    const q = await clienteESolicitanteDoCard(carga('DEMAIS_PLANTAS', { origem: 'Mucuri, BA' }));
    eq('Demais: não usa Cariacica', q.clienteId === CLIENTE_PIPEFY_ID_CARIACICA, false);
    eq('Demais: sem solicitante fixo', q.solicitanteId, undefined);
    eq('Demais: título vazio (Edge usa a rota)', tituloCardPipefy('DEMAIS_PLANTAS', 'Truck'), '');
}

console.log(`${ok} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);

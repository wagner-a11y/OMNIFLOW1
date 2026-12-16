// Relatório do frete na nota do Ramper: texto exato, pesado (ANTT) e FAST (tabelado).
import { textoRelatorioFrete, dataBr } from './relatorioFrete.ts';
import { montarFechamento } from './conferenciaGerencial.ts';
import { notaRamperSuzano } from '../services/fastDelivery.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) ok++; else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};

// 12/03/2026 10:00 em São Paulo (13:00 UTC).
const DATA = Date.UTC(2026, 2, 12, 13, 0, 0);

// ---------- pesado, cotado pelo ANTT ----------
{
    const f = montarFechamento({
        receita: 10000, custoTerceiro: 6500, pedagio: 400, outrosCustos: 0,
        seguroCobrado: 150, seguroApolice: 60, icms: 1200, federais: 365,
        comissao: 100, antecipacao: 75, creditoPresumido: 0,
    });
    eq('líquida = bruta − comissão − antecipação', f.margemLiquida, 10000 - 6500 - 400 - 60 - 1200 - 365 - 100 - 75);
    const t = textoRelatorioFrete({
        origem: 'Jacareí, SP', destino: 'Curitiba, PR', veiculo: 'Carreta Simples Sider',
        modo: 'ANTT', precoCliente: 10000, custoCompra: 6500, pisoAntt: 6123.45,
        pedagio: 400, seguro: 150, margemLiquida: f.margemLiquida, dataCotacao: DATA,
    });
    eq('texto pesado', t, [
        'RELATÓRIO DO FRETE',
        'Rota: Jacareí, SP → Curitiba, PR | Veículo: Carreta Simples Sider',
        'Como cotamos: ANTT/Qualp',
        'Preço ao cliente: R$ 10.000,00',
        'Custo de compra (a pagar): R$ 6.500,00',
        'Piso ANTT: R$ 6.123,45',
        'Custo vs piso ANTT: +6,1% acima', // (6.500 − 6.123,45) / 6.123,45 = 6,149%
        'Pedágio: R$ 400,00',
        'Seguro: R$ 150,00',
        'Margem líquida: R$ 1.300,00 (13,0%)',
        'Data da cotação: 12/03/2026',
    ].join('\n'));
    eq('sem gerencial nem crédito', /gerencial|presumido/i.test(t), false);
    console.log('--- PESADO ---\n' + t);
}

// ---------- custo vs piso: exemplo Marialva → Fortaleza ----------
const base = { origem: 'Marialva, PR', destino: 'Fortaleza, CE', veiculo: 'Carreta Simples Sider', modo: 'ANTT',
    precoCliente: 30000, pedagio: 0, seguro: 0, margemLiquida: 0, dataCotacao: DATA };
{
    const t = textoRelatorioFrete({ ...base, custoCompra: 25000, pisoAntt: 23252.74 });
    eq('acima do piso', t.includes('Piso ANTT: R$ 23.252,74\nCusto vs piso ANTT: +7,5% acima\nPedágio'), true);
    console.log('--- MARIALVA → FORTALEZA ---\n' + t);
}
{
    const t = textoRelatorioFrete({ ...base, custoCompra: 22500, pisoAntt: 23252.74 });
    eq('abaixo do piso com ⚠', t.includes('Custo vs piso ANTT: −3,2% abaixo ⚠'), true);
    console.log('--- ABAIXO DO PISO ---\n' + t.split('\n').slice(5, 7).join('\n'));
}

// ---------- ANTT sem piso calculado ----------
{
    const t = textoRelatorioFrete({
        origem: 'A', destino: 'B', veiculo: 'Truck', modo: 'ANTT', precoCliente: 0, custoCompra: 0,
        pisoAntt: null, pedagio: 0, seguro: 0, margemLiquida: 0, dataCotacao: DATA,
    });
    eq('ANTT sem piso', t.includes('Piso ANTT: não calculado'), true);
    eq('sem piso: sem linha custo vs piso', t.includes('Custo vs piso'), false);
    eq('preço zero: sem %', t.includes('Margem líquida: R$ 0,00\n'), true);
}

// ---------- utilitário / tabelado: nunca mostra piso ----------
{
    const t = textoRelatorioFrete({
        origem: 'A', destino: 'B', veiculo: 'Fiorino', modo: 'TABELADO', precoCliente: 500, custoCompra: 300,
        pisoAntt: 999, pedagio: 0, seguro: 0, margemLiquida: 150, dataCotacao: DATA,
    });
    eq('tabelado ignora piso', t.includes('R$ 999'), false);
    eq('tabelado: sem linha custo vs piso', t.includes('Custo vs piso'), false);
    eq('tabelado: linha', t.includes('Tabelado — sem piso ANTT'), true);
    // Cotação normal no modo tabelado calcula a líquida de verdade: rótulo não muda.
    eq('normal tabelado segue "Margem líquida"', t.includes('Margem líquida: R$ 150,00'), true);
}

// ---------- FAST (pelo envio real ao Ramper) ----------
{
    const t = notaRamperSuzano({
        id: '1', proposta: 'CT-2026-0001', dt: '1925891', criadaEm: DATA,
        origem: 'CARIACICA', destino: 'VILA PAVÃO/ES', cliente: 'X', operacao: 'FAST_CARIACICA',
        tipoVeiculo: 'Fiorino', carroceria: null, peso: null, coletaEm: null, entregaEm: null,
        observacoes: null, remessa: null, valorRecebido: 2080, valorAPagar: 1100,
        margem: 980, margemPercent: 47.1,
        pipefySentAt: null, pipefyCardId: null, pipefyCardUrl: null, ramperSentAt: null,
    });
    eq('texto FAST', t, [
        'RELATÓRIO DO FRETE',
        'Rota: CARIACICA → VILA PAVÃO/ES | Veículo: Fiorino',
        'Como cotamos: Tabelado',
        'Preço ao cliente: R$ 2.080,00',
        'Custo de compra (a pagar): R$ 1.100,00',
        'Tabelado — sem piso ANTT',
        'Pedágio: R$ 0,00',
        'Seguro: R$ 0,00',
        'Margem (spread tabelado, sem impostos): R$ 980,00 (47,1%)',
        'Data da cotação: 12/03/2026',
    ].join('\n'));
    console.log('--- FAST ---\n' + t);
}

eq('data inválida', dataBr('xx'), '—');

console.log(`${ok} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);

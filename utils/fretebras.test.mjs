// Publicar no Fretebras: URL do wa.me e texto decodificado.
import {
    cidadeUf, mensagemFretebras, podePublicarFretebras, urlFretebras, VEICULO_FRETEBRAS, freteTexto,
} from './fretebras.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) ok++; else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};
const decodifica = url => decodeURIComponent(url.split('?text=')[1]);

// ---------- cidade - UF ----------
eq('vírgula', cidadeUf('Aracruz, ES'), 'Aracruz - ES');
eq('barra', cidadeUf('Jacareí/SP'), 'Jacareí - SP');
eq('hífen', cidadeUf('Vila Pavão - es'), 'Vila Pavão - ES');
eq('com Brasil', cidadeUf('Curitiba, PR, Brasil'), 'Curitiba - PR');
eq('endereço completo', cidadeUf('Rua X, 10, Aracruz, ES'), 'Aracruz - ES');
eq('cidade com hífen', cidadeUf('Embu-Guaçu, SP'), 'Embu-Guaçu - SP');
eq('sem UF fica como veio', cidadeUf('São Paulo'), 'São Paulo');

// ---------- frete ----------
eq('combinar', freteTexto(null), 'Combinar');
eq('número com ponto', freteTexto(10233.456), '10233.46');

// ---------- de-para: os 15 oficiais ----------
eq('15 veículos no de-para', Object.keys(VEICULO_FRETEBRAS).length, 15);
eq('Aéreo desabilita', podePublicarFretebras({ origem: 'A, SP', destino: 'B, RJ', veiculo: 'Aéreo' }), false);
eq('sem destino desabilita', podePublicarFretebras({ origem: 'A, SP', destino: ' ', veiculo: 'Truck' }), false);
eq('veículo desconhecido desabilita', podePublicarFretebras({ origem: 'A, SP', destino: 'B, RJ', veiculo: 'Navio' }), false);
eq('Aéreo: sem mensagem', mensagemFretebras({ origem: 'A, SP', destino: 'B, RJ', veiculo: 'Aéreo', frete: null }), null);

// ---------- exemplo 1: Truck, Combinar ----------
{
    const url = urlFretebras(mensagemFretebras({ origem: 'Aracruz, ES', destino: 'Jacareí, SP', veiculo: 'Truck', frete: null }));
    eq('número do bot', url.startsWith('https://wa.me/5511932945457?text='), true);
    eq('texto Truck', decodifica(url), [
        'Oferta a publicar:',
        '',
        'ORIGEM (Obrigatório CIDADE/UF): Aracruz - ES',
        'DESTINO (Obrigatório CIDADE/UF): Jacareí - SP',
        'PRODUTO (Obrigatório): Informe um produto',
        'FRETE A PAGAR: Combinar',
        'VEÍCULO: Truck',
        'CARROCERIA: Sider, Baú',
        'RASTREADA: Não',
        'LONA: Não',
        'OBS: Pedágio, Tag',
    ].join('\n'));
    console.log('--- TRUCK ---\n' + url + '\n\n' + decodifica(url));
}

// ---------- exemplo 2: Prancha, valor (piso ANTT) ----------
{
    const url = urlFretebras(mensagemFretebras({ origem: 'Marialva, PR', destino: 'Fortaleza, CE', veiculo: 'Prancha', frete: 23252.74 }));
    const t = decodifica(url);
    eq('Prancha: veículo', t.includes('VEÍCULO: Carreta LS, Vanderleia\n'), true);
    eq('Prancha: carroceria sobreposta', t.includes('CARROCERIA: Prancha\n'), true);
    eq('Prancha: frete', t.includes('FRETE A PAGAR: 23252.74\n'), true);
    console.log('\n--- PRANCHA ---\n' + url + '\n\n' + t);
}

console.log(`${ok} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);

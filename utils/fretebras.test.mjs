// Publicar no Fretebras: URL do wa.me e texto decodificado.
import {
    cidadeUf, mensagemFretebras, podePublicarFretebras, urlFretebras, VEICULO_FRETEBRAS, freteTexto,
    pendenciasFretebras, pesoTexto,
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
eq('Aéreo: sem mensagem', mensagemFretebras({ origem: 'A, SP', destino: 'B, RJ', veiculo: 'Aéreo', frete: null, produto: 'Papel em Bobinas', pesoKg: 12000 }), null);

// ---------- obrigatórios: produto e peso ----------
const BASE_OK = { origem: 'Aracruz, ES', destino: 'Jacareí, SP', veiculo: 'Truck', frete: null };
eq('tudo preenchido: sem pendência', pendenciasFretebras({ produto: 'Pneus', pesoKg: 8000 }), []);
eq('sem produto', pendenciasFretebras({ produto: '', pesoKg: 8000 }), ['produto']);
eq('produto só espaços', pendenciasFretebras({ produto: '   ', pesoKg: 8000 }), ['produto']);
eq('peso zero', pendenciasFretebras({ produto: 'Pneus', pesoKg: 0 }), ['peso']);
eq('peso NaN', pendenciasFretebras({ produto: 'Pneus', pesoKg: NaN }), ['peso']);
eq('peso negativo', pendenciasFretebras({ produto: 'Pneus', pesoKg: -5 }), ['peso']);
eq('sem os dois', pendenciasFretebras({ produto: '', pesoKg: 0 }), ['produto', 'peso']);
eq('sem produto: sem mensagem', mensagemFretebras({ ...BASE_OK, produto: '', pesoKg: 8000 }), null);
eq('sem peso: sem mensagem', mensagemFretebras({ ...BASE_OK, produto: 'Pneus', pesoKg: 0 }), null);
// Sem produto/peso o botão segue HABILITADO (o clique mostra o aviso); quem trava é a pendência.
eq('botão habilitado mesmo sem produto/peso', podePublicarFretebras({ origem: 'A, SP', destino: 'B, RJ', veiculo: 'Truck' }), true);

// ---------- peso ----------
eq('peso inteiro', pesoTexto(12000), '12000 kg');
eq('peso decimal', pesoTexto(1250.5), '1250.5 kg');
eq('peso arredonda 2 casas', pesoTexto(1250.567), '1250.57 kg');

// ---------- exemplo 1: Truck, Combinar ----------
{
    const url = urlFretebras(mensagemFretebras({ origem: 'Aracruz, ES', destino: 'Jacareí, SP', veiculo: 'Truck', frete: null, produto: 'Papel em Bobinas', pesoKg: 12000 }));
    eq('número do bot', url.startsWith('https://wa.me/5511932945457?text='), true);
    eq('texto Truck', decodifica(url), [
        'Oferta a publicar:',
        '',
        'ORIGEM (Obrigatório CIDADE/UF): Aracruz - ES',
        'DESTINO (Obrigatório CIDADE/UF): Jacareí - SP',
        'PRODUTO (Obrigatório): Papel em Bobinas',
        'PESO: 12000 kg',
        'FRETE A PAGAR: Combinar',
        'PAGAMENTO: Pix',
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
    const url = urlFretebras(mensagemFretebras({ origem: 'Marialva, PR', destino: 'Fortaleza, CE', veiculo: 'Prancha', frete: 23252.74, produto: 'Máquinas e Equipamentos', pesoKg: 28500 }));
    const t = decodifica(url);
    eq('Prancha: veículo', t.includes('VEÍCULO: Carreta LS, Vanderleia\n'), true);
    eq('Prancha: carroceria sobreposta', t.includes('CARROCERIA: Prancha\n'), true);
    eq('Prancha: frete', t.includes('FRETE A PAGAR: 23252.74\n'), true);
    eq('Prancha: pagamento logo após o frete', t.includes('FRETE A PAGAR: 23252.74\nPAGAMENTO: Pix\nVEÍCULO:'), true);
    eq('Prancha: peso logo após o produto', t.includes('PRODUTO (Obrigatório): Máquinas e Equipamentos\nPESO: 28500 kg\nFRETE'), true);
    console.log('\n--- PRANCHA ---\n' + url + '\n\n' + t);
}

console.log(`${ok} ok, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);

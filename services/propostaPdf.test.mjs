// Gera a proposta nas duas modalidades, com as logos reais de public/, e
// confere: uma página só, conteúdo acima do rodapé, textos de cada modalidade
// e assinatura do usuário. PROPOSTA_PDF_SAIDA=<pasta> grava os PDFs para olhar.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    gerarPropostaPdf, linhasValor, linhaModalidadeObjeto, linhasPrazos, textoQuantidade,
    LIMITE_CONTEUDO_MM, TEXTO_VALIDADE_RECORRENTE, TEXTO_REAJUSTE_RECORRENTE, TEXTO_RECORRENTE_OBJETO,
} from './propostaPdf.ts';

let ok = 0, falhas = 0;
const eq = (nome, achado, esperado) => {
    const a = JSON.stringify(achado), e = JSON.stringify(esperado);
    if (a === e) { ok++; } else { falhas++; console.error(`FALHOU: ${nome}\n  esperado: ${e}\n  achado:   ${a}`); }
};

const logo = (arq, formato, largura, altura) => ({ imagem: new Uint8Array(readFileSync(join('public', arq))), formato, largura, altura });
const logos = { completa: logo('logo-full.png', 'PNG', 1024, 334), icone: logo('logo-icon.jpg', 'JPEG', 1024, 1024) };

const base = {
    cliente: 'Cliente Exemplo Indústria Ltda',
    data: '03/12/2026',
    cotacao: 'COT-2026-0001',
    origem: 'Serra - ES',
    destino: 'Contagem - MG',
    veiculo: 'Carreta LS',
    mercadoria: 'Bobinas de papel',
    prazoColeta: 'Imediato',
    prazoPagamentoDias: 30,
    valorViagem: 8750.5,
    modalidade: 'pontual',
    quantidadeViagens: 1,
    composicao: null,
    assinatura: { nome: 'Fulano de Tal', email: 'fulano@omnicargo.com.br', telefone: '(27) 90000-0000' },
};

// ---------- textos ----------
eq('qtd 1', textoQuantidade(1), 'Quantidade de atendimentos: 01 viagem');
eq('qtd 12', textoQuantidade(12), 'Quantidade de atendimentos: 12 viagens');
eq('qtd inválida vira 1', textoQuantidade(0), 'Quantidade de atendimentos: 01 viagem');
eq('pontual: valor total', linhasValor(base), ['Valor total do serviço: R$ 8.750,50']);
eq('pontual 3 viagens: total = 3x', linhasValor({ ...base, quantidadeViagens: 3 }),
    ['Valor total do serviço: R$ 26.251,50', '(R$ 8.750,50 por viagem × 3 viagens)']);
const rec = { ...base, modalidade: 'recorrente', quantidadeViagens: 7 };
eq('recorrente: por viagem + validade + reajuste', linhasValor(rec),
    ['Valor por viagem (embarque): R$ 8.750,50', TEXTO_VALIDADE_RECORRENTE, TEXTO_REAJUSTE_RECORRENTE]);
eq('recorrente: objeto', linhaModalidadeObjeto(rec), TEXTO_RECORRENTE_OBJETO);
eq('pontual: objeto', linhaModalidadeObjeto(base), 'Quantidade de atendimentos: 01 viagem');
eq('prazos com pagamento', linhasPrazos(base), ['Prazo para coleta: Imediato.', 'Prazo de entrega: conforme programação.', 'Pagamento: 30 dias.']);
eq('prazos à vista', linhasPrazos({ ...base, prazoPagamentoDias: 0 }).at(-1), 'Pagamento: à vista.');
eq('prazos sem pagamento', linhasPrazos({ ...base, prazoPagamentoDias: null }).length, 2);

// ---------- PDFs: uma página, cabe acima do rodapé ----------
const composicaoLonga = Array.from({ length: 10 }, (_, i) => `Item de custo ${i + 1}: R$ 1.000,00`);
const casos = {
    pontual: base,
    recorrente: rec,
    'recorrente-composicao-aberta': { ...rec, composicao: composicaoLonga },
    'pontual-sem-telefone': { ...base, quantidadeViagens: 4, assinatura: { ...base.assinatura, telefone: '' } },
};
const saida = process.env.PROPOSTA_PDF_SAIDA;
for (const [nome, dados] of Object.entries(casos)) {
    const { doc, fimConteudo } = gerarPropostaPdf(dados, logos);
    eq(`${nome}: 1 página`, doc.getNumberOfPages(), 1);
    eq(`${nome}: conteúdo acima do rodapé`, fimConteudo <= LIMITE_CONTEUDO_MM, true);
    const bruto = doc.output();
    eq(`${nome}: assinatura com nome do usuário`, bruto.includes('Fulano de Tal'), true);
    eq(`${nome}: e-mail do usuário`, bruto.includes('fulano@omnicargo.com.br'), true);
    eq(`${nome}: telefone só se informado`, bruto.includes('90000-0000'), dados.assinatura.telefone !== '');
    if (saida) writeFileSync(join(saida, `proposta-${nome}.pdf`), Buffer.from(doc.output('arraybuffer')));
}

console.log(`${ok} ok, ${falhas} falha(s)`);
process.exit(falhas ? 1 : 0);

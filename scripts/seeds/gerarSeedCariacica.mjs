// Gera o SQL da carga da tabela de preço de Cariacica a partir do CSV.
//
//   node scripts/seeds/gerarSeedCariacica.mjs cariacica_tabela_preco.csv > seed_fast_cariacica.sql
//
// NÃO aplica nada: só escreve o SQL, para ser conferido e rodado à mão.
// Aceita CSV com vírgula ou ponto-e-vírgula e números em 1.234,56 ou 1234.56.
// Colunas esperadas (nomes tolerantes): destino, uf, km, veiculo, preco_venda, custo_compra.
import { readFileSync } from 'node:fs';

const ORIGEM = 'CARIACICA';
// Vocabulário do CSV -> vocabulário da tabela do Fast (o do de-para de
// equipamento, em maiúsculas). Sem isto, "Toco" do CSV não casaria com
// "TOCO" do de-para e TODA linha cairia em "destino sem preço".
const VEICULOS = { VAN: 'VAN', FIORINO: 'FIORINO', '3/4': '3/4', TOCO: 'TOCO', TRUCK: 'TRUCK' };
const ALIASES = {
    destino: ['destino', 'cidade', 'cidade_destino'],
    uf: ['uf', 'uf_destino'],
    km: ['km', 'distancia', 'distancia_km'],
    veiculo: ['veiculo', 'tipo_veiculo', 'veículo'],
    preco_venda: ['preco_venda', 'preço_venda', 'venda', 'nosso_frete'],
    custo_compra: ['custo_compra', 'custo', 'compra', 'a_pagar'],
};

const arquivo = process.argv[2];
if (!arquivo) { console.error('uso: node scripts/seeds/gerarSeedCariacica.mjs <csv>'); process.exit(2); }
const texto = readFileSync(arquivo, 'utf-8').replace(/^﻿/, '');
const linhasTxt = texto.split(/\r?\n/).filter(l => l.trim());
const sep = (linhasTxt[0].match(/;/g) || []).length > (linhasTxt[0].match(/,/g) || []).length ? ';' : ',';
const dividir = (l) => {
    const out = []; let cur = ''; let aspas = false;
    for (const ch of l) {
        if (ch === '"') aspas = !aspas;
        else if (ch === sep && !aspas) { out.push(cur); cur = ''; }
        else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim());
};
const cab = dividir(linhasTxt[0]).map(c => c.toLowerCase());
const idx = {};
for (const [campo, nomes] of Object.entries(ALIASES)) {
    const i = cab.findIndex(c => nomes.includes(c));
    if (i < 0) { console.error(`coluna "${campo}" não encontrada no cabeçalho: ${cab.join(', ')}`); process.exit(1); }
    idx[campo] = i;
}
const num = (s) => {
    const t = String(s ?? '').replace(/R\$\s*/i, '').trim();
    if (!t) return null;
    const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
    if (!Number.isFinite(n)) throw new Error(`número inválido: "${s}"`);
    return n;
};
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const erros = [];
const linhas = linhasTxt.slice(1).map((l, k) => {
    const c = dividir(l);
    const veiculoCsv = c[idx.veiculo];
    const veiculo = VEICULOS[veiculoCsv.toUpperCase().replace(/\s+/g, '')];
    if (!veiculo) erros.push(`linha ${k + 2}: veículo "${veiculoCsv}" fora de Van/Fiorino/3/4/Toco/Truck`);
    const venda = num(c[idx.preco_venda]);
    const custo = num(c[idx.custo_compra]);
    if (venda === null || custo === null) erros.push(`linha ${k + 2}: preço de venda ou custo vazio`);
    return { destino: c[idx.destino], uf: c[idx.uf].toUpperCase(), km: num(c[idx.km]), veiculo, venda, custo };
});
const chaves = new Set();
for (const l of linhas) {
    const k = `${l.destino.toUpperCase()}|${l.veiculo}`;
    if (chaves.has(k)) erros.push(`repetido: ${l.destino} × ${l.veiculo}`);
    chaves.add(k);
}
if (erros.length) { console.error(erros.join('\n')); process.exit(1); }
const destinos = new Set(linhas.map(l => l.destino.toUpperCase()));

const values = linhas.map(l => `    (${q(l.destino)}, ${q(l.uf)}, ${l.km ?? 'NULL'}, ${q(l.veiculo)}, ${l.venda.toFixed(2)}, ${l.custo.toFixed(2)})`).join(',\n');

console.log(`-- =====================================================================
-- Carga da tabela de preço do SUZANO FAST CARIACICA (origem ${ORIGEM}).
-- Gerado por scripts/seeds/gerarSeedCariacica.mjs a partir de ${arquivo}.
-- ${destinos.size} destinos, ${linhas.length} preços (destino × veículo).
--
-- ADITIVO e idempotente: só insere/atualiza linhas com origem ${ORIGEM}.
-- As linhas do FAST SP (origem GUARULHOS) não são tocadas.
--   preco_venda  -> nosso_frete (o que a Omnicargo recebe)
--   custo_compra -> a_pagar     (o que se paga ao terceiro; é o que a cotação usa)
--   sobra        =  nosso_frete − a_pagar
-- O destino é normalizado pela MESMA função do banco que o app replica
-- (fast_delivery_normaliza), que é a chave de casamento com o Excel do OTM.
-- =====================================================================
BEGIN;

-- UF do destino (coluna nova, opcional; o casamento continua pela cidade).
ALTER TABLE public.fast_delivery_destino ADD COLUMN IF NOT EXISTS uf text;

CREATE TEMP TABLE _cariacica (destino text, uf text, km numeric, tipo_veiculo text, preco_venda numeric, custo_compra numeric) ON COMMIT DROP;
INSERT INTO _cariacica VALUES
${values};

INSERT INTO public.fast_delivery_destino (origem, destino, destino_original, uf, km)
SELECT DISTINCT ON (public.fast_delivery_normaliza(destino))
       '${ORIGEM}', public.fast_delivery_normaliza(destino), destino, uf, km
FROM _cariacica
ORDER BY public.fast_delivery_normaliza(destino), km DESC NULLS LAST
ON CONFLICT (origem, destino) DO UPDATE
   SET destino_original = EXCLUDED.destino_original, uf = EXCLUDED.uf, km = EXCLUDED.km, atualizado_em = now();

INSERT INTO public.fast_delivery_preco (destino_id, tipo_veiculo, nosso_frete, a_pagar, sobra)
SELECT d.id, c.tipo_veiculo, c.preco_venda, c.custo_compra, c.preco_venda - c.custo_compra
FROM _cariacica c
JOIN public.fast_delivery_destino d
  ON d.origem = '${ORIGEM}' AND d.destino = public.fast_delivery_normaliza(c.destino)
ON CONFLICT (destino_id, tipo_veiculo) DO UPDATE
   SET nosso_frete = EXCLUDED.nosso_frete, a_pagar = EXCLUDED.a_pagar, sobra = EXCLUDED.sobra, atualizado_em = now();

-- Conferência (esperado: ${destinos.size} destinos e ${linhas.length} preços em ${ORIGEM}; GUARULHOS igual a antes)
SELECT d.origem, count(DISTINCT d.id) AS destinos, count(p.id) AS precos
FROM public.fast_delivery_destino d LEFT JOIN public.fast_delivery_preco p ON p.destino_id = d.id
GROUP BY d.origem ORDER BY d.origem;

COMMIT;`);

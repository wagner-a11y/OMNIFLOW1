#!/usr/bin/env node
// =====================================================================
// Prova de quem vê o quê na barra lateral.
//
//   node scripts/menu_papeis.mjs
//
// Roda o montarMenu() DE VERDADE com os dois papéis e confere item a item
// contra as decisões tomadas. Não relê o App.tsx com regex: executa o módulo,
// então uma trava removida por engano derruba o teste.
//
// Compila menuLateral.ts na hora (o projeto não tem runner de TS).
// =====================================================================

import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'menu-'));
let montarMenu;
try {
    execSync(`npx tsc menuLateral.ts --outDir ${dir} --module es2020 --target es2020 --moduleResolution bundler`, { stdio: 'pipe' });
    ({ montarMenu } = await import(join(dir, 'menuLateral.js')));
} finally {
    process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
}

const CTX = {
    painelTvToken: 'token-de-teste',
    emergenciaLigada: false,
    mostrarAcoesComercial: true,
    mostrarNegociacoes: true,
    mostrarLeituraEmail: false,
    mostrarCalcArmazenagem: true,
};

const achatar = (m) => {
    const out = [];
    for (const s of m.secoes) {
        for (const it of s.itens) {
            out.push({ secao: s.titulo, label: it.label, sub: null });
            for (const f of it.filhos || []) out.push({ secao: s.titulo, label: f.label, sub: it.label });
        }
    }
    for (const it of m.soltos) out.push({ secao: '(solto)', label: it.label, sub: null });
    return out;
};

const menus = {
    master: montarMenu({ ...CTX, master: true }),
    operador: montarMenu({ ...CTX, master: false }),
};

for (const [papel, m] of Object.entries(menus)) {
    console.log(`\n${'='.repeat(56)}\n  BARRA LATERAL — ${papel.toUpperCase()}\n${'='.repeat(56)}`);
    for (const s of m.secoes) {
        console.log(`  ▸ ${s.titulo}`);
        for (const it of s.itens) {
            console.log(`      ${it.label}${it.filhos ? '' : it.href ? '  (link)' : it.acao ? '  (modal)' : ''}`);
            for (const f of it.filhos || []) console.log(`          ${f.label}`);
        }
    }
    for (const it of m.soltos) console.log(`  · ${it.label}`);
    const semSecao = ['Comercial', 'Operacional', 'Cadastros', 'Configurações']
        .filter(t => !m.secoes.some(s => s.titulo === t));
    if (semSecao.length) console.log(`  [não aparece: ${semSecao.join(', ')}]`);
}

// ---------------------------------------------------------------------
// As decisões, em forma de asserção.
// ---------------------------------------------------------------------
const SO_MASTER = ['Meu CRM', 'Lixeira', 'Modo emergência', 'Configurações do sistema', 'Trocar senha'];
const DE_TODOS = [
    'Nova Cotação', 'Dashboard', 'Histórico', 'Painel TV', 'Cotações via e-mail',
    'Minha Carteira', 'Contato Diário · Análise', 'Contato Diário · Registrar',
    // As duas importações da Suzano viram filhas de "Importar Cargas Suzano".
    // "Fast Delivery" virou "Fast" ali dentro — o id 'fast-delivery' não mudou,
    // então a tela é a mesma; mudou o rótulo e o lugar. "Plantas (origem)" é de
    // todos de propósito: o operador precisa VER de onde a carga sai, mesmo sem
    // poder cadastrar (a trava de escrita é a RLS de fast_delivery_planta).
    'Acompanhamento PPFY', 'Importar Cargas Suzano', 'Fast', 'Demais Plantas', 'Plantas (origem)',
    'Cadastro Motorista', 'Cadastro Veículo', 'Cadastro Conjunto',
    // Calculadora de Armazenagem: todos veem (a Tabela 2 é só master dentro da tela).
    'Calculadora de Armazenagem',
];

const rotulos = Object.fromEntries(
    Object.entries(menus).map(([p, m]) => [p, new Set(achatar(m).map(x => x.label))]),
);
const erros = [];

for (const l of SO_MASTER) {
    if (!rotulos.master.has(l)) erros.push(`"${l}" sumiu do menu do master`);
    if (rotulos.operador.has(l)) erros.push(`VAZAMENTO: operador está vendo "${l}"`);
}
for (const l of DE_TODOS) {
    if (!rotulos.master.has(l)) erros.push(`"${l}" sumiu do menu do master`);
    if (!rotulos.operador.has(l)) erros.push(`"${l}" devia ser de todos e o operador não vê`);
}

// A seção Configurações só tem item de master: para o operador não pode sobrar título.
if (menus.operador.secoes.some(s => s.titulo === 'Configurações')) {
    erros.push('VAZAMENTO: operador está vendo a seção Configurações');
}
// Renomeações pedidas.
for (const velho of ['Acompanhamento', 'Cadastro Rápido', 'Funil de Faturamento']) {
    if (rotulos.master.has(velho)) erros.push(`rótulo antigo ainda no menu: "${velho}"`);
}
// Sem token do Painel TV, o item não pode aparecer nem para o master.
const semTv = montarMenu({ ...CTX, master: true, painelTvToken: null });
if (achatar(semTv).some(x => x.label === 'Painel TV')) {
    erros.push('Painel TV apareceu sem token — o link abriria quebrado');
}
// Emergência ligada precisa mudar o rótulo e marcar destaque.
const ligada = montarMenu({ ...CTX, master: true, emergenciaLigada: true });
const emg = ligada.secoes.flatMap(s => s.itens).find(i => i.id === 'emergencia');
if (emg?.label !== 'Emergência LIGADA' || !emg?.destaque) {
    erros.push('estado de emergência ligada não chega no item do menu');
}

// Limpeza de telas: as chaves escondem sem apagar, e ligar de volta restaura.
const LEITURA = 'Leitura de E-mail (teste)';
if (rotulos.master.has(LEITURA)) erros.push(`"${LEITURA}" apareceu com mostrarLeituraEmail=false`);
const comLeitura = { master: montarMenu({ ...CTX, master: true, mostrarLeituraEmail: true }), operador: montarMenu({ ...CTX, master: false, mostrarLeituraEmail: true }) };
if (!achatar(comLeitura.master).some(x => x.label === LEITURA)) erros.push(`"${LEITURA}" não volta com a chave ligada`);
if (achatar(comLeitura.operador).some(x => x.label === LEITURA)) erros.push(`VAZAMENTO: operador vê "${LEITURA}" com a chave ligada`);
const semAcoes = achatar(montarMenu({ ...CTX, master: true, mostrarAcoesComercial: false }));
for (const l of ['Ações do Comercial', 'Minha Carteira', 'Contato Diário · Análise', 'Contato Diário · Registrar', 'Acompanhamento de Negociações']) {
    if (semAcoes.some(x => x.label === l)) erros.push(`"${l}" apareceu com mostrarAcoesComercial=false`);
}
// Chave MOSTRAR_CALC_ARMAZENAGEM desligada: some para os dois.
const semArmazenagem = achatar(montarMenu({ ...CTX, master: true, mostrarCalcArmazenagem: false }));
if (semArmazenagem.some(x => x.label === 'Calculadora de Armazenagem')) erros.push('"Calculadora de Armazenagem" apareceu com mostrarCalcArmazenagem=false');
const crm = menus.master.secoes.flatMap(s => s.itens).find(i => i.id === 'crm');
if (crm?.label !== 'Cotações via e-mail') erros.push('item crm não está com o rótulo "Cotações via e-mail"');

console.log(`\n${'='.repeat(56)}`);
if (erros.length) {
    console.log('FALHOU:');
    for (const e of erros) console.log('  -', e);
    process.exit(1);
}
console.log(`OK — ${SO_MASTER.length} itens de master invisíveis ao operador,`);
console.log(`     ${DE_TODOS.length} itens visíveis aos dois, seção Configurações oculta ao operador,`);
console.log('     rótulos antigos removidos, Painel TV depende de token, emergência reflete o estado.');

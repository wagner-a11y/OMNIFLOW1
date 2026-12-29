// ============================================================================
// CALCULADORA DE ARMAZENAGEM E REENTREGA — a tela (v2).
//
// A conta e as regras moram em utils/armazenagem.ts; o banco em
// services/armazenagem.ts. Aqui só entrada, saída e navegação:
//   Calcular  → Salvar (cria ou, reaberta, edita com trava de versão)
//   Histórico → Busca no navegador → Reabrir (resultado CONGELADO, sem recalcular)
//
// SÓ MASTER: custo, coluna "a pagar" e Tabela 2. Para o operador o cálculo da
// tela é pedido sem eles e a cotação salva passa por vistaDoResultado, que os
// retira antes de renderizar. O operador vê o "a cobrar", o total, a sugestão
// e os fretes que ele mesmo digitou (para reabrir e editar).
// ============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Copy, Edit3, Eraser, History, Info, Lock, RefreshCw, Save, Search } from 'lucide-react';
import {
    calcularArmazenagem, editadoPorOutro, filtrarCotacoesArmazenagem, formatarBRL, formatarPercent, impostoTotal,
    lerNumeroBR, montarRegistroArmazenagem, numeroParaCampo, PARAMETROS_ARMAZENAGEM, ROTULO_IMPOSTO,
    textoCopiaArmazenagem, vistaDoResultado,
    type CalculoArmazenagem, type ControleInterno, type CotacaoArmazenagem, type IdentificacaoArmazenagem,
} from '../utils/armazenagem';
import { atualizarCotacaoArmazenagem, criarCotacaoArmazenagem, listarCotacoesArmazenagem } from '../services/armazenagem';

interface Props {
    ehMaster: boolean;
    usuario: { id: string; name: string };
    onFeedback: (msg: string, tipo?: 'success' | 'info' | 'error') => void;
}

const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const dataBR = (iso: string) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '—' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
};

const IDENT_VAZIA: IdentificacaoArmazenagem = { cliente: '', rota: '', dt: '', ro: '', nf: '', motorista: '', placa: '' };
const MARGEM_PADRAO = numeroParaCampo(Math.round(PARAMETROS_ARMAZENAGEM.margem * 10000) / 100);
const NUM_VAZIO = { paletes: '', m3: '', freteRetorno: '', freteReentrega: '', dias: '', margem: MARGEM_PADRAO };
type CampoNum = keyof typeof NUM_VAZIO;

const CAMPOS_IDENT: { id: keyof IdentificacaoArmazenagem; label: string }[] = [
    { id: 'cliente', label: 'Cliente' }, { id: 'rota', label: 'Rota' },
    { id: 'dt', label: 'DT' }, { id: 'ro', label: 'RO' }, { id: 'nf', label: 'NF' },
    { id: 'motorista', label: 'Motorista' }, { id: 'placa', label: 'Placa' },
];

const CAMPOS_NUM: { id: CampoNum; label: string; dica: string; tipo: 'dinheiro' | 'numero' | 'percent' }[] = [
    { id: 'paletes', label: 'Paletes', dica: 'ou informe o m³', tipo: 'numero' },
    { id: 'm3', label: 'Volume (m³)', dica: `${num(PARAMETROS_ARMAZENAGEM.m3PorPalete)} m³ por palete`, tipo: 'numero' },
    { id: 'freteRetorno', label: 'Frete retorno OPL (R$)', dica: 'custo', tipo: 'dinheiro' },
    { id: 'freteReentrega', label: 'Frete reentrega (R$)', dica: 'custo', tipo: 'dinheiro' },
    { id: 'dias', label: 'Dias de armazenagem', dica: `R$ ${num(PARAMETROS_ARMAZENAGEM.armazenagemPorPaleteDia)} por palete/dia`, tipo: 'numero' },
    { id: 'margem', label: 'Margem (%)', dica: `padrão ${MARGEM_PADRAO}%`, tipo: 'percent' },
];

const IMPOSTOS_TEXTO = `${(['icms', 'pis', 'cofins'] as const)
    .map(k => `${ROTULO_IMPOSTO[k]} ${formatarPercent(Math.round(PARAMETROS_ARMAZENAGEM.impostos[k] * 10000) / 100)}`)
    .join(' + ')} = ${formatarPercent(Math.round(impostoTotal(PARAMETROS_ARMAZENAGEM.impostos) * 10000) / 100)}`;

const inputCls = 'w-full px-3 py-2 bg-white border border-[#e5e7eb] rounded-lg text-sm text-[#111827] outline-none focus:border-[#1d6fb8]';
const labelCls = 'text-[11px] font-medium text-[#6b7280] uppercase block mb-1';
const cardCls = 'bg-white rounded-xl border border-[#e5e7eb] p-6';
const btnSec = 'flex items-center gap-1.5 px-3 py-2 bg-white border border-[#e5e7eb] rounded-lg text-sm text-[#111827] hover:bg-[#f9fafb] disabled:opacity-50';
const btnPri = 'flex items-center gap-1.5 px-4 py-2 bg-[#1d6fb8] text-white rounded-lg text-sm font-medium hover:bg-[#1a5f9e] disabled:opacity-50';
const seloMaster = <span className="text-[9px] font-medium uppercase tracking-widest text-[#4f46e5] bg-[#e0e7ff] px-2 py-0.5 rounded-md">Só master</span>;

// ---- blocos de saída (render functions, não componentes aninhados) ----------

/** Tabela 1. Master: "a pagar" x "a cobrar"; operador: só o "a cobrar". */
const tabelaCliente = (c: CalculoArmazenagem, ehMaster: boolean) => (
    <table className="w-full text-sm">
        <thead>
            <tr className="text-[10px] uppercase text-[#9ca3af]">
                <th className="text-left font-medium pb-1"></th>
                {ehMaster && <th className="text-right font-medium pb-1">A pagar</th>}
                <th className="text-right font-medium pb-1">A cobrar</th>
            </tr>
        </thead>
        <tbody>
            {c.linhas.map(l => (
                <tr key={l.id} className="border-b border-[#f3f4f6]">
                    <td className="py-2 text-[#374151]">{l.rotulo}</td>
                    {ehMaster && <td className="py-2 text-right tabular-nums text-[#6b7280]">{l.custo !== undefined ? formatarBRL(l.custo) : '—'}</td>}
                    <td className="py-2 text-right tabular-nums text-[#111827]">{formatarBRL(l.valor)}</td>
                </tr>
            ))}
            <tr>
                <td className="pt-3 font-medium text-[#111827]">TOTAL</td>
                {ehMaster && <td className="pt-3 text-right tabular-nums font-medium text-[#6b7280]">{c.controle ? formatarBRL(c.controle.custoTotal) : '—'}</td>}
                <td className="pt-3 text-right tabular-nums font-semibold text-[#111827]">{formatarBRL(c.precoFinal)}</td>
            </tr>
        </tbody>
    </table>
);

/** Tabela 2 — só é chamada para master (o operador nem tem `controle`). */
const tabelaControle = (k: ControleInterno) => (
    <div className={cardCls}>
        <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-medium text-[#111827]">Controle interno</h3>
            {seloMaster}
        </div>
        <table className="w-full text-sm">
            <tbody>
                <tr className="border-b border-[#f3f4f6]"><td className="py-2 text-[#374151]">Custo total</td><td className="py-2 text-right tabular-nums">{formatarBRL(k.custoTotal)}</td></tr>
                <tr className="border-b border-[#f3f4f6]"><td className="py-2 text-[#374151]">Margem {formatarPercent(k.margemPercent)}</td><td className="py-2 text-right tabular-nums">{formatarBRL(k.margem)}</td></tr>
                <tr className="border-b border-[#f3f4f6]"><td className="py-2 text-[#374151]">Impostos {formatarPercent(k.impostoPercent)}</td><td className="py-2 text-right tabular-nums">{formatarBRL(k.imposto)}</td></tr>
                {k.impostos.map(i => (
                    <tr key={i.id} className="border-b border-[#f3f4f6] text-xs">
                        <td className="py-1.5 pl-4 text-[#6b7280]">{i.rotulo} {formatarPercent(i.percent)}</td>
                        <td className="py-1.5 text-right tabular-nums text-[#6b7280]">{formatarBRL(i.valor)}</td>
                    </tr>
                ))}
                <tr><td className="pt-3 font-medium text-[#111827]">Preço final</td><td className="pt-3 text-right tabular-nums font-semibold">{formatarBRL(k.precoFinal)}</td></tr>
            </tbody>
        </table>
    </div>
);

const sugestao = (v: number) => (
    <div className="mt-4 px-3 py-2.5 bg-[#f0f7ff] border border-[#cfe3f6] rounded-lg flex items-center justify-between text-sm">
        <span className="text-[#1d6fb8]">Sugestão de envio (redondo)</span>
        <span className="font-semibold tabular-nums text-[#1d6fb8]">{formatarBRL(v)}</span>
    </div>
);

const listaAssumido = (itens: string[]) => itens.length > 0 && (
    <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
        <p className="text-xs font-medium text-amber-800 mb-1.5 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Assumido</p>
        <ul className="text-xs text-amber-800 space-y-1 list-disc pl-5">{itens.map(a => <li key={a}>{a}</li>)}</ul>
    </div>
);

const linhaIdent = (ident: IdentificacaoArmazenagem) => {
    const partes = CAMPOS_IDENT.filter(c => ident[c.id].trim()).map(c => `${c.label}: ${ident[c.id].trim()}`);
    return partes.length > 0 && <p className="text-xs text-[#6b7280] mb-3">{partes.join(' · ')}</p>;
};

// ---- componente -------------------------------------------------------------

export const CalculadoraArmazenagem: React.FC<Props> = ({ ehMaster, usuario, onFeedback }) => {
    const [aba, setAba] = useState<'calcular' | 'historico'>('calcular');
    const [ident, setIdent] = useState<IdentificacaoArmazenagem>(IDENT_VAZIA);
    const [campos, setCampos] = useState(NUM_VAZIO);
    /** Reaberta para edição: grava por cima, com a versão que foi aberta. */
    const [editando, setEditando] = useState<{ id: string; numero: string; versao: number } | null>(null);
    /** Cotação salva sendo vista CONGELADA. */
    const [aberta, setAberta] = useState<CotacaoArmazenagem | null>(null);
    const [lista, setLista] = useState<CotacaoArmazenagem[] | null>(null);
    const [busca, setBusca] = useState('');
    const [carregando, setCarregando] = useState(false);
    const [salvando, setSalvando] = useState(false);

    const lidos = useMemo(() => ({
        paletes: lerNumeroBR(campos.paletes),
        m3: lerNumeroBR(campos.m3),
        freteRetorno: lerNumeroBR(campos.freteRetorno),
        freteReentrega: lerNumeroBR(campos.freteReentrega),
        dias: lerNumeroBR(campos.dias),
    }), [campos]);
    const margemLida = lerNumeroBR(campos.margem);

    // Tela: só master pede custo e Tabela 2.
    const r = useMemo(
        () => calcularArmazenagem(lidos, { incluirControle: ehMaster, margemPercent: margemLida }),
        [lidos, ehMaster, margemLida],
    );

    // O App recria onFeedback a cada render: guardado em ref para o efeito do
    // histórico não disparar a busca de novo a cada render.
    const feedbackRef = useRef(onFeedback);
    feedbackRef.current = onFeedback;
    const buscando = useRef(false);

    const recarregar = useCallback(async () => {
        if (buscando.current) return;
        buscando.current = true;
        setCarregando(true);
        const l = await listarCotacoesArmazenagem();
        buscando.current = false;
        setCarregando(false);
        if (!l) { feedbackRef.current('Não foi possível carregar o histórico.', 'error'); return; }
        setLista(l);
    }, []);

    useEffect(() => { if (aba === 'historico' && lista === null) recarregar(); }, [aba, lista, recarregar]);

    const filtradas = useMemo(() => filtrarCotacoesArmazenagem(lista ?? [], busca), [lista, busca]);

    const limpar = () => { setIdent(IDENT_VAZIA); setCampos(NUM_VAZIO); setEditando(null); };

    const copiar = (texto: string) => {
        navigator.clipboard.writeText(texto).then(
            () => onFeedback('Copiado!'),
            () => onFeedback('Não foi possível copiar.', 'error'),
        );
    };

    const salvar = async () => {
        if (!r.ok || salvando) return;
        // Para GRAVAR, o cálculo é o completo (custo + Tabela 2), para o master
        // reabrir depois. Ele vai direto para o banco: a tela do operador não o mostra.
        const completo = calcularArmazenagem(lidos, { incluirControle: true, margemPercent: margemLida });
        if (!completo.ok) return;
        const { ok: _ok, ...calculo } = completo;
        const reg = montarRegistroArmazenagem(ident, lidos, calculo);
        setSalvando(true);
        try {
            const res = editando
                ? await atualizarCotacaoArmazenagem(editando.id, editando.versao, reg)
                : await criarCotacaoArmazenagem(usuario.id, reg);
            if (!res.ok) { onFeedback(res.erro, 'error'); return; }
            onFeedback(res.duplicata ? `Já estava salva: ${res.cotacao.numero}.` : `Cotação ${res.cotacao.numero} salva.`, res.duplicata ? 'info' : 'success');
            setEditando(null);
            setAberta(res.cotacao);
            setLista(prev => prev ? [res.cotacao, ...prev.filter(c => c.id !== res.cotacao.id)] : prev);
        } finally {
            setSalvando(false);
        }
    };

    const podeEditar = (c: CotacaoArmazenagem) => ehMaster || c.criadoPor === usuario.id;

    const editar = (c: CotacaoArmazenagem) => {
        setIdent({ ...c.ident });
        setCampos({
            paletes: numeroParaCampo(c.entrada.paletes), m3: numeroParaCampo(c.entrada.m3),
            freteRetorno: numeroParaCampo(c.entrada.freteRetorno), freteReentrega: numeroParaCampo(c.entrada.freteReentrega),
            dias: numeroParaCampo(c.entrada.dias), margem: numeroParaCampo(c.margemPercent),
        });
        setEditando({ id: c.id, numero: c.numero, versao: c.versao });
        setAberta(null);
        setAba('calcular');
    };

    // ---- vista congelada --------------------------------------------------
    if (aberta) {
        const v = vistaDoResultado(aberta.resultado, ehMaster);
        const outro = editadoPorOutro(aberta);
        const e = aberta.entrada;
        const dados: [string, string][] = [
            ['Paletes', e.paletes !== null ? num(e.paletes) : '—'],
            ['Volume (m³)', e.m3 !== null ? num(e.m3) : '—'],
            ['Frete retorno OPL', e.freteRetorno !== null ? formatarBRL(e.freteRetorno) : 'não informado'],
            ['Frete reentrega', e.freteReentrega !== null ? formatarBRL(e.freteReentrega) : 'não informado'],
            ['Dias de armazenagem', e.dias !== null ? num(e.dias) : 'não informado'],
            ['Margem usada', formatarPercent(aberta.margemPercent)],
        ];
        return (
            <div className="space-y-6">
                <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => { setAberta(null); setAba('historico'); }} className={btnSec}><ArrowLeft className="w-4 h-4" /> Histórico</button>
                    <div className="flex-1" />
                    <button onClick={() => copiar(textoCopiaArmazenagem(aberta.ident, v, aberta.numero))} className={btnSec}><Copy className="w-4 h-4" /> Copiar texto</button>
                    {podeEditar(aberta) && <button onClick={() => editar(aberta)} className={btnPri}><Edit3 className="w-4 h-4" /> Editar</button>}
                </div>
                <div className="flex items-start gap-2 text-xs text-[#6b7280]">
                    <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    <span>
                        <strong className="text-[#111827]">{aberta.numero}</strong> — resultado congelado como foi salvo ({dataBR(aberta.criadoEm)}, {aberta.criadoPorNome || '—'}
                        {outro ? `; editado por ${outro} em ${dataBR(aberta.atualizadoEm)}` : ''}). Não é recalculado ao reabrir.
                    </span>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <section className={`${cardCls} space-y-3`}>
                        <h3 className="text-sm font-medium text-[#111827]">Dados informados</h3>
                        {linhaIdent(aberta.ident)}
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                            {dados.map(([k, val]) => (
                                <React.Fragment key={k}><dt className="text-[#6b7280]">{k}</dt><dd className="text-right tabular-nums text-[#111827]">{val}</dd></React.Fragment>
                            ))}
                        </dl>
                    </section>
                    <section className="space-y-6">
                        <div className={cardCls}>
                            <h3 className="text-sm font-medium text-[#111827] mb-3">{ehMaster ? 'Extrato: a pagar x a cobrar' : 'Preço ao cliente (all in)'}</h3>
                            {tabelaCliente(v, ehMaster)}
                            {sugestao(v.sugestaoEnvio)}
                        </div>
                        {ehMaster && v.controle && tabelaControle(v.controle)}
                        {listaAssumido(v.assumido)}
                    </section>
                </div>
            </div>
        );
    }

    // ---- abas -------------------------------------------------------------
    const abas = (
        <div className="flex gap-1 border-b border-[#e5e7eb]">
            {([['calcular', 'Calcular'], ['historico', 'Histórico']] as const).map(([id, rot]) => (
                <button key={id} onClick={() => setAba(id)}
                    className={`px-4 py-2 text-sm -mb-px border-b-2 ${aba === id ? 'border-[#1d6fb8] text-[#1d6fb8] font-medium' : 'border-transparent text-[#6b7280] hover:text-[#111827]'}`}>
                    {id === 'historico' && <History className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />}{rot}
                </button>
            ))}
        </div>
    );

    if (aba === 'historico') {
        return (
            <div className="space-y-4">
                {abas}
                <div className="flex items-center gap-2">
                    <div className="relative flex-1 max-w-md">
                        <Search className="w-4 h-4 text-[#9ca3af] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por número, cliente, rota, DT, RO, NF, motorista ou placa"
                            className={`${inputCls} pl-9`} aria-label="Buscar cotações de armazenagem" />
                    </div>
                    <button onClick={recarregar} disabled={carregando} className={btnSec}><RefreshCw className={`w-4 h-4 ${carregando ? 'animate-spin' : ''}`} /> Atualizar</button>
                </div>
                <div className="bg-white rounded-xl border border-[#e5e7eb] overflow-hidden">
                    <table className="w-full text-sm">
                        <thead className="bg-[#f9fafb] text-[10px] uppercase text-[#6b7280]">
                            <tr>
                                <th className="text-left font-medium px-4 py-2.5">Número</th>
                                <th className="text-left font-medium px-4 py-2.5">Cliente</th>
                                <th className="text-left font-medium px-4 py-2.5">Rota</th>
                                <th className="text-left font-medium px-4 py-2.5">DT</th>
                                <th className="text-left font-medium px-4 py-2.5">Data</th>
                                <th className="text-right font-medium px-4 py-2.5">Preço ao cliente</th>
                                <th className="px-4 py-2.5"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {lista === null && <tr><td colSpan={7} className="px-4 py-6 text-center text-[#9ca3af]">{carregando ? 'Carregando...' : '—'}</td></tr>}
                            {lista !== null && filtradas.length === 0 && (
                                <tr><td colSpan={7} className="px-4 py-6 text-center text-[#9ca3af]">{lista.length ? 'Nada encontrado nessa busca.' : 'Nenhuma cotação de armazenagem salva ainda.'}</td></tr>
                            )}
                            {filtradas.map(c => {
                                const outro = editadoPorOutro(c);
                                return (
                                    <tr key={c.id} className="border-t border-[#f3f4f6] hover:bg-[#f9fafb]">
                                        <td className="px-4 py-2.5 font-medium text-[#111827] whitespace-nowrap">{c.numero}</td>
                                        <td className="px-4 py-2.5 text-[#374151]">{c.ident.cliente || '—'}</td>
                                        <td className="px-4 py-2.5 text-[#374151]">{c.ident.rota || '—'}</td>
                                        <td className="px-4 py-2.5 text-[#374151]">{c.ident.dt || '—'}</td>
                                        <td className="px-4 py-2.5 text-[#6b7280] whitespace-nowrap">
                                            {dataBR(c.criadoEm)}
                                            <span className="block text-[10px] text-[#9ca3af]">{c.criadoPorNome || '—'}{outro ? ` · editado por ${outro}` : ''}</span>
                                        </td>
                                        <td className="px-4 py-2.5 text-right tabular-nums font-medium text-[#111827] whitespace-nowrap">{formatarBRL(c.precoFinal)}</td>
                                        <td className="px-4 py-2.5 text-right"><button onClick={() => setAberta(c)} className="text-xs text-[#1d6fb8] hover:underline">Abrir</button></td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
        );
    }

    // ---- calcular ---------------------------------------------------------
    return (
        <div className="space-y-6">
            {abas}
            {editando && (
                <div className="px-3 py-2 bg-[#f0f7ff] border border-[#cfe3f6] rounded-lg text-xs text-[#1d6fb8] flex items-center justify-between">
                    <span>Editando <strong>{editando.numero}</strong>. Salvar grava por cima (recalculado com os parâmetros atuais).</span>
                    <button onClick={limpar} className="underline">Cancelar edição</button>
                </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* ENTRADA */}
                <section className={`${cardCls} space-y-5`}>
                    <div className="flex items-center justify-between">
                        <h3 className="text-sm font-medium text-[#111827]">Dados da operação</h3>
                        <button onClick={limpar} className="flex items-center gap-1.5 text-xs text-[#6b7280] hover:text-[#111827]"><Eraser className="w-3.5 h-3.5" /> Limpar</button>
                    </div>
                    <div>
                        <p className="text-[11px] text-[#9ca3af] mb-2">Identificação (não entra no cálculo)</p>
                        <div className="grid grid-cols-2 gap-3">
                            {CAMPOS_IDENT.map(c => (
                                <div key={c.id} className={c.id === 'cliente' || c.id === 'rota' ? 'col-span-2 sm:col-span-1' : ''}>
                                    <label htmlFor={`arm-${c.id}`} className={labelCls}>{c.label}</label>
                                    <input id={`arm-${c.id}`} value={ident[c.id]} onChange={e => setIdent(v => ({ ...v, [c.id]: e.target.value }))} className={inputCls} />
                                </div>
                            ))}
                        </div>
                    </div>
                    <div>
                        <p className="text-[11px] text-[#9ca3af] mb-2">Cálculo</p>
                        <div className="grid grid-cols-2 gap-3">
                            {CAMPOS_NUM.map(c => {
                                const lido = c.id === 'margem' ? margemLida : lidos[c.id];
                                const invalido = campos[c.id].trim() !== '' && lido === null;
                                const texto = invalido ? 'Número inválido'
                                    : lido === null ? c.dica
                                        : c.tipo === 'dinheiro' ? `Lido: ${formatarBRL(lido)}`
                                            : c.tipo === 'percent' ? `Lido: ${formatarPercent(lido)}` : `Lido: ${num(lido)}`;
                                return (
                                    <div key={c.id}>
                                        <label htmlFor={`arm-${c.id}`} className={labelCls}>{c.label}</label>
                                        <input id={`arm-${c.id}`} inputMode="decimal" value={campos[c.id]}
                                            onChange={e => setCampos(v => ({ ...v, [c.id]: e.target.value }))}
                                            className={`${inputCls} ${invalido ? 'border-red-400' : ''}`} />
                                        <p className={`text-[10px] mt-1 ${invalido ? 'text-red-600' : 'text-[#9ca3af]'}`}>{texto}</p>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                    <p className="text-[10px] text-[#9ca3af] flex items-start gap-1.5">
                        <Info className="w-3 h-3 mt-0.5 shrink-0" />
                        <span>
                            Impostos: {IMPOSTOS_TEXTO}. Manuseio R$ {num(PARAMETROS_ARMAZENAGEM.manuseioDescargaPorPalete)}/palete na descarga
                            e R$ {num(PARAMETROS_ARMAZENAGEM.manuseioCargaPorPalete)}/palete na carga.
                        </span>
                    </p>
                </section>

                {/* SAÍDA */}
                <section className="space-y-6">
                    {!r.ok ? (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-sm text-amber-800 flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{r.mensagem}
                        </div>
                    ) : (
                        <>
                            <div className={cardCls}>
                                <h3 className="text-sm font-medium text-[#111827] mb-1">{ehMaster ? 'Extrato: a pagar x a cobrar' : 'Preço ao cliente (all in)'}</h3>
                                {linhaIdent(ident)}
                                {tabelaCliente(r, ehMaster)}
                                {sugestao(r.sugestaoEnvio)}
                                <div className="flex gap-2 mt-4">
                                    <button onClick={salvar} disabled={salvando} className={btnPri}>
                                        <Save className="w-4 h-4" /> {salvando ? 'Salvando...' : editando ? `Salvar ${editando.numero}` : 'Salvar cotação'}
                                    </button>
                                    <button onClick={() => copiar(textoCopiaArmazenagem(ident, r, editando?.numero))} className={btnSec}><Copy className="w-4 h-4" /> Copiar texto</button>
                                </div>
                            </div>
                            {/* TABELA 2 — só master: para o operador r.controle é null e nada é montado. */}
                            {ehMaster && r.controle && tabelaControle(r.controle)}
                            {listaAssumido(r.assumido)}
                        </>
                    )}
                </section>
            </div>
        </div>
    );
};

export default CalculadoraArmazenagem;

import React, { useState } from 'react';
import { FileDown, X } from 'lucide-react';
import type { ModalidadeProposta } from '../services/propostaPdf';

export interface OpcoesProposta {
    modalidade: ModalidadeProposta;
    quantidadeViagens: number;
    telefone: string;
}

interface Props {
    nomeUsuario: string;
    emailUsuario: string;
    /** Telefone inicial: o do cadastro, se existir; senão o último digitado nesta sessão; senão vazio. */
    telefoneInicial: string;
    gerando: boolean;
    onGerar: (opcoes: OpcoesProposta) => void;
    onFechar: () => void;
}

/** Escolhas feitas na hora de gerar a proposta: modalidade, quantidade e telefone da assinatura. */
const GerarPropostaModal: React.FC<Props> = ({ nomeUsuario, emailUsuario, telefoneInicial, gerando, onGerar, onFechar }) => {
    const [modalidade, setModalidade] = useState<ModalidadeProposta>('pontual');
    const [quantidade, setQuantidade] = useState('1');
    const [telefone, setTelefone] = useState(telefoneInicial);

    const qtd = parseInt(quantidade, 10);
    const qtdValida = Number.isFinite(qtd) && qtd >= 1;
    const podeGerar = !gerando && (modalidade === 'recorrente' || qtdValida);

    const opcao = (valor: ModalidadeProposta, titulo: string, desc: string) => (
        <label className={`flex-1 cursor-pointer rounded-lg border px-3 py-2.5 text-xs transition-colors ${modalidade === valor ? 'border-[#1d6fb8] bg-[#eff6ff]' : 'border-[#e5e7eb] hover:bg-[#f9fafb]'}`}>
            <input type="radio" name="modalidade-proposta" className="sr-only" checked={modalidade === valor} onChange={() => setModalidade(valor)} />
            <span className="block font-semibold text-[#111827]">{titulo}</span>
            <span className="block text-[#6b7280] mt-0.5">{desc}</span>
        </label>
    );

    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" onClick={onFechar}>
            <div className="w-full max-w-md rounded-xl bg-white shadow-xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between border-b border-[#e5e7eb] px-5 py-3">
                    <h3 className="text-sm font-semibold text-[#111827]">Gerar proposta comercial</h3>
                    <button onClick={onFechar} className="text-[#6b7280] hover:text-[#111827]" aria-label="Fechar"><X className="w-4 h-4" /></button>
                </div>
                <div className="space-y-4 px-5 py-4">
                    <div>
                        <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-[#6b7280]">Modalidade</p>
                        <div className="flex gap-2">
                            {opcao('pontual', 'Pontual', 'Valor total do serviço')}
                            {opcao('recorrente', 'Recorrente', 'Valor por embarque, sem prazo de término')}
                        </div>
                    </div>
                    {modalidade === 'pontual' && (
                        <label className="block">
                            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-[#6b7280]">Quantidade de viagens</span>
                            <input type="number" min={1} step={1} value={quantidade} onChange={e => setQuantidade(e.target.value)}
                                className="w-28 rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:border-[#1d6fb8] focus:outline-none" />
                            {qtdValida && qtd > 1 && <span className="ml-2 text-[11px] text-[#6b7280]">o total sai valor da cotação × {qtd}</span>}
                        </label>
                    )}
                    <div>
                        <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-[#6b7280]">Assinatura</p>
                        <p className="text-xs text-[#111827]">{nomeUsuario}</p>
                        <p className="text-xs text-[#1d6fb8]">{emailUsuario}</p>
                        <input type="tel" value={telefone} onChange={e => setTelefone(e.target.value)} placeholder="Telefone (opcional)"
                            className="mt-2 w-full rounded-lg border border-[#e5e7eb] px-3 py-2 text-sm focus:border-[#1d6fb8] focus:outline-none" />
                    </div>
                </div>
                <div className="flex justify-end gap-2 border-t border-[#e5e7eb] px-5 py-3">
                    <button onClick={onFechar} className="rounded-lg border border-[#e5e7eb] px-4 py-2 text-xs font-medium text-[#111827] hover:bg-[#f9fafb]">Cancelar</button>
                    <button disabled={!podeGerar}
                        onClick={() => onGerar({ modalidade, quantidadeViagens: qtdValida ? qtd : 1, telefone: telefone.trim() })}
                        className="flex items-center gap-1.5 rounded-lg bg-[#1d6fb8] px-4 py-2 text-xs font-medium text-white hover:bg-[#185f9e] disabled:opacity-50 disabled:cursor-not-allowed">
                        <FileDown className="w-3.5 h-3.5" /> {gerando ? 'Gerando…' : 'Gerar PDF'}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default GerarPropostaModal;

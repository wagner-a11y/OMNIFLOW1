import React, { useState } from 'react';
import {
    FRETEBRAS_BOT_NUMERO, mensagemFretebras, pendenciasFretebras, podePublicarFretebras, urlFretebras, veiculoFretebras,
} from '../utils/fretebras';

interface Props {
    origem: string;
    destino: string;
    veiculo: string;
    /** "Tipo da Mercadoria" da calculadora. */
    produto: string;
    /** "Peso KG" da calculadora, já em número. */
    pesoKg: number;
    /** Pré-preenche o valor quando o operador troca "Combinar" por número. */
    pisoAntt: number | null;
}

/**
 * "Publicar no Fretebras": abre o WhatsApp do bot com a oferta preenchida.
 * Não envia nada — o operador revisa no WhatsApp e manda.
 */
const BotaoFretebras: React.FC<Props> = ({ origem, destino, veiculo, produto, pesoKg, pisoAntt }) => {
    const [aberto, setAberto] = useState(false);
    // Clicou com produto/peso faltando: mostra o aviso em vez de abrir o modal.
    const [avisoPendencia, setAvisoPendencia] = useState(false);
    const pendencias = pendenciasFretebras({ produto, pesoKg });
    const [usarValor, setUsarValor] = useState(false);
    const [valor, setValor] = useState('');

    const habilitado = podePublicarFretebras({ origem, destino, veiculo });
    const motivo = !origem.trim() || !destino.trim()
        ? 'Preencha origem e destino'
        : veiculoFretebras(veiculo) === null
            ? `${veiculo || 'Veículo'} não se publica no Fretebras`
            : 'Abre o WhatsApp do Fretebras com a oferta preenchida';

    const numero = Number(valor.replace(/\./g, '').replace(',', '.'));
    const frete = usarValor && Number.isFinite(numero) && numero > 0 ? numero : null;
    const mensagem = mensagemFretebras({ origem, destino, veiculo, frete, produto, pesoKg });

    const abrir = () => {
        // Produto e peso são obrigatórios: sem eles o WhatsApp não abre.
        if (pendencias.length > 0) { setAvisoPendencia(true); return; }
        setAvisoPendencia(false);
        setUsarValor(false);
        setValor(pisoAntt !== null && pisoAntt > 0 ? pisoAntt.toFixed(2).replace('.', ',') : '');
        setAberto(true);
    };

    return (
        <>
            <button
                type="button"
                onClick={abrir}
                disabled={!habilitado}
                title={motivo}
                className="w-full mt-2 py-2.5 rounded-lg font-medium text-xs flex items-center justify-center gap-1.5 transition-colors bg-white border border-orange-300 text-orange-700 hover:bg-orange-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
                Publicar no Fretebras
            </button>

            {/* Some sozinho quando o operador preenche o que faltava. */}
            {avisoPendencia && pendencias.length > 0 && (
                <p role="alert" className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                    Para publicar no Fretebras, preencha {pendencias.includes('produto') && pendencias.includes('peso')
                        ? 'o Tipo da Mercadoria e o Peso (kg)'
                        : pendencias.includes('produto') ? 'o Tipo da Mercadoria' : 'o Peso (kg)'} na calculadora.
                </p>
            )}

            {aberto && mensagem && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setAberto(false)}>
                    <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
                        <h3 className="text-sm font-semibold text-[#111827]">Publicar no Fretebras</h3>
                        <p className="mt-1 text-xs text-[#6b7280]">
                            Abre o WhatsApp do bot ({FRETEBRAS_BOT_NUMERO}) com a oferta abaixo. Revise e envie por lá — nada é enviado daqui.
                        </p>

                        <div className="mt-4 flex items-center gap-3 text-xs">
                            <span className="font-medium text-[#111827]">Frete a pagar:</span>
                            <label className="flex items-center gap-1">
                                <input type="radio" checked={!usarValor} onChange={() => setUsarValor(false)} /> Combinar
                            </label>
                            <label className="flex items-center gap-1">
                                <input type="radio" checked={usarValor} onChange={() => setUsarValor(true)} /> Valor
                            </label>
                            {usarValor && (
                                <input
                                    type="text"
                                    inputMode="decimal"
                                    value={valor}
                                    onChange={e => setValor(e.target.value)}
                                    placeholder="0,00"
                                    className="w-28 rounded border border-[#e5e7eb] px-2 py-1"
                                />
                            )}
                        </div>
                        {usarValor && pisoAntt !== null && pisoAntt > 0 && (
                            <p className="mt-1 text-[11px] text-[#6b7280]">Pré-preenchido com o piso ANTT; edite à vontade.</p>
                        )}

                        <pre className="mt-4 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-3 text-[11px] text-[#111827]">{mensagem}</pre>

                        <div className="mt-4 flex justify-end gap-2">
                            <button type="button" onClick={() => setAberto(false)} className="rounded-lg border border-[#e5e7eb] px-3 py-2 text-xs">Cancelar</button>
                            <a
                                href={urlFretebras(mensagem)}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => setAberto(false)}
                                className="rounded-lg bg-[#25D366] px-3 py-2 text-xs font-medium text-white hover:opacity-90"
                            >
                                Abrir WhatsApp
                            </a>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default BotaoFretebras;

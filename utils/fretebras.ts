/**
 * "Publicar no Fretebras": monta a mensagem padrão do bot do Fretebras no
 * WhatsApp a partir da cotação. Só client-side — abre o wa.me numa aba nova com
 * o texto preenchido; quem revisa e envia é o operador. Nada é enviado daqui.
 */

/** Bot "Fretebras Fretes" no WhatsApp. */
export const FRETEBRAS_BOT_NUMERO = '5511932945457';

export const CARROCERIA_PADRAO_FRETEBRAS = 'Sider, Baú';

export interface VeiculoFretebras {
    /** Texto do campo VEÍCULO da mensagem. */
    veiculo: string;
    /** Sobrepõe o CARROCERIA padrão só neste veículo. */
    carroceria?: string;
}

/**
 * De-para OmniFlow -> Fretebras, confirmado pelo Wagner (18/12/2026).
 * `null` = não se publica no Fretebras (o botão fica desabilitado).
 * Para ajustar a grafia de uma categoria do Fretebras, mude SÓ a string aqui.
 */
export const VEICULO_FRETEBRAS: Readonly<Record<string, VeiculoFretebras | null>> = {
    'Fiorino': { veiculo: 'Fiorino' },
    'Van': { veiculo: 'VLC' },
    'HR': { veiculo: 'VLC' },
    'VUC': { veiculo: '3/4' },
    '3/4': { veiculo: '3/4' },
    'Toco': { veiculo: 'Toco' },
    'Truck': { veiculo: 'Truck' },
    'Bitruck': { veiculo: 'Bitruck' },
    'Carreta Simples': { veiculo: 'Carreta, Carreta LS, Vanderleia' },
    'Carreta LS': { veiculo: 'Carreta LS' },
    'Carreta Vanderleia': { veiculo: 'Vanderleia' },
    // Se a categoria no site tiver outra grafia, ajustar aqui.
    'Carreta 4º eixo': { veiculo: 'Carreta 4 Eixos' },
    'Rodotrem': { veiculo: 'Rodotrem' },
    'Prancha': { veiculo: 'Carreta LS, Vanderleia', carroceria: 'Prancha' },
    // Não é rodoviário.
    'Aéreo': null,
};

/**
 * "Cidade, UF" / "Cidade/UF" / "Cidade - UF" / "..., Brasil" -> "Cidade - UF".
 * Sem UF reconhecível, devolve o texto limpo como veio (o operador corrige no WhatsApp).
 */
export function cidadeUf(texto: string): string {
    const limpo = (texto || '').trim().replace(/[\s,/-]+(brasil|brazil)$/i, '').trim();
    const m = limpo.match(/^(.*?)[\s]*[,/-][\s]*([A-Za-z]{2})$/);
    if (!m) return limpo;
    // Endereço completo ("Rua X, 10, Aracruz, ES"): a cidade é o último pedaço.
    const cidade = m[1].split(',').pop()?.trim() || m[1].trim();
    return `${cidade} - ${m[2].toUpperCase()}`;
}

export interface DadosFretebras {
    origem: string;
    destino: string;
    /** Nome oficial do veículo na calculadora (VehicleType). */
    veiculo: string;
    /** null = "Combinar". Número vai com ponto decimal (10233.46). */
    frete: number | null;
    /** "Tipo da Mercadoria" da calculadora (merchandiseType). Obrigatório para publicar. */
    produto: string;
    /** "Peso KG" da calculadora, já em número. Obrigatório (> 0) para publicar. */
    pesoKg: number;
}

/** Texto padrão da forma de pagamento: o operador edita no WhatsApp se for outra. */
export const PAGAMENTO_PADRAO_FRETEBRAS = 'Pix';

export type PendenciaFretebras = 'produto' | 'peso';

/**
 * O que falta na calculadora para publicar. Vazio = pode publicar.
 * O botão continua clicável; com pendência, mostra o aviso em vez de abrir o WhatsApp.
 */
export function pendenciasFretebras(d: Pick<DadosFretebras, 'produto' | 'pesoKg'>): PendenciaFretebras[] {
    const falta: PendenciaFretebras[] = [];
    if (!(d.produto || '').trim()) falta.push('produto');
    if (!(Number.isFinite(d.pesoKg) && d.pesoKg > 0)) falta.push('peso');
    return falta;
}

/** Peso em kg, sem separador de milhar; decimal com ponto, como o frete (12000 / 1250.5). */
export function pesoTexto(kg: number): string {
    return `${Number.isInteger(kg) ? String(kg) : String(Number(kg.toFixed(2)))} kg`;
}

/** Veículo publicável? Devolve o mapeamento, ou null (sem mapeamento / Aéreo). */
export function veiculoFretebras(veiculo: string): VeiculoFretebras | null {
    return VEICULO_FRETEBRAS[veiculo] ?? null;
}

/** Botão habilita só com origem, destino e um veículo publicável. */
export function podePublicarFretebras(d: Pick<DadosFretebras, 'origem' | 'destino' | 'veiculo'>): boolean {
    return !!d.origem.trim() && !!d.destino.trim() && veiculoFretebras(d.veiculo) !== null;
}

export function freteTexto(frete: number | null): string {
    return frete !== null && Number.isFinite(frete) && frete > 0 ? frete.toFixed(2) : 'Combinar';
}

/** Mensagem no formato exato do bot. null quando não dá para publicar (inclui produto/peso faltando). */
export function mensagemFretebras(d: DadosFretebras): string | null {
    if (!podePublicarFretebras(d)) return null;
    if (pendenciasFretebras(d).length > 0) return null;
    const v = veiculoFretebras(d.veiculo);
    if (!v) return null;
    return [
        'Oferta a publicar:',
        '',
        `ORIGEM (Obrigatório CIDADE/UF): ${cidadeUf(d.origem)}`,
        `DESTINO (Obrigatório CIDADE/UF): ${cidadeUf(d.destino)}`,
        `PRODUTO (Obrigatório): ${d.produto.trim()}`,
        `PESO: ${pesoTexto(d.pesoKg)}`,
        `FRETE A PAGAR: ${freteTexto(d.frete)}`,
        `PAGAMENTO: ${PAGAMENTO_PADRAO_FRETEBRAS}`,
        `VEÍCULO: ${v.veiculo}`,
        `CARROCERIA: ${v.carroceria ?? CARROCERIA_PADRAO_FRETEBRAS}`,
        'RASTREADA: Não',
        'LONA: Não',
        'OBS: Pedágio, Tag',
    ].join('\n');
}

export function urlFretebras(mensagem: string): string {
    return `https://wa.me/${FRETEBRAS_BOT_NUMERO}?text=${encodeURIComponent(mensagem)}`;
}

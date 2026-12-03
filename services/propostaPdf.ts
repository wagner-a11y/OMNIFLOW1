// =====================================================================
// PROPOSTA COMERCIAL (PDF de uma página) gerada pela Calculadora de Frete
// =====================================================================
// Sem React e sem Supabase: recebe os dados já prontos e devolve o jsPDF.
// Assim o mesmo código roda no app (botão "PDF Comercial") e no `npm test`,
// que gera as duas modalidades e confere que cabem em uma página.
//
// Não calcula nada: o valor por viagem é o `finalFreight` da cotação.
// =====================================================================
import { jsPDF, GState } from 'jspdf';

export type ModalidadeProposta = 'pontual' | 'recorrente';

export interface AssinaturaProposta {
    nome: string;
    email: string;
    /** Pode vir vazio: aí a assinatura mostra só o e-mail. */
    telefone: string;
}

export interface DadosProposta {
    cliente: string;
    data: string;          // já formatada (dd/mm/aaaa)
    cotacao: string;       // número da proposta ou "NOVA"
    origem: string;
    destino: string;
    veiculo: string;
    mercadoria: string;
    prazoColeta: string;
    /** null = sem prazo informado; 0 = à vista. */
    prazoPagamentoDias: number | null;
    /** Valor da cotação (por viagem). */
    valorViagem: number;
    modalidade: ModalidadeProposta;
    /** Só usado na modalidade pontual. */
    quantidadeViagens: number;
    /** Linhas "Item: R$ X" quando a composição é aberta ao cliente; null = fechada. */
    composicao: string[] | null;
    assinatura: AssinaturaProposta;
}

export interface LogoProposta {
    imagem: HTMLImageElement | Uint8Array;
    formato: 'PNG' | 'JPEG';
    largura: number;
    altura: number;
}

export interface LogosProposta {
    completa: LogoProposta | null;
    icone: LogoProposta | null;
}

const COR_PRIMARIA = '#1d6fb8';
const COR_CINZA = '#64748b';
export const CNPJ_RECEBEDOR = '51.653.821/0001-68';

export const TEXTO_INCLUSO = 'Incluso no valor: frete, pedágio, seguro da carga e demais custos operacionais.';
export const TEXTO_MODALIDADE = 'Modalidade: transporte rodoviário dedicado, não incluso carga e descarga.';
export const DIFERENCIAIS = ['Atendimento personalizado', 'Eficiência logística', 'Cobertura nacional', 'Sustentabilidade'] as const;
export const TEXTO_VALIDADE_RECORRENTE = 'Validade da tabela: enquanto mantidas as condições operacionais e o preço de referência do diesel.';
export const TEXTO_REAJUSTE_RECORRENTE = 'Reajuste: o valor poderá ser revisado em caso de variação relevante do diesel ou do piso mínimo ANTT.';
export const TEXTO_RECORRENTE_OBJETO = 'Modalidade de contratação: Por embarque — demanda recorrente, sem prazo de término';

const moeda = (n: number): string => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Quantidade saneada: inteiro >= 1. */
export const normalizarQuantidade = (q: number): number => (Number.isFinite(q) && q >= 1 ? Math.floor(q) : 1);

export const textoQuantidade = (q: number): string => {
    const n = normalizarQuantidade(q);
    return `Quantidade de atendimentos: ${String(n).padStart(2, '0')} ${n === 1 ? 'viagem' : 'viagens'}`;
};

export const textoPrazoPagamento = (dias: number | null): string | null => {
    if (dias === null || !Number.isFinite(dias) || dias < 0) return null;
    if (dias === 0) return 'Pagamento: à vista.';
    return `Pagamento: ${dias} dias.`;
};

/** Linha do objeto que muda com a modalidade. */
export const linhaModalidadeObjeto = (d: DadosProposta): string =>
    d.modalidade === 'recorrente' ? TEXTO_RECORRENTE_OBJETO : textoQuantidade(d.quantidadeViagens);

/** Linhas da seção 2. A primeira vai em negrito. */
export const linhasValor = (d: DadosProposta): string[] => {
    if (d.modalidade === 'recorrente') {
        return [`Valor por viagem (embarque): R$ ${moeda(d.valorViagem)}`, TEXTO_VALIDADE_RECORRENTE, TEXTO_REAJUSTE_RECORRENTE];
    }
    const q = normalizarQuantidade(d.quantidadeViagens);
    const linhas = [`Valor total do serviço: R$ ${moeda(d.valorViagem * q)}`];
    if (q > 1) linhas.push(`(R$ ${moeda(d.valorViagem)} por viagem × ${q} viagens)`);
    return linhas;
};

export const linhasPrazos = (d: DadosProposta): string[] => {
    const linhas = [`Prazo para coleta: ${d.prazoColeta}.`, 'Prazo de entrega: conforme programação.'];
    const pag = textoPrazoPagamento(d.prazoPagamentoDias);
    if (pag) linhas.push(pag);
    return linhas;
};

/** Rodapé fica em pageHeight - 25; o conteúdo não pode passar daqui. */
export const LIMITE_CONTEUDO_MM = 266;

interface Medidas { esp: number; fonte: number }

/**
 * Desenha a página e devolve o Y onde o conteúdo terminou.
 * `m` permite apertar o espaçamento quando a composição aberta é longa.
 */
const desenhar = (doc: jsPDF, d: DadosProposta, logos: LogosProposta, m: Medidas): number => {
    const larguraPagina = doc.internal.pageSize.getWidth();
    const alturaPagina = doc.internal.pageSize.getHeight();
    const esq = 15;
    const recuo = 20;
    const larguraTexto = 175;
    const { esp, fonte } = m;

    // Marca d'água
    if (logos.icone) {
        doc.saveGraphicsState();
        doc.setGState(new GState({ opacity: 0.05 }));
        doc.addImage(logos.icone.imagem, logos.icone.formato, (larguraPagina - 120) / 2, (alturaPagina - 120) / 2, 120, 120);
        doc.restoreGraphicsState();
    }

    // Cabeçalho (logo + linha com acento laranja)
    if (logos.completa) {
        const w = 50;
        doc.addImage(logos.completa.imagem, logos.completa.formato, esq, 10, w, w / (logos.completa.largura / logos.completa.altura));
    } else {
        doc.setFontSize(22); doc.setTextColor(COR_PRIMARIA); doc.setFont('helvetica', 'bold');
        doc.text('OmniCargo', esq, 20);
    }
    doc.setDrawColor(200, 200, 200); doc.setLineWidth(0.5); doc.line(esq, 30, 195, 30);
    doc.setDrawColor(243, 112, 33); doc.setLineWidth(1); doc.line(esq, 30, 45, 30);

    // Título + Para/De/Data/Cotação
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(14); doc.setFont('helvetica', 'bold');
    doc.text('PROPOSTA COMERCIAL', esq, 41);
    doc.setFontSize(fonte);
    const campo = (rotulo: string, valor: string, x: number, y: number, larguraMax: number) => {
        doc.setFont('helvetica', 'bold'); doc.text(rotulo, x, y);
        doc.setFont('helvetica', 'normal');
        const xv = x + doc.getTextWidth(rotulo) + 2;
        const v = doc.splitTextToSize(valor, larguraMax - (xv - x));
        doc.text(v[0] ?? '', xv, y);
    };
    campo('Para:', d.cliente, esq, 49, 100);
    campo('De:', 'Omnicargo Transportes', esq, 54, 100);
    campo('Data:', d.data, 120, 49, 75);
    campo('Cotação:', d.cotacao, 120, 54, 75);

    let y = 62;
    doc.setFont('helvetica', 'normal');
    const intro = doc.splitTextToSize('A Omnicargo Transportes tem o prazer de apresentar esta proposta para a realização dos serviços de transporte conforme descrito abaixo.', 180);
    doc.text(intro, esq, y); y += intro.length * (esp - 0.5) + 3;

    const titulo = (t: string) => {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(fonte + 0.5); doc.setTextColor(COR_PRIMARIA);
        doc.text(t, esq, y);
        doc.setTextColor(0, 0, 0); doc.setFontSize(fonte); doc.setFont('helvetica', 'normal');
        y += esp + 1;
    };
    const item = (t: string, opts?: { negrito?: boolean; x?: number; marcador?: string }) => {
        const x = opts?.x ?? recuo;
        doc.setFont('helvetica', opts?.negrito ? 'bold' : 'normal');
        const linhas: string[] = doc.splitTextToSize(`${opts?.marcador ?? '•'}   ${t}`, larguraTexto - (x - recuo));
        doc.text(linhas, x, y);
        doc.setFont('helvetica', 'normal');
        y += linhas.length * esp;
    };
    const fimSecao = () => { y += 2.5; };

    // 1. Objeto
    titulo('1. Objeto da Proposta');
    item(`Origem: ${d.origem || 'A definir'}`);
    item(`Destino: ${d.destino || 'A definir'}`);
    item(`Veículo: ${d.veiculo}`);
    item(`Mercadoria: ${d.mercadoria || 'Geral'}`);
    item(linhaModalidadeObjeto(d));
    fimSecao();

    // 2. Valor
    titulo('2. Valor do Serviço');
    linhasValor(d).forEach((l, i) => item(l, { negrito: i === 0, marcador: i === 0 ? '•' : ' ' }));
    doc.setFontSize(fonte - 1); doc.setTextColor(COR_CINZA);
    doc.text(`CNPJ recebedor: ${CNPJ_RECEBEDOR}`, recuo + 4, y); y += esp - 0.5;
    doc.setFontSize(fonte); doc.setTextColor(0, 0, 0);
    if (d.composicao && d.composicao.length > 0) {
        doc.setFont('helvetica', 'bold'); doc.text('Composição do valor:', recuo, y); y += esp - 0.5;
        doc.setFont('helvetica', 'normal'); doc.setFontSize(fonte - 1);
        d.composicao.forEach(l => { doc.text(`-   ${l}`, recuo + 2, y); y += esp - 1; });
        doc.setFontSize(fonte);
    }
    fimSecao();

    // 3. Detalhes
    titulo('3. Detalhes do Serviço');
    item(TEXTO_INCLUSO);
    item(TEXTO_MODALIDADE);
    fimSecao();

    // 4. Prazos e Condições
    titulo('4. Prazos e Condições');
    linhasPrazos(d).forEach(l => item(l));
    fimSecao();

    // 5. Diferenciais (duas colunas)
    titulo('5. Diferenciais');
    for (let i = 0; i < DIFERENCIAIS.length; i += 2) {
        doc.text(`•   ${DIFERENCIAIS[i]}`, recuo, y);
        if (DIFERENCIAIS[i + 1]) doc.text(`•   ${DIFERENCIAIS[i + 1]}`, recuo + 80, y);
        y += esp;
    }
    fimSecao();

    // 6. Considerações Finais
    titulo('6. Considerações Finais');
    const consid = doc.splitTextToSize('Agradecemos a oportunidade. Em caso de dúvidas ou ajustes nesta proposta, estamos à disposição.', larguraTexto);
    doc.text(consid, recuo, y); y += consid.length * esp + 5;

    // Assinatura do usuário logado
    doc.setFont('helvetica', 'bold'); doc.setFontSize(fonte);
    doc.text(d.assinatura.nome || 'Omnicargo Transportes', esq, y); y += 4.5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(fonte - 1);
    doc.text('Omnicargo Transportes', esq, y); y += 4;
    const email = d.assinatura.email.trim();
    const tel = d.assinatura.telefone.trim();
    if (email) {
        doc.setTextColor(COR_PRIMARIA); doc.text(email, esq, y); doc.setTextColor(0, 0, 0);
    }
    if (tel) doc.text(email ? ` | ${tel}` : tel, email ? esq + doc.getTextWidth(email) + 1 : esq, y);
    const fim = y;

    // Rodapé (tarja de contato da empresa)
    const yRodape = alturaPagina - 20;
    doc.setLineWidth(0.5);
    doc.setDrawColor(200, 200, 200); doc.line(esq, yRodape - 5, 195, yRodape - 5);
    doc.setDrawColor(243, 112, 33); doc.line(170, yRodape - 5, 195, yRodape - 5);
    if (logos.icone) doc.addImage(logos.icone.imagem, logos.icone.formato, 185, yRodape - 2, 10, 10);
    doc.setFontSize(7); doc.setTextColor(COR_CINZA);
    doc.text('Tel: +55 27 99730-9770 | +55 27 3207-1920', esq, yRodape);
    doc.text('Email: contato@omnicargo.com.br', esq, yRodape + 3);
    doc.text('End: Cândido Portinari, 27, Ed. River Center, Sl 401, Vitória - ES', esq, yRodape + 6);
    doc.text('www.omnicargo.com.br', esq, yRodape + 9);
    doc.setTextColor(0, 0, 0);

    return fim;
};

const MEDIDAS: Medidas[] = [
    { esp: 5, fonte: 9 },
    { esp: 4.4, fonte: 8.5 },
    { esp: 3.9, fonte: 8 },
];

/**
 * Gera a proposta em uma página. Se o conteúdo (ex.: composição aberta longa)
 * passar do rodapé, refaz com espaçamento menor; a última tentativa fica.
 */
export const gerarPropostaPdf = (d: DadosProposta, logos: LogosProposta): { doc: jsPDF; fimConteudo: number } => {
    let ultimo: { doc: jsPDF; fimConteudo: number } | null = null;
    for (const m of MEDIDAS) {
        const doc = new jsPDF();
        const fimConteudo = desenhar(doc, d, logos, m);
        ultimo = { doc, fimConteudo };
        if (fimConteudo <= LIMITE_CONTEUDO_MM) break;
    }
    // MEDIDAS nunca é vazio, então `ultimo` sempre existe aqui.
    return ultimo as { doc: jsPDF; fimConteudo: number };
};

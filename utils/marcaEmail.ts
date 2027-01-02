// ============================================================================
// MARCA DE E-MAIL de uma cotação: origem_entrada, gmail_message_id e
// gmail_confianca.
//
// Quem grava é a Edge Function gmail-intake, ao criar o card. Depois disso
// ninguém muda: o card é aberto na calculadora e salvo de lá, e esse salvamento
// regrava a linha inteira. Se o objeto salvo não carregar as três marcas de
// volta, o banco regrava vazio — e a cotação perde o selo "e-mail", o
// "confira", o vínculo com a mensagem e deixa de contar como e-mail nos números.
// Foi o que aconteceu com 23 cotações EM- até este conserto.
//
// Função pura, para o teste alcançar exatamente o que a tela usa.
// ============================================================================
import type { FreightCalculation } from '../types';

export type MarcaEmail = Pick<FreightCalculation, 'origemEntrada' | 'gmailMessageId' | 'gmailConfianca'>;

/**
 * As três marcas de e-mail da cotação aberta, para irem no objeto salvo.
 * Cotação nova (sem cotação aberta) ou que não veio de e-mail: tudo vazio,
 * que é o mesmo que o banco já tinha.
 */
export const marcaEmailDe = (aberta?: MarcaEmail | null): MarcaEmail => ({
    origemEntrada: aberta?.origemEntrada,
    gmailMessageId: aberta?.gmailMessageId,
    gmailConfianca: aberta?.gmailConfianca ?? null,
});

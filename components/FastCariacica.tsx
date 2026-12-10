import React from 'react';
import FastDelivery from './FastDelivery';
import { carregarPlantas } from '../services/suzanoPlanta';
import { filtroDaPlanta, MODALIDADE_CARIACICA } from '../services/fastCariacica';

// ============================================================================
// SUZANO FAST CARIACICA — a MESMA tela do FAST SP, com a modalidade de
// Cariacica (operação FAST_CARIACICA, origem CARIACICA, tabela de preço de
// Cariacica) e a separação de linhas por planta. Nenhuma lógica copiada.
// ============================================================================

interface Props {
    marginThreshold: number;
    autor: { id?: string; name?: string };
    ehMaster?: boolean;
    aoGravar?: () => Promise<void> | void;
}

/** Relê o de-para de plantas a cada upload: o master pode ter acabado de cadastrar. */
const filtrarCariacica = async (buffer: ArrayBuffer) => filtroDaPlanta(buffer, await carregarPlantas());

const FastCariacica: React.FC<Props> = props => (
    <FastDelivery
        {...props}
        modalidade={MODALIDADE_CARIACICA}
        titulo="Suzano Fast Cariacica — prévia"
        filtrarLinhas={filtrarCariacica}
    />
);

export default FastCariacica;

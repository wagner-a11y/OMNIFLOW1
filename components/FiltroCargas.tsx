import React from 'react';
import type { OrdemCargas } from '../utils/ordenarCargas';

// Filtro por veículo + ordenação. Só desenha; a regra está em utils/ordenarCargas.

interface Props {
    veiculos: string[];
    veiculo: string;
    ordem: OrdemCargas;
    onVeiculo: (v: string) => void;
    onOrdem: (o: OrdemCargas) => void;
}

const ORDENS: Array<[OrdemCargas, string]> = [
    ['padrao', 'Ordem padrão'],
    ['veiculo', 'Veículo (porte)'],
    ['margem', 'Margem (maior primeiro)'],
    ['destino', 'Destino (A–Z)'],
];

const classe = 'text-xs border border-[#e5e7eb] rounded-lg px-2.5 py-1.5 bg-white text-[#111827] focus:border-[#1d6fb8] outline-none';

const FiltroCargas: React.FC<Props> = ({ veiculos, veiculo, ordem, onVeiculo, onOrdem }) => (
    <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-[11px] text-[#6b7280]">
            Veículo
            <select value={veiculo} onChange={e => onVeiculo(e.target.value)} className={classe}>
                <option value="">Todos</option>
                {veiculos.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-[#6b7280]">
            Ordenar
            <select value={ordem} onChange={e => onOrdem(e.target.value as OrdemCargas)} className={classe}>
                {ORDENS.map(([id, rotulo]) => <option key={id} value={id}>{rotulo}</option>)}
            </select>
        </label>
    </div>
);

export default FiltroCargas;

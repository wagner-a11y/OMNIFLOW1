// =====================================================================
// PAINEL DA META ANUAL — inverso e motivacional ("quanto falta")
// =====================================================================
// Um componente, dois tamanhos: `tv` ocupa a tela da parede (fontes em vw/vh,
// como o resto do PainelTV) e `dashboard` vira um card no Dashboard. Mesmo
// visual nos dois — o gradiente azul->verde e a marca da TV — para o time
// reconhecer a campanha onde quer que olhe.
//
// Só desenha. A conta vem pronta (supabase/functions/_shared/metaAnual.ts), a
// mesma que a Edge Function usa; nada de rede aqui.
//
// CONFETE sem biblioteca: spans com keyframes CSS. Posições e atrasos saem do
// índice (pseudoaleatório determinístico), não de Math.random — senão cada
// re-render (a TV relê a cada 2 min) sortearia tudo de novo e o confete pularia.
// =====================================================================
import React from 'react';
import { PREMIOS, type MetaAnualCalculo } from '../supabase/functions/_shared/metaAnual';

const formatCur = (v: number): string =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "24 mi", "2,4 mi", "850 mil": para a régua da barra, lida de longe. */
const formatCompacto = (v: number): string => {
    if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
    if (v >= 1_000) return `${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
    return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
};

const formatPct = (p: number): string =>
    `${p.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

const CORES_CONFETE = ['#34d399', '#fbbf24', '#60a5fa', '#f472b6', '#a78bfa', '#ffffff'];

const Confete: React.FC = () => (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {Array.from({ length: 48 }, (_, i) => {
            const left = (i * 37) % 100;           // espalha sem repetir coluna em sequência
            const atraso = ((i * 53) % 40) / 10;   // 0 a 3,9 s
            const duracao = 3.2 + ((i * 29) % 20) / 10;
            return (
                <span
                    key={i}
                    className="absolute top-0 block rounded-[2px]"
                    style={{
                        left: `${left}%`,
                        width: i % 3 === 0 ? 10 : 7,
                        height: i % 3 === 0 ? 6 : 12,
                        background: CORES_CONFETE[i % CORES_CONFETE.length],
                        animation: `meta-confete ${duracao}s linear ${atraso}s infinite`,
                    }}
                />
            );
        })}
    </div>
);

export const PainelMetaAnual: React.FC<{
    meta: MetaAnualCalculo;
    variante: 'tv' | 'dashboard';
}> = ({ meta, variante }) => {
    const tv = variante === 'tv';
    const pctBarra = Math.min(100, Math.max(0, meta.percentual));
    const ano = meta.mesAoVivo?.slice(0, 4) ?? '';

    // Tamanhos: TV em vw (lida da parede), Dashboard em rem (card).
    const t = tv
        ? {
            box: 'w-[86vw] max-w-[1700px]',
            rotulo: 'text-xl md:text-2xl tracking-[0.25em]',
            gigante: { fontSize: 'clamp(3rem, 11vw, 10rem)' },
            barra: 'h-[3.2vh] min-h-[18px]',
            barraTxt: 'text-lg md:text-2xl',
            ritmo: 'text-xl md:text-3xl px-8 py-4',
            gancho: 'text-xl md:text-3xl',
            premio: 'text-base md:text-2xl px-6 py-4',
            premioEmoji: 'text-4xl md:text-6xl',
            chamada: 'text-2xl md:text-4xl',
        }
        : {
            box: 'w-full',
            rotulo: 'text-[11px] tracking-[0.2em]',
            gigante: { fontSize: 'clamp(2.25rem, 6vw, 4rem)' },
            barra: 'h-4',
            barraTxt: 'text-xs',
            ritmo: 'text-sm px-4 py-2',
            gancho: 'text-sm',
            premio: 'text-xs px-3 py-2',
            premioEmoji: 'text-2xl',
            chamada: 'text-base',
        };

    return (
        <div className={`relative isolate overflow-hidden text-white ${tv ? '' : 'rounded-2xl shadow-sm bg-gradient-to-br from-[#0b3a5e] via-[#0d4f7a] to-[#10643f] p-6 md:p-8'}`}>
            <style>{`
                @keyframes meta-confete {
                    0%   { transform: translateY(-5vh) rotate(0deg); opacity: 1; }
                    100% { transform: translateY(${tv ? '110vh' : '520px'}) rotate(720deg); opacity: .9; }
                }
                @keyframes meta-brilho { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
                @keyframes meta-pulso { 0%,100% { transform: scale(1); } 50% { transform: scale(1.04); } }
            `}</style>
            {meta.batida && <Confete />}

            <div className={`relative mx-auto flex flex-col items-center text-center ${t.box}`}>
                {meta.batida ? (
                    <>
                        <p className={`font-semibold uppercase text-emerald-200 ${t.rotulo}`}>Meta {ano} · {formatCompacto(meta.valor)}</p>
                        <p className="font-black leading-none tracking-tight mt-3 drop-shadow-[0_0_40px_rgba(52,211,153,0.7)]"
                            style={{ ...t.gigante, animation: 'meta-pulso 1.6s ease-in-out infinite' }}>
                            META BATIDA
                        </p>
                        <p className={`mt-4 font-semibold text-emerald-200 ${t.gancho}`}>
                            + R$ {formatCur(meta.excedente)} acima da meta
                        </p>
                        <p className={`mt-1 font-medium text-white/60 ${t.barraTxt}`}>
                            R$ {formatCur(meta.acumulado)} no ano · {formatPct(meta.percentual)}
                        </p>
                    </>
                ) : (
                    <>
                        <p className={`font-medium uppercase text-white/60 ${t.rotulo}`}>Meta {ano} · faltam</p>
                        <p className="font-semibold leading-none tracking-tight mt-2" style={t.gigante}>
                            <span className="text-white/60 align-top" style={{ fontSize: '0.4em' }}>R$ </span>
                            {formatCur(meta.falta)}
                        </p>

                        {/* Barra até a meta */}
                        <div className={`w-full ${tv ? 'mt-10' : 'mt-6'}`}>
                            <div className={`relative w-full rounded-full bg-white/10 overflow-hidden ${t.barra}`}>
                                <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-300 shadow-[0_0_25px_rgba(52,211,153,0.55)]"
                                    style={{ width: `${pctBarra}%`, transition: 'width 1s ease' }} />
                            </div>
                            <div className={`mt-2 flex justify-between font-medium ${t.barraTxt}`}>
                                <span className="text-emerald-200 font-semibold">{formatPct(meta.percentual)}</span>
                                <span className="text-white/50">R$ {formatCur(meta.acumulado)} de R$ {formatCompacto(meta.valor)}</span>
                            </div>
                        </div>

                        {/* Ritmo */}
                        {meta.diasUteisRestantes > 0 && (
                            <p className={`mt-6 rounded-full bg-white/10 border border-white/15 font-semibold ${t.ritmo}`}>
                                Faltam {meta.diasUteisRestantes} {meta.diasUteisRestantes === 1 ? 'dia útil' : 'dias úteis'}
                                <span className="text-white/40 mx-2">·</span>
                                <span className="text-emerald-200">R$ {formatCur(meta.porDiaUtil)}</span> por dia útil
                            </p>
                        )}

                        <p className={`mt-5 font-medium italic text-amber-200 ${t.gancho}`}>“{meta.gancho}”</p>
                    </>
                )}

                {/* Prêmios */}
                <div className={`w-full ${tv ? 'mt-10' : 'mt-6'}`}>
                    <p className={`font-black uppercase tracking-wider text-amber-300 drop-shadow-[0_0_18px_rgba(251,191,36,0.45)] ${t.chamada}`}
                        style={{ animation: 'meta-brilho 2.4s ease-in-out infinite' }}>
                        Bateu, sorteou!
                    </p>
                    <div className={`mt-3 grid grid-cols-3 ${tv ? 'gap-6' : 'gap-3'}`}>
                        {PREMIOS.map(p => (
                            <div key={p.nome} className={`rounded-2xl bg-white/10 border border-amber-300/30 flex flex-col items-center gap-1 font-semibold ${t.premio}`}>
                                <span className={t.premioEmoji} aria-hidden="true">{p.emoji}</span>
                                <span>{p.nome}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
};

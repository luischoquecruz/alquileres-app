import { useEffect, useRef, useState } from "react";
import { fmtMoney, fmtNum, periodoDeKey } from "../lib/format.js";
import { mesCorto, corto, OPCIONES_MESES } from "../lib/graficos.js";

const pct = (v, total) => (total > 0 ? (v / total) * 100 : 0);
const fmtPct = p => `${fmtNum(Math.round(p * 10) / 10)}%`;

// Dona de participación: cada segmento es una parte del total. Accesible por su aria-label y
// porque siempre va acompañada de la lista con los valores (BarrasParticipacion).
export function Dona({ datos, centro, subCentro, tamano = 180, etiqueta }) {
  const total = datos.reduce((s, d) => s + Math.max(0, d.valor), 0);
  const r = 42, c = 2 * Math.PI * r, grosor = 14;
  let acumulado = 0;
  return (
    <svg viewBox="0 0 100 100" width={tamano} height={tamano} className="dona" role="img"
      aria-label={`${etiqueta || "Participación"}: ${datos.map(d => `${d.label} ${fmtPct(pct(d.valor, total))}`).join(", ")}`}>
      <circle cx="50" cy="50" r={r} fill="none" className="dona-fondo" strokeWidth={grosor} />
      {total > 0 && datos.filter(d => d.valor > 0).map(d => {
        const largo = (d.valor / total) * c;
        const seg = (
          <circle key={d.id} cx="50" cy="50" r={r} fill="none" stroke={d.color} strokeWidth={grosor}
            strokeDasharray={`${Math.max(0, largo - 0.6)} ${c}`} strokeDashoffset={-acumulado} transform="rotate(-90 50 50)">
            <title>{`${d.label}: ${fmtPct(pct(d.valor, total))}`}</title>
          </circle>
        );
        acumulado += largo;
        return seg;
      })}
      {centro && <text x="50" y={subCentro ? 49 : 54} textAnchor="middle" className="dona-centro">{centro}</text>}
      {subCentro && <text x="50" y="61" textAnchor="middle" className="dona-sub">{subCentro}</text>}
    </svg>
  );
}

// Lista ordenada de mayor a menor con barra de porcentaje y monto.
export function BarrasParticipacion({ datos, formato = v => `Bs.- ${fmtMoney(v)}` }) {
  const total = datos.reduce((s, d) => s + Math.max(0, d.valor), 0);
  const max = Math.max(0, ...datos.map(d => d.valor));
  return (
    <ul className="barras-part">
      {[...datos].sort((a, b) => b.valor - a.valor).map(d => (
        <li key={d.id}>
          <div className="row-between u-fx-nowrap">
            <span className="small truncate"><i className="legend-dot" style={{ background: d.color }} aria-hidden="true" />{d.label}</span>
            <span className="small nowrap"><span className="num strong">{formato(d.valor)}</span> <span className="muted num">· {fmtPct(pct(d.valor, total))}</span></span>
          </div>
          <div className="barra-pista" aria-hidden="true"><div className="barra-relleno" style={{ width: `${max > 0 ? (d.valor / max) * 100 : 0}%`, background: d.color }} /></div>
        </li>
      ))}
    </ul>
  );
}

// Ancho real del contenedor para dibujar el gráfico a tamaño de pantalla (texto siempre legible).
function useAncho(ref, inicial = 560) {
  const [ancho, setAncho] = useState(inicial);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(([e]) => setAncho(Math.max(160, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return ancho;
}

/** ▲ subió (rojo: cuesta más) / ▼ bajó (verde) / = igual, con el porcentaje. */
export function Variacion({ pct }) {
  if (pct === null || pct === undefined) return <span className="xsmall muted">—</span>;
  const sube = pct > 0.5, baja = pct < -0.5;
  const clase = sube ? "var-sube" : baja ? "var-baja" : "var-igual";
  const flecha = sube ? "▲" : baja ? "▼" : "=";
  return <span className={`var ${clase}`} title={sube ? "Subió respecto al período anterior" : baja ? "Bajó respecto al período anterior" : "Sin cambios"}>{flecha} {fmtNum(Math.abs(Math.round(pct * 10) / 10))}%</span>;
}

/** Botones 3 / 4 / 6 / 12 meses para elegir cuántos períodos graficar. */
export function SelectorMeses({ valor, onChange, opciones = OPCIONES_MESES }) {
  return (
    <div className="seg seg-meses" role="group" aria-label="Meses a mostrar">
      {opciones.map(n => (
        <button key={n} type="button" aria-pressed={valor === n} aria-label={`Últimos ${n} meses`} onClick={() => onChange(n)}>{n}</button>
      ))}
      <span className="seg-sufijo" aria-hidden="true">meses</span>
    </div>
  );
}

// Histograma: una columna por mes, desde cero. Cada columna lleva sus segmentos (uno por servicio en el
// total, uno solo en el gráfico de un servicio), el valor arriba y el mes abajo. El mes más reciente va
// en color pleno y los anteriores atenuados. Con muchos meses en poco ancho se rotulan solo algunos.
export function Histograma({ claves, columnas, alto, etiqueta, formato }) {
  const caja = useRef(null);
  const W = useAncho(caja, 260);
  const m = { izq: 4, der: 4, arr: 18, aba: 20 };
  const totales = columnas.map(c => c.reduce((s, seg) => s + seg.v, 0));
  const max = Math.max(...totales, 0) || 1;
  const slot = (W - m.izq - m.der) / claves.length;
  const anchoBarra = Math.min(56, slot * 0.62);
  const alturaUtil = alto - m.arr - m.aba;
  const ultimo = claves.length - 1;
  const conValor = i => slot >= 40 || i === ultimo;
  const pasoMes = Math.max(1, Math.ceil(40 / slot));
  return (
    <div ref={caja} className="graf-caja">
      <svg width={W} height={alto} role="img" aria-label={`${etiqueta}: ${claves.map((k, i) => (totales[i] > 0 ? `${mesCorto(k)} ${formato(totales[i])}` : null)).filter(Boolean).join(", ")}`}>
        <line x1={m.izq} x2={W - m.der} y1={alto - m.aba} y2={alto - m.aba} className="graf-grilla" />
        {claves.map((k, i) => {
          const cx = m.izq + slot * i + slot / 2;
          let base = alto - m.aba;
          return (
            <g key={k}>
              {columnas[i].map(seg => {
                const h = (seg.v / max) * alturaUtil;
                base -= h;
                return seg.v > 0 && (
                  <rect key={seg.id} x={cx - anchoBarra / 2} y={base} width={anchoBarra} height={Math.max(h, 1)} fill={seg.color} rx="3" opacity={i === ultimo ? 1 : 0.45} className="graf-barra">
                    <title>{`${periodoDeKey(k).label}${seg.label ? ` · ${seg.label}` : ""}: ${formato(seg.v)}`}</title>
                  </rect>
                );
              })}
              {totales[i] > 0
                ? conValor(i) && <text x={cx} y={alto - m.aba - (totales[i] / max) * alturaUtil - 5} textAnchor={i === ultimo && slot < 40 ? "end" : "middle"} className={i === ultimo ? "graf-valor" : "graf-valor graf-valor-prev"}>{corto(totales[i])}</text>
                : <text x={cx} y={alto - m.aba - 5} textAnchor="middle" className="graf-eje">—</text>}
              {(ultimo - i) % pasoMes === 0 && <text x={cx} y={alto - 5} textAnchor={i === ultimo && slot < 40 ? "end" : "middle"} className={i === ultimo ? "graf-eje graf-eje-actual" : "graf-eje"}>{mesCorto(k)}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

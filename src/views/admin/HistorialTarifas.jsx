import { useEffect, useMemo, useRef, useState } from "react";
import { periodoDeKey, fmtMoney, fmtNum } from "../../lib/format.js";
import { IcoEditar } from "../../iconos.jsx";

// Historial de tarifas en dos columnas: a la izquierda el texto (cómo cambió cada servicio respecto
// al período anterior y la lista de períodos), a la derecha un gráfico de líneas para ver la tendencia.
// Colores de las series: los mismos que el Resumen Financiero.
const COLORES = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#db2777", "#0891b2", "#dc2626", "#65a30d", "#4f46e5", "#0d9488", "#ea580c", "#9333ea"];
const MAX_PERIODOS = 12;

const mesCorto = k => {
  const { mes, anio } = periodoDeKey(k);
  return `${String(mes).slice(0, 3)} ${String(anio).slice(2)}`;
};
const cambio = (actual, anterior) => (anterior > 0 && actual > 0 ? ((actual - anterior) / anterior) * 100 : null);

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

function Variacion({ pct }) {
  if (pct === null) return <span className="xsmall muted">—</span>;
  const sube = pct > 0.5, baja = pct < -0.5;
  const clase = sube ? "var-sube" : baja ? "var-baja" : "var-igual";
  const flecha = sube ? "▲" : baja ? "▼" : "=";
  return <span className={`var ${clase}`} title={sube ? "Subió respecto al período anterior" : baja ? "Bajó respecto al período anterior" : "Sin cambios"}>{flecha} {fmtNum(Math.abs(Math.round(pct * 10) / 10))}%</span>;
}

// Minigráfico de un servicio con su propia escala: así se nota si subió o bajó aunque los montos
// de los servicios sean muy distintos (el alquiler no aplasta al gas).
function Minigrafico({ claves, puntos, color, etiqueta, formato }) {
  const caja = useRef(null);
  const W = useAncho(caja, 260);
  const H = 96;
  const m = { izq: 6, der: 6, arr: 18, aba: 20 };
  const vals = puntos.filter(v => v !== null);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const margen = hi === lo ? Math.max(1, hi * 0.1) : (hi - lo) * 0.18;
  const y0 = lo - margen, y1 = hi + margen;
  const x = i => m.izq + (claves.length <= 1 ? (W - m.izq - m.der) / 2 : (i * (W - m.izq - m.der)) / (claves.length - 1));
  const y = v => m.arr + (1 - (v - y0) / (y1 - y0)) * (H - m.arr - m.aba);
  const tramos = puntos.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`));
  const d = tramos.reduce((acc, p, i) => (p === null ? acc : acc + (i === 0 || tramos[i - 1] === null ? ` M${p}` : ` L${p}`)), "").trim();
  const ultimo = puntos.length - 1 - [...puntos].reverse().findIndex(v => v !== null);
  // Si el último valor bajó, su etiqueta va debajo del punto para no tapar la línea que llega desde arriba
  const previo = puntos.slice(0, ultimo).filter(v => v !== null).pop();
  const etiquetaAbajo = previo !== undefined && puntos[ultimo] < previo && y(puntos[ultimo]) + 16 < H - m.aba;
  return (
    <div ref={caja} className="graf-caja">
      <svg width={W} height={H} role="img" aria-label={`${etiqueta}: ${claves.map((k, i) => (puntos[i] === null ? null : `${mesCorto(k)} ${formato(puntos[i])}`)).filter(Boolean).join(", ")}`}>
        <line x1={m.izq} x2={W - m.der} y1={H - m.aba} y2={H - m.aba} className="graf-grilla" />
        <path d={`${d} L${x(ultimo).toFixed(1)},${H - m.aba} L${x(puntos.findIndex(v => v !== null)).toFixed(1)},${H - m.aba} Z`} fill={color} opacity=".1" />
        <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {puntos.map((v, i) => v !== null && (
          <circle key={i} cx={x(i)} cy={y(v)} r={i === ultimo ? 4.5 : 3} fill={color} className="graf-punto">
            <title>{`${periodoDeKey(claves[i]).label}: ${formato(v)}`}</title>
          </circle>
        ))}
        <text x={m.izq} y={H - 5} className="graf-eje">{mesCorto(claves[0])}</text>
        <text x={W - m.der} y={H - 5} textAnchor="end" className="graf-eje">{mesCorto(claves[claves.length - 1])}</text>
        <text x={Math.min(Math.max(x(ultimo), 40), W - m.der)} y={etiquetaAbajo ? Math.min(y(puntos[ultimo]) + 16, H - m.aba - 3) : y(puntos[ultimo]) - 8} textAnchor={x(ultimo) > W - 60 ? "end" : "middle"} className="graf-valor">{formato(puntos[ultimo])}</text>
      </svg>
    </div>
  );
}

export default function HistorialTarifas({ tarifas, servicios, actual, onEditar }) {
  const claves = useMemo(() => Object.keys(tarifas).filter(k => /^\d{4}-\d{2}$/.test(k)).sort(), [tarifas]);
  const recientes = claves.slice(-MAX_PERIODOS);
  const hayConsumo = servicios.some(s => s.unit && claves.some(k => Number(tarifas[k]?.[s.id + "_consumo"]) > 0));
  const [modo, setModo] = useState("Bs");
  const sufijo = modo === "Bs" ? "" : "_consumo";

  const conDatos = servicios
    .map((s, i) => ({ ...s, color: COLORES[i % COLORES.length] }))
    .filter(s => recientes.some(k => Number(tarifas[k]?.[s.id + sufijo]) > 0));
  const series = conDatos.map(s => ({
    ...s, puntos: recientes.map(k => (Number(tarifas[k]?.[s.id + sufijo]) > 0 ? Number(tarifas[k][s.id + sufijo]) : null)),
  }));

  // Último valor de cada servicio frente al período anterior en que tuvo factura
  const resumen = servicios.map((s, i) => {
    const vals = claves.map(k => ({ k, v: Number(tarifas[k]?.[s.id]) || 0 })).filter(p => p.v > 0);
    const ult = vals[vals.length - 1], ant = vals[vals.length - 2];
    return { s, color: COLORES[i % COLORES.length], ult, ant, pct: ult && ant ? cambio(ult.v, ant.v) : null };
  }).filter(r => r.ult);

  const totalDe = k => servicios.reduce((sum, s) => sum + (Number(tarifas[k]?.[s.id]) || 0), 0);

  return (
    <div className="hist-tarifas">
      <div className="card hist-texto">
        <div className="card-header card-title">Cambios respecto al período anterior</div>
        <ul className="var-lista">
          {resumen.map(({ s, color, ult, ant, pct }) => (
            <li key={s.id}>
              <i className="legend-dot" style={{ background: color }} aria-hidden="true" />
              <span className="grow">{s.icon} {s.label}<span className="xsmall muted u-d-block">{ult.k !== claves[claves.length - 1] ? `${periodoDeKey(ult.k).label} · ` : ""}{ant ? `antes Bs.- ${fmtMoney(ant.v)}` : "primer registro"}</span></span>
              <span className="num strong">Bs.- {fmtMoney(ult.v)}</span>
              <Variacion pct={pct} />
            </li>
          ))}
        </ul>
        <div className="card-header card-title hist-sub">Períodos</div>
        <ul className="per-lista">
          {[...claves].reverse().map((k, i, arr) => {
            const total = totalDe(k), previo = arr[i + 1] ? totalDe(arr[i + 1]) : 0;
            return (
              <li key={k} className={k === actual ? "es-actual" : undefined}>
                <span className="grow">
                  <span className="strong">{periodoDeKey(k).label}</span>
                  <span className="xsmall muted u-d-block">
                    {servicios.filter(s => Number(tarifas[k]?.[s.id]) > 0).map(s => `${s.icon} ${fmtNum(tarifas[k][s.id])}`).join("  ")}
                  </span>
                </span>
                <span className="per-total">
                  <span className="num strong">Bs.- {fmtMoney(total)}</span>
                  <Variacion pct={cambio(total, previo)} />
                </span>
                <button className="btn btn-secondary btn-sm" onClick={() => onEditar(k)} aria-label={`Editar tarifas de ${periodoDeKey(k).label}`}><IcoEditar />Editar</button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="card hist-graf">
        <div className="card-header row-between">
          <span className="card-title">¿Subió o bajó? {recientes.length > 1 ? <span className="xsmall muted">últimos {recientes.length} períodos</span> : null}</span>
          {hayConsumo && (
            <div className="seg" role="group" aria-label="Qué graficar">
              <button type="button" aria-pressed={modo === "Bs"} onClick={() => setModo("Bs")}>Monto</button>
              <button type="button" aria-pressed={modo === "consumo"} onClick={() => setModo("consumo")}>Consumo</button>
            </div>
          )}
        </div>
        <div className="card-body stack-sm">
          {recientes.length < 2 ? (
            <p className="small muted">Cuando haya tarifas de al menos dos períodos, aquí verá si cada servicio subió o bajó.</p>
          ) : conDatos.length === 0 ? (
            <p className="small muted">No hay datos de {modo === "Bs" ? "montos" : "consumo"} para graficar.</p>
          ) : (
            <div className="graf-mini">
              {series.map(sv => {
                const formato = v => (modo === "Bs" ? `Bs.- ${fmtNum(Math.round(v * 10) / 10)}` : `${fmtNum(Math.round(v * 10) / 10)} ${sv.unit || ""}`.trim());
                const vals = sv.puntos.filter(v => v !== null);
                return (
                  <div key={sv.id} className="graf-mini-item">
                    <div className="row-between u-fx-nowrap">
                      <span className="small strong truncate"><i className="legend-dot" style={{ background: sv.color }} aria-hidden="true" />{sv.icon} {sv.label}</span>
                      <Variacion pct={vals.length > 1 ? cambio(vals[vals.length - 1], vals[vals.length - 2]) : null} />
                    </div>
                    <Minigrafico claves={recientes} puntos={sv.puntos} color={sv.color} etiqueta={sv.label} formato={formato} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

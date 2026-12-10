import { useMemo, useState } from "react";
import { periodoDeKey, fmtMoney, fmtNum } from "../../lib/format.js";
import { IcoEditar } from "../../iconos.jsx";
import { colorDe } from "../../lib/colores.js";
import { Variacion, SelectorMeses, Histograma } from "../../components/Graficos.jsx";
import { GraficoTotalTarifas } from "../../components/GraficoTarifas.jsx";
import { cambio, clavesTarifas, totalTarifa } from "../../lib/graficos.js";

// Historial de tarifas en dos columnas: a la izquierda el texto (cómo cambió cada servicio respecto
// al período anterior y la lista de períodos), a la derecha histogramas de los últimos meses.
export default function HistorialTarifas({ tarifas, servicios, actual, onEditar }) {
  const claves = useMemo(() => clavesTarifas(tarifas), [tarifas]);
  const [meses, setMeses] = useState(4);
  const recientes = claves.slice(-meses);
  const hayConsumo = servicios.some(s => s.unit && claves.some(k => Number(tarifas[k]?.[s.id + "_consumo"]) > 0));
  const [modo, setModo] = useState("Bs");
  const sufijo = modo === "Bs" ? "" : "_consumo";

  const conDatos = servicios
    .map((s, i) => ({ ...s, color: colorDe(i) }))
    .filter(s => recientes.some(k => Number(tarifas[k]?.[s.id + sufijo]) > 0));
  const series = conDatos.map(s => ({
    ...s, puntos: recientes.map(k => (Number(tarifas[k]?.[s.id + sufijo]) > 0 ? Number(tarifas[k][s.id + sufijo]) : null)),
  }));

  // Último valor de cada servicio frente al período anterior en que tuvo factura
  const resumen = servicios.map((s, i) => {
    const vals = claves.map(k => ({ k, v: Number(tarifas[k]?.[s.id]) || 0 })).filter(p => p.v > 0);
    const ult = vals[vals.length - 1], ant = vals[vals.length - 2];
    return { s, color: colorDe(i), ult, ant, pct: ult && ant ? cambio(ult.v, ant.v) : null };
  }).filter(r => r.ult);

  const totalDe = k => totalTarifa(tarifas, servicios, k);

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
          <span className="card-title">¿Subió o bajó? {recientes.length > 1 ? <span className="xsmall muted">últimos {recientes.length} meses</span> : null}</span>
          <div className="graf-controles">
            {claves.length > 3 && <SelectorMeses valor={meses} onChange={setMeses} />}
            {hayConsumo && (
              <div className="seg" role="group" aria-label="Qué graficar">
                <button type="button" aria-pressed={modo === "Bs"} onClick={() => setModo("Bs")}>Monto</button>
                <button type="button" aria-pressed={modo === "consumo"} onClick={() => setModo("consumo")}>Consumo</button>
              </div>
            )}
          </div>
        </div>
        <div className="card-body stack-sm">
          {recientes.length < 2 ? (
            <p className="small muted">Cuando haya tarifas de al menos dos períodos, aquí verá si cada servicio subió o bajó.</p>
          ) : conDatos.length === 0 ? (
            <p className="small muted">No hay datos de {modo === "Bs" ? "montos" : "consumo"} para graficar.</p>
          ) : (
            <>
              {modo === "Bs" && <GraficoTotalTarifas tarifas={tarifas} servicios={servicios} claves={recientes} />}
              <div className="graf-mini">
                {series.map(sv => {
                  const formato = v => (modo === "Bs" ? `Bs.- ${fmtNum(Math.round(v * 10) / 10)}` : `${fmtNum(Math.round(v * 10) / 10)} ${sv.unit || ""}`.trim());
                  const vals = sv.puntos.filter(v => v !== null);
                  return (
                    <div key={sv.id} className="graf-mini-item">
                      <div className="row-between u-fx-nowrap">
                        <span className="small strong truncate"><i className="legend-dot" style={{ background: sv.color }} aria-hidden="true" />{sv.icon} {sv.label}{modo !== "Bs" && sv.unit ? <span className="xsmall muted"> ({sv.unit})</span> : null}</span>
                        <Variacion pct={vals.length > 1 ? cambio(vals[vals.length - 1], vals[vals.length - 2]) : null} />
                      </div>
                      <Histograma
                        claves={recientes}
                        columnas={sv.puntos.map(v => [{ id: sv.id, color: sv.color, v: v ?? 0 }])}
                        alto={112}
                        etiqueta={sv.label}
                        formato={formato}
                      />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

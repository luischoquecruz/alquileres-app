import { fmtNum } from "../lib/format.js";
import { colorDe } from "../lib/colores.js";
import { cambio, totalTarifa } from "../lib/graficos.js";
import { Histograma, Variacion } from "./Graficos.jsx";

// Total de tarifas por mes, apilado por servicio (colores por posición del servicio, igual que en
// Tarifas), con la variación del último mes y la leyenda. Se usa en Tarifas y en el Inicio.
export function GraficoTotalTarifas({ tarifas, servicios, claves, alto = 180 }) {
  const series = servicios
    .map((s, i) => ({ ...s, color: colorDe(i) }))
    .filter(s => claves.some(k => Number(tarifas[k]?.[s.id]) > 0));
  const ult = claves[claves.length - 1], ant = claves[claves.length - 2];
  return (
    <div className="graf-total">
      <div className="row-between u-fx-nowrap">
        <span className="small strong">Total del período <span className="xsmall muted">(Bs.-)</span></span>
        <Variacion pct={ant ? cambio(totalTarifa(tarifas, servicios, ult), totalTarifa(tarifas, servicios, ant)) : null} />
      </div>
      <Histograma
        claves={claves}
        columnas={claves.map(k => series.map(sv => ({ id: sv.id, label: sv.label, color: sv.color, v: Number(tarifas[k]?.[sv.id]) || 0 })))}
        alto={alto}
        etiqueta="Total por período"
        formato={v => `Bs.- ${fmtNum(Math.round(v * 10) / 10)}`}
      />
      <ul className="graf-leyenda" aria-hidden="true">
        {series.map(sv => <li key={sv.id}><i className="legend-dot" style={{ background: sv.color }} />{sv.label}</li>)}
      </ul>
    </div>
  );
}

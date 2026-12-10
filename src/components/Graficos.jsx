import { fmtMoney, fmtNum } from "../lib/format.js";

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

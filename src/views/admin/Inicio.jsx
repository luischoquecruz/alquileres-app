import { useMemo, useState } from "react";
import { getLiq, personasDeLiquidacion, saldoPeriodo, estadoCuenta, ultimoPeriodoLiquidado } from "../../lib/calculos.js";
import { mesActual, anioActual, periodoKey, periodoDeKey, fmtMoney, fmtDate, round1 } from "../../lib/format.js";
import { colorDe } from "../../lib/colores.js";
import { Dona, BarrasParticipacion, SelectorMeses, Variacion } from "../../components/Graficos.jsx";
import { GraficoTotalTarifas } from "../../components/GraficoTarifas.jsx";
import { cambio, clavesTarifas } from "../../lib/graficos.js";
import { PageHeader, PeriodoSelector, Vacio } from "../../ui.jsx";
import { IcoCobro, IcoDocumento, IcoPagar, IcoAlerta, IcoOk, IcoHistorial, IcoTarifas } from "../../iconos.jsx";

const periodoInicial = liquidaciones => {
  const mes = mesActual(), anio = anioActual();
  if (getLiq(liquidaciones, mes, anio)) return { mes, anio };
  return ultimoPeriodoLiquidado(liquidaciones) || { mes, anio };
};
const bs = v => `Bs.- ${fmtMoney(v)}`;

// Panel de inicio del administrador: cómo va la cobranza del período, la deuda acumulada,
// la tendencia de los últimos meses, quién paga más y los últimos movimientos.
export default function Inicio({ datos, ir }) {
  const { personas, servicios, liquidaciones, pagos } = datos;
  const tarifas = datos.tarifas;
  const [periodo, setPeriodo] = useState(() => periodoInicial(liquidaciones));
  const [mesesTarifas, setMesesTarifas] = useState(4);
  const clavesTar = useMemo(() => clavesTarifas(tarifas), [tarifas]); // tolera tarifas ausentes
  const recientesTar = clavesTar.slice(-mesesTarifas);
  // Último monto de cada servicio frente al mes anterior en que tuvo factura
  const cambiosTar = servicios.map((s, i) => {
    const vals = recientesTar.map(k => Number(tarifas?.[k]?.[s.id]) || 0).filter(v => v > 0);
    return { s, color: colorDe(i), ult: vals[vals.length - 1], pct: vals.length > 1 ? cambio(vals[vals.length - 1], vals[vals.length - 2]) : null };
  }).filter(r => r.ult);
  const { mes, anio } = periodo;
  const liq = getLiq(liquidaciones, mes, anio);

  const filas = useMemo(() => (liq ? personasDeLiquidacion(liq, personas) : [])
    .map(p => ({ p, ...saldoPeriodo(p, liq, servicios, personas, pagos, mes, anio) }))
    .filter(f => f.debe > 0), [liq, personas, servicios, pagos, mes, anio]);
  const totalPeriodo = round1(filas.reduce((s, f) => s + f.debe, 0));
  const cobrado = round1(filas.reduce((s, f) => s + Math.min(f.pagado, f.debe), 0));
  const pendiente = round1(filas.reduce((s, f) => s + Math.max(0, f.saldo), 0));
  const pagados = filas.filter(f => f.saldo <= 0).length;
  const avance = totalPeriodo > 0 ? Math.round((cobrado / totalPeriodo) * 100) : 0;

  const deudores = useMemo(() => personas.filter(p => p.activo !== false).map(p => {
    const ec = estadoCuenta(p, liquidaciones, servicios, personas, pagos);
    const pend = ec.periodos.filter(x => x.saldo > 0);
    return { p, saldo: round1(pend.reduce((s, x) => s + x.saldo, 0)), periodos: pend.map(x => x.label) };
  }).filter(d => d.saldo > 0).sort((a, b) => b.saldo - a.saldo), [personas, liquidaciones, servicios, pagos]);
  const deudaTotal = round1(deudores.reduce((s, d) => s + d.saldo, 0));

  // Últimos 6 períodos liquidados: cuánto se liquidó y cuánto se cobró de eso
  const tendencia = useMemo(() => Object.keys(liquidaciones).filter(k => /^\d{4}-\d{2}$/.test(k)).sort().slice(-6).map(k => {
    const { mes: m, anio: a, label } = periodoDeKey(k);
    const l = liquidaciones[k];
    const fs = personasDeLiquidacion(l, personas).map(p => saldoPeriodo(p, l, servicios, personas, pagos, m, a));
    const total = round1(fs.reduce((s, f) => s + f.debe, 0));
    const cob = round1(fs.reduce((s, f) => s + Math.min(f.pagado, f.debe), 0));
    return { k, label, total, cobrado: cob, pct: total > 0 ? Math.round((cob / total) * 100) : 0 };
  }), [liquidaciones, personas, servicios, pagos]);

  const reparto = filas.map((f, i) => ({ id: String(f.p.id), label: f.p.nombre, valor: f.debe, color: colorDe(i) }));
  const ultimos = useMemo(() => pagos.filter(p => p.estado === "Pagado")
    .sort((a, b) => String(b.creadoEn || b.fecha).localeCompare(String(a.creadoEn || a.fecha))).slice(0, 6), [pagos]);

  return (
    <div className="stack u-gap-20">
      <PageHeader title="Inicio" sub="Resumen general de la cobranza.">
        <button className="btn btn-primary" onClick={() => ir("cobro-rapido")}><IcoCobro />Cobro rápido</button>
        <button className="btn btn-secondary" onClick={() => ir("nuevo-pago")}><IcoPagar />Registrar pago</button>
        <button className="btn btn-secondary" onClick={() => ir("liquidaciones")}><IcoDocumento />Liquidaciones</button>
      </PageHeader>

      <div className="card card-body">
        <PeriodoSelector mes={mes} anio={anio} periodos={Object.keys(liquidaciones)} etiquetaPeriodos="Liquidados:"
          onChange={(m, a) => setPeriodo({ mes: m, anio: Number(a) })} />
      </div>

      <div className="dash-kpis">
        <div className="card stat">
          <div className="stat-label">A cobrar · {mes} {anio}</div>
          <div className="stat-value num">{bs(totalPeriodo)}</div>
          <div className="small muted">{filas.length} inquilino(s) en la liquidación</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Cobrado</div>
          <div className="stat-value num text-ok">{bs(cobrado)}</div>
          <div className="dash-avance" role="progressbar" aria-valuenow={avance} aria-valuemin={0} aria-valuemax={100} aria-label="Avance de la cobranza del período">
            <div style={{ width: `${avance}%` }} />
          </div>
          <div className="small muted">{avance}% · {pagados} de {filas.length} al día</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Pendiente del período</div>
          <div className={`stat-value num ${pendiente > 0 ? "text-danger" : "text-ok"}`}>{bs(pendiente)}</div>
          <div className="small muted">{filas.length - pagados} con saldo</div>
        </div>
        <div className="card stat">
          <div className="stat-label">Deuda acumulada</div>
          <div className={`stat-value num ${deudaTotal > 0 ? "text-danger" : "text-ok"}`}>{bs(deudaTotal)}</div>
          <div className="small muted">{deudores.length} inquilino(s) con deuda</div>
        </div>
      </div>

      {!liq ? (
        <Vacio icon={<IcoDocumento size={28} />}>No hay liquidación para {mes} {anio}. Créela en Liquidaciones.</Vacio>
      ) : (
        <div className="dash-grid">
          <div className="card">
            <div className="card-header card-title">¿Quién paga más? · {mes} {anio}</div>
            <div className="card-body dash-reparto">
              <Dona datos={reparto} centro={bs(totalPeriodo).replace("Bs.- ", "")} subCentro="Bs. total" etiqueta={`Reparto de ${mes} ${anio}`} />
              <BarrasParticipacion datos={reparto} />
            </div>
          </div>

          <div className="card">
            <div className="card-header card-title">Cobranza de los últimos meses</div>
            <ul className="dash-tendencia">
              {tendencia.map(t => (
                <li key={t.k} className={t.k === periodoKey(mes, anio) ? "es-actual" : undefined}>
                  <span className="dash-mes">{t.label}</span>
                  <div className="dash-barra" aria-hidden="true"><div style={{ width: `${t.pct}%` }} /></div>
                  <span className="small nowrap num"><span className="strong">{t.pct}%</span> <span className="muted">· {bs(t.cobrado)} de {bs(t.total)}</span></span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header row-between">
          <span className="card-title">Tarifas · ¿cómo fueron?</span>
          <div className="graf-controles">
            {clavesTar.length > 3 && <SelectorMeses valor={mesesTarifas} onChange={setMesesTarifas} />}
            <button className="btn btn-ghost btn-sm" onClick={() => ir("tarifas")}><IcoTarifas />Tarifas</button>
          </div>
        </div>
        {recientesTar.length < 2 ? (
          <p className="card-body small muted con-icono"><IcoAlerta />Cuando haya tarifas de al menos dos meses, aquí verá si subieron o bajaron.</p>
        ) : (
          <div className="card-body dash-tarifas">
            <GraficoTotalTarifas tarifas={tarifas || {}} servicios={servicios} claves={recientesTar} alto={200} />
            <ul className="dash-lista dash-tar-lista">
              {cambiosTar.map(({ s, color, ult, pct }) => (
                <li key={s.id}>
                  <i className="legend-dot" style={{ background: color }} aria-hidden="true" />
                  <span className="grow truncate">{s.icon} {s.label}</span>
                  <span className="num strong nowrap">{bs(ult)}</span>
                  <Variacion pct={pct} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="dash-grid">
        <div className="card">
          <div className="card-header row-between">
            <span className="card-title">Inquilinos con deuda</span>
            {deudores.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => ir("resumen-persona")}>Ver todos</button>}
          </div>
          {deudores.length === 0 ? (
            <p className="card-body small text-ok con-icono"><IcoOk />Todos están al día.</p>
          ) : (
            <ul className="dash-lista">
              {deudores.slice(0, 6).map(d => (
                <li key={d.p.id}>
                  <span className="grow">
                    <span className="strong">{d.p.nombre}</span>
                    <span className="xsmall muted u-d-block truncate">{d.periodos.join(", ")}</span>
                  </span>
                  <span className="num strong text-danger nowrap">{bs(d.saldo)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <div className="card-header row-between">
            <span className="card-title">Últimos pagos</span>
            <button className="btn btn-ghost btn-sm" onClick={() => ir("historial")}><IcoHistorial />Historial</button>
          </div>
          {ultimos.length === 0 ? (
            <p className="card-body small muted con-icono"><IcoAlerta />Aún no hay pagos registrados.</p>
          ) : (
            <ul className="dash-lista">
              {ultimos.map(p => (
                <li key={p.id}>
                  <span className="grow">
                    <span className="strong">{p.inquilino}</span>
                    <span className="xsmall muted u-d-block">{p.periodoMes} {p.periodoAnio} · {fmtDate(p.fecha)}{p.metodo ? ` · ${p.metodo}` : ""}</span>
                  </span>
                  <span className="num strong text-ok nowrap">{bs(p.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

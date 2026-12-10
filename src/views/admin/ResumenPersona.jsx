import { useMemo, useState } from "react";
import { estadoCuenta } from "../../lib/calculos.js";
import { fmtMoney } from "../../lib/format.js";
import { BotonWhatsApp, PageHeader, Vacio } from "../../ui.jsx";
import { compartirWhatsApp, textoEstadoCuenta, textoResumenPersonas } from "../../lib/whatsapp.js";
import { imprimirResumenPersonas } from "../../print/reportes.js";
import { IcoChevron, IcoFiesta, IcoImprimir, IcoOk, IcoRecibo } from "../../iconos.jsx";

const claseSaldo = n => (n > 0 ? "text-danger" : "text-ok");
const round1 = n => Math.round(n * 10) / 10;

// Deja solo los meses con saldo pendiente y recalcula los totales sobre ellos.
const soloMesesConDeuda = f => {
  const periodos = f.periodos.filter(p => p.saldo > 0);
  const totalDebe = round1(periodos.reduce((s, p) => s + p.debe, 0));
  const totalPagado = round1(periodos.reduce((s, p) => s + p.pagado, 0));
  return { ...f, periodos, totalDebe, totalPagado, saldoTotal: round1(totalDebe - totalPagado) };
};

export default function ResumenPersona({ cfg, datos, notificar }) {
  const { personas, servicios, liquidaciones, tarifas, pagos } = datos;
  const activas = useMemo(() => personas.filter(p => p.activo !== false), [personas]);
  const [abierto, setAbierto] = useState(null);
  const [soloDeuda, setSoloDeuda] = useState(false);

  const filas = useMemo(() => activas
    .map(p => ({ id: p.id, nombre: p.nombre, inmueble: p.inmueble, ...estadoCuenta(p, liquidaciones, servicios, activas, pagos) }))
    .filter(f => f.periodos.length > 0), [activas, liquidaciones, servicios, pagos]);
  const visibles = useMemo(() => (soloDeuda ? filas.map(soloMesesConDeuda).filter(f => f.periodos.length > 0) : filas), [filas, soloDeuda]);
  const deudaTotal = filas.reduce((s, f) => s + Math.max(0, f.saldoTotal), 0);

  const enviarEstado = data => compartirWhatsApp({
    texto: textoEstadoCuenta({ cfg, nombre: data.nombre, periodos: data.periodos, servicios, soloDeuda, enlace: window.location.origin }),
    telefono: personas.find(p => String(p.id) === String(data.id))?.telefono,
    codigoPais: cfg.codigoPais,
  });

  const compartirResumen = () => compartirWhatsApp({ texto: textoResumenPersonas({ cfg, filas: visibles, soloDeuda }), codigoPais: cfg.codigoPais });

  const imprimir = () => {
    if (!imprimirResumenPersonas({ cfg, filas: visibles, servicios, tarifas, liquidaciones, personas, soloDeuda })) {
      notificar("El navegador bloqueó la ventana de impresión. Permita ventanas emergentes.", "error");
    }
  };

  return (
    <div className="stack u-gap-20">
      <PageHeader title="Resumen por persona" sub="Estado de cuenta de cada inquilino según las liquidaciones.">
        {visibles.length > 0 && <BotonWhatsApp onCompartir={compartirResumen} notificar={notificar} title="Compartir el resumen por WhatsApp">Compartir</BotonWhatsApp>}
        <button className="btn btn-secondary" onClick={imprimir} disabled={!visibles.length}><IcoImprimir />Imprimir</button>
      </PageHeader>

      {filas.length > 0 && (
        <div className="stats">
          <div className="card stat"><div className="stat-label">Inquilinos</div><div className="stat-value">{filas.length}</div></div>
          <div className="card stat"><div className="stat-label">Con deuda</div><div className="stat-value text-danger">{filas.filter(f => f.saldoTotal > 0).length}</div></div>
          <div className="card stat"><div className="stat-label">Deuda total</div><div className="stat-value text-danger">Bs.- {fmtMoney(deudaTotal)}</div></div>
        </div>
      )}

      {filas.length > 0 && (
        <label className="check u-minh-0">
          <input type="checkbox" checked={soloDeuda} onChange={e => setSoloDeuda(e.target.checked)} /> Mostrar solo deudas (meses con saldo pendiente)
        </label>
      )}

      {filas.length === 0 ? <Vacio icon={<IcoRecibo size={28} />}>{personas.length === 0 ? "No hay personas registradas" : "No hay liquidaciones con montos para mostrar"}</Vacio>
        : visibles.length === 0 ? <Vacio icon={<IcoFiesta size={28} />}>Nadie tiene saldo pendiente</Vacio>
        : (
          <div className="list">
            {visibles.map(data => {
              const exp = abierto === data.id;
              return (
                <div key={data.id} className="card">
                  <button type="button" className="collapse-trigger" onClick={() => setAbierto(exp ? null : data.id)} aria-expanded={exp}>
                    <div className="avatar" aria-hidden="true">{String(data.nombre || "?").charAt(0).toUpperCase()}</div>
                    <div className="grow">
                      <div className="item-title">{data.nombre}</div>
                      <div className="item-meta">{data.inmueble ? `${data.inmueble} · ` : ""}{data.periodos.length} {soloDeuda ? "mes(es) adeudado(s)" : "período(s)"}</div>
                    </div>
                    <div className="u-t-right">
                      <div className={`strong num ${claseSaldo(data.saldoTotal)}`}>{data.saldoTotal > 0 ? `Bs.- ${fmtMoney(data.saldoTotal)}` : <span className="con-icono">Al día <IcoOk size={16} /></span>}</div>
                      <div className="xsmall muted num">Pagó Bs.- {fmtMoney(data.totalPagado)}</div>
                    </div>
                    <IcoChevron className="chevron" />
                  </button>
                  {exp && (
                    <div className="u-p-0-14-14">
                      <div className="row u-mb-10">
                        <BotonWhatsApp className="btn-sm" onCompartir={() => enviarEstado(data)} notificar={notificar}>Enviar estado de cuenta</BotonWhatsApp>
                      </div>
                      <div className="table-wrap table-stack">
                        <table className="table">
                          <thead>
                            <tr>
                              <th>Período</th>
                              {servicios.map(s => <th key={s.id} className="r">{s.icon} {s.label}</th>)}
                              <th className="r">Debe</th>
                              <th className="r">Pagó</th>
                              <th className="r">Saldo</th>
                            </tr>
                          </thead>
                          <tbody>
                            {data.periodos.map(per => (
                              <tr key={per.key}>
                                <td className="cell-head strong">{per.label}</td>
                                {servicios.map(s => (
                                  <td key={s.id} className="r num" data-label={`${s.icon} ${s.label}`}>{per.detalles[s.id] > 0 ? `Bs.- ${fmtMoney(per.detalles[s.id])}` : "—"}</td>
                                ))}
                                <td className="r num strong" data-label="Debe">Bs.- {fmtMoney(per.debe)}</td>
                                <td className="r num text-ok" data-label="Pagó">{per.pagado > 0 ? `Bs.- ${fmtMoney(per.pagado)}` : "—"}</td>
                                <td className={`r num strong ${claseSaldo(per.saldo)}`} data-label="Saldo">{per.saldo > 0 ? `Bs.- ${fmtMoney(per.saldo)}` : <IcoOk size={16} aria-label="Al día" />}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td className="cell-head">TOTAL</td>
                              {servicios.map(s => {
                                const t = data.periodos.reduce((sum, per) => sum + (per.detalles[s.id] || 0), 0);
                                return <td key={s.id} className="r num" data-label={`${s.icon} ${s.label}`}>{t > 0 ? `Bs.- ${fmtMoney(t)}` : "—"}</td>;
                              })}
                              <td className="r num" data-label="Debe">Bs.- {fmtMoney(data.totalDebe)}</td>
                              <td className="r num text-ok" data-label="Pagó">Bs.- {fmtMoney(data.totalPagado)}</td>
                              <td className={`r num ${claseSaldo(data.saldoTotal)}`} data-label="Saldo">Bs.- {fmtMoney(data.saldoTotal)}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
    </div>
  );
}

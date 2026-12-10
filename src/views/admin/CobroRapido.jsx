import { useState, useMemo } from "react";
import { getLiq, personasDeLiquidacion, saldoPeriodo, repartirPago, pagosDePersonaPeriodo, ultimoPeriodoLiquidado } from "../../lib/calculos.js";
import { fmtMoney, mesActual, anioActual, today, round1 } from "../../lib/format.js";
import { Field, IconoWhatsApp, Mensaje, PageHeader, PeriodoSelector, Vacio } from "../../ui.jsx";
import { enlaceWhatsApp, textoRecordatorioDeuda } from "../../lib/whatsapp.js";
import { IcoDocumento } from "../../iconos.jsx";

const periodoInicial = liquidaciones => {
  const mes = mesActual(), anio = anioActual();
  if (getLiq(liquidaciones, mes, anio)) return { mes, anio };
  return ultimoPeriodoLiquidado(liquidaciones) || { mes, anio };
};

// Cobro rápido: marcar como pagado el saldo de cada inquilino en el período elegido, sin escribir montos.
// Marcar registra un pago por el saldo pendiente; desmarcar anula los pagos de ese período
// (quedan en el historial como anulados y se pueden restaurar).
export default function CobroRapido({ cfg, datos, acciones, notificar }) {
  const { personas, servicios, liquidaciones, pagos } = datos;
  const [periodo, setPeriodo] = useState(() => periodoInicial(liquidaciones));
  const [metodo, setMetodo] = useState(cfg.metodosPago[0] || "Efectivo");
  const [fecha, setFecha] = useState(today);
  const [ocupado, setOcupado] = useState(null); // id de la persona en proceso

  const { mes, anio } = periodo;
  const liq = getLiq(liquidaciones, mes, anio);

  const filas = useMemo(() => {
    if (!liq) return [];
    return personasDeLiquidacion(liq, personas)
      .map(p => ({ persona: p, cuenta: saldoPeriodo(p, liq, servicios, personas, pagos, mes, anio) }))
      .filter(f => f.cuenta.debe > 0)
      .sort((a, b) => String(a.persona.nombre || "").localeCompare(String(b.persona.nombre || "")));
  }, [liq, personas, servicios, pagos, mes, anio]);

  const pagados = filas.filter(f => f.cuenta.saldo <= 0).length;
  const cobrado = round1(filas.reduce((s, f) => s + Math.min(f.cuenta.pagado, f.cuenta.debe), 0));
  const pendiente = round1(filas.reduce((s, f) => s + Math.max(f.cuenta.saldo, 0), 0));

  const marcarPagado = async ({ persona, cuenta }) => {
    const total = round1(cuenta.saldo);
    let montos = repartirPago(total, cuenta.pendientes);
    if (!Object.keys(montos).length) montos = repartirPago(total, cuenta.detalles);
    const pago = {
      personaId: String(persona.id), inquilino: persona.nombre, fecha, metodo,
      periodoMes: mes, periodoAnio: anio, montoRecibido: total, cambio: 0,
      montos, total, estado: "Pagado", notas: "Cobro rápido",
    };
    const r = await acciones.registrarPago(pago);
    if (r) notificar(`${persona.nombre}: pagado Bs.- ${fmtMoney(total)}`);
  };

  const anularPagos = async ({ persona }) => {
    const delPeriodo = pagosDePersonaPeriodo(pagos, persona, mes, anio);
    if (!delPeriodo.length) return;
    const suma = round1(delPeriodo.reduce((s, p) => s + (Number(p.total) || 0), 0));
    if (!confirm(`¿Anular ${delPeriodo.length} pago(s) de ${persona.nombre} en ${mes} ${anio} por Bs.- ${fmtMoney(suma)}?\nQuedarán como anulados en el Historial y se pueden restaurar.`)) return;
    for (const p of delPeriodo) await acciones.anularPago(p.id, "Desmarcado en Cobro rápido");
  };

  const alternar = async fila => {
    setOcupado(String(fila.persona.id));
    try {
      if (fila.cuenta.saldo > 0) await marcarPagado(fila);
      else await anularPagos(fila);
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="stack u-gap-20 u-mw-760 u-m-0-auto">
      <PageHeader title="Cobro rápido" sub="Marque quién pagó en el período. Se registra el saldo pendiente de cada inquilino, sin escribir montos." />

      <div className="card card-body stack">
        <Field as="div" label="Período">
          <PeriodoSelector mes={mes} anio={anio} periodos={Object.keys(liquidaciones)} etiquetaPeriodos="Liquidados:"
            onChange={(m, a) => setPeriodo({ mes: m, anio: Number(a) })} />
        </Field>
        <div className="form-grid-2">
          <Field label="Método de pago">
            <select className="select" value={metodo} onChange={e => setMetodo(e.target.value)}>
              {cfg.metodosPago.map(m => <option key={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Fecha de pago">
            <input className="input" type="date" value={fecha} onChange={e => setFecha(e.target.value || today())} />
          </Field>
        </div>
      </div>

      {!liq ? (
        <Mensaje tipo="warn">No hay liquidación para {mes} {anio}. Créela en la sección Liquidaciones.</Mensaje>
      ) : filas.length === 0 ? (
        <Vacio icon={<IcoDocumento size={28} />}>Nadie tiene montos a cobrar en {mes} {anio}</Vacio>
      ) : (
        <div className="card">
          <div className="card-header row-between">
            <span className="card-title">{pagados} de {filas.length} pagados</span>
            <span className="small num">
              <span className="text-ok strong">Cobrado Bs.- {fmtMoney(cobrado)}</span>
              {pendiente > 0 && <span className="text-danger strong u-ml-12">Pendiente Bs.- {fmtMoney(pendiente)}</span>}
            </span>
          </div>
          <ul className="cobro-lista" aria-label={`Inquilinos de ${mes} ${anio}`}>
            {filas.map(fila => {
              const { persona, cuenta } = fila;
              const pid = String(persona.id);
              const pagado = cuenta.saldo <= 0;
              const parcial = !pagado && cuenta.pagado > 0;
              const id = `cobro-${pid}`;
              return (
                <li key={pid} className={`cobro-fila${pagado ? " es-pagado" : ""}`}>
                  <input id={id} type="checkbox" className="cobro-check" checked={pagado} disabled={ocupado !== null}
                    onChange={() => alternar(fila)} aria-describedby={`${id}-det`} />
                  <label htmlFor={id} className="grow">
                    <span className="strong">{persona.nombre || "(persona eliminada)"}</span>
                    <span id={`${id}-det`} className="xsmall muted u-d-block">
                      {persona.inmueble ? `${persona.inmueble} · ` : ""}
                      {pagado ? "Pagado" : parcial ? `Pagó Bs.- ${fmtMoney(cuenta.pagado)} · falta Bs.- ${fmtMoney(cuenta.saldo)}` : "Pendiente"}
                      {ocupado === pid ? " · guardando…" : ""}
                    </span>
                  </label>
                  <span className={`num strong ${pagado ? "text-ok" : ""}`}>Bs.- {fmtMoney(pagado ? cuenta.debe : cuenta.saldo)}</span>
                  {!pagado && persona.telefono && (
                    <a className="btn btn-whatsapp btn-icon btn-sm" target="_blank" rel="noopener noreferrer"
                      href={enlaceWhatsApp(textoRecordatorioDeuda({ cfg, nombre: persona.nombre, mes, anio, saldo: cuenta.saldo, enlace: window.location.origin }), persona.telefono, cfg.codigoPais)}
                      aria-label={`Enviar recordatorio por WhatsApp a ${persona.nombre}`} title="Recordatorio por WhatsApp"><IconoWhatsApp /></a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="xsmall muted u-t-center">
        Para un pago parcial, otro monto o el detalle del cambio, use <b>Registrar Pago</b>.
      </p>
    </div>
  );
}

import { useState, useMemo } from "react";
import { getLiq, saldoPeriodo, repartirPago, ultimoPeriodoLiquidado } from "../../lib/calculos.js";
import { emptyForm, fmtMoney, round1 } from "../../lib/format.js";
import { BotonWhatsApp, Field, Mensaje, PageHeader, PeriodoSelector } from "../../ui.jsx";
import { compartirWhatsApp, textoRecibo } from "../../lib/whatsapp.js";
import BuscadorPersonas from "../../components/BuscadorPersonas.jsx";
import DetalleMontos from "../../components/DetalleMontos.jsx";
import { useMontos } from "../../hooks/useMontos.js";
import { imprimirBoleta } from "../../print/reportes.js";

const Paso = ({ n, titulo, children }) => (
  <section className="stack-sm">
    <div className="row" style={{ gap: 10 }}>
      <span className="badge badge-accent" style={{ width: 24, height: 24, padding: 0, justifyContent: "center" }}>{n}</span>
      <span className="strong">{titulo}</span>
    </div>
    {children}
  </section>
);

// Formulario vacío en el mes actual o, si ese mes no está liquidado, en el último período liquidado.
const formInicial = liquidaciones => {
  const f = emptyForm();
  if (getLiq(liquidaciones, f.periodoMes, f.periodoAnio)) return f;
  const ult = ultimoPeriodoLiquidado(liquidaciones);
  return ult ? { ...f, periodoMes: ult.mes, periodoAnio: Number(ult.anio) } : f;
};

export default function PagoNuevo({ cfg, datos, acciones, notificar }) {
  const { personas, servicios, liquidaciones, pagos } = datos;
  const [form, setForm] = useState(() => formInicial(liquidaciones));
  const [montoPagar, setMontoPagar] = useState(null); // null = el saldo pendiente completo
  const [guardado, setGuardado] = useState(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const setF = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const activas = useMemo(() => personas.filter(p => p.activo !== false), [personas]);
  const liqPeriodo = getLiq(liquidaciones, form.periodoMes, form.periodoAnio);
  const persona = personas.find(p => String(p.id) === String(form.personaId));
  const calculo = useMontos(servicios, liqPeriodo, persona, activas);
  const listo = form.personaId && form.periodoMes && form.periodoAnio;
  const recibido = Number(form.montoRecibido);

  // Lo que la persona debe en el período, lo que ya pagó (pagos parciales) y lo que falta por servicio
  const cuenta = useMemo(() => (persona && liqPeriodo
    ? saldoPeriodo(persona, liqPeriodo, servicios, activas, pagos, form.periodoMes, form.periodoAnio)
    : null), [persona, liqPeriodo, servicios, activas, pagos, form.periodoMes, form.periodoAnio]);
  const saldo = cuenta ? round1(cuenta.saldo) : 0;
  const aPagar = montoPagar === null ? saldo : round1(Number(montoPagar));
  const yaPagado = !!cuenta && saldo <= 0 && cuenta.debe > 0;

  const boleta = pago => {
    if (!imprimirBoleta({ cfg, pago, servicios })) notificar("El navegador bloqueó la ventana de impresión. Permita ventanas emergentes.", "error");
  };

  const enviarRecibo = pago => compartirWhatsApp({
    texto: textoRecibo({ cfg, pago, servicios }),
    telefono: personas.find(p => String(p.id) === String(pago.personaId))?.telefono,
    codigoPais: cfg.codigoPais,
  });

  const enviar = async () => {
    if (!liqPeriodo) return setError("No hay liquidación configurada para este período.");
    const faltan = ["personaId", "metodo", "fecha", ...(cfg.requiereNotas ? ["notas"] : [])].filter(k => !form[k]);
    if (faltan.length) return setError("Complete todos los campos obligatorios (*).");
    if (!cuenta || cuenta.debe <= 0) return setError("Esta persona no tiene montos en la liquidación de este período.");
    if (yaPagado) return setError(`✅ ${persona.nombre} ya está pagado para ${form.periodoMes} ${form.periodoAnio}.`);
    if (!(aPagar > 0)) return setError("El monto a pagar debe ser mayor a cero.");
    if (aPagar > saldo) return setError(`El monto a pagar (Bs.- ${fmtMoney(aPagar)}) supera el saldo pendiente (Bs.- ${fmtMoney(saldo)}).`);
    if (!(recibido > 0)) return setError("Indique el monto recibido.");
    if (recibido < aPagar) return setError(`El monto recibido (Bs.- ${fmtMoney(recibido)}) es menor al monto a pagar (Bs.- ${fmtMoney(aPagar)}).`);
    setError("");
    setEnviando(true);
    // Reparte lo cobrado entre los servicios que aún tienen saldo, para que el detalle sume exactamente el total
    const montos = repartirPago(aPagar, cuenta.pendientes);
    const pago = {
      ...form,
      inquilino: persona.nombre,
      montoRecibido: recibido,
      cambio: round1(recibido - aPagar),
      montos: Object.keys(montos).length ? montos : repartirPago(aPagar, cuenta.detalles),
      total: aPagar,
      estado: "Pagado",
      saldoRestante: round1(saldo - aPagar),
      pagadoAntes: round1(cuenta.pagado),
    };
    const r = await acciones.registrarPago(pago);
    setEnviando(false);
    if (!r) return;
    const registrado = { ...pago, id: r.id, creadoEn: r.creadoEn };
    setGuardado(registrado);
    setForm(formInicial(liquidaciones));
    setMontoPagar(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    boleta(registrado);
  };

  const cambioOk = recibido >= aPagar;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto" }}>
      <PageHeader title="Registrar pago" sub="Seleccione el inquilino y el período; el monto se calcula con la liquidación." />

      {guardado && (
        <div role="status" className="card card-body" style={{ marginBottom: 16, textAlign: "center", background: "var(--bg-success)", borderColor: "var(--tag-pagado-text)" }}>
          <div style={{ fontSize: 32 }} aria-hidden="true">✅</div>
          <div className="strong text-ok" style={{ fontSize: 17 }}>{cfg.textos.mensajeExito}</div>
          <div className="small text-ok" style={{ marginTop: 4, fontWeight: 600 }}>{guardado.inquilino} — Total: Bs.- {fmtMoney(guardado.total)}</div>
          {guardado.saldoRestante > 0 && (
            <div className="small" style={{ marginTop: 4 }}>Pago parcial · queda un saldo de Bs.- {fmtMoney(guardado.saldoRestante)} para {guardado.periodoMes} {guardado.periodoAnio}</div>
          )}
          <div className="row" style={{ justifyContent: "center", marginTop: 14 }}>
            <button className="btn btn-primary" onClick={() => boleta(guardado)}>🖨️ Imprimir boleta</button>
            <BotonWhatsApp onCompartir={() => enviarRecibo(guardado)} notificar={notificar}>Enviar recibo</BotonWhatsApp>
            <button className="btn btn-ghost" onClick={() => setGuardado(null)}>Cerrar</button>
          </div>
        </div>
      )}

      <div className="card card-body stack" style={{ gap: 22 }}>
        <Paso n={1} titulo="Inquilino y período">
          <Field as="div" label="Inquilino *">
            <BuscadorPersonas personas={activas} value={form.personaId} onChange={p => { setForm(prev => ({ ...prev, personaId: String(p.id), inquilino: p.nombre })); setMontoPagar(null); }} />
          </Field>
          <Field as="div" label="Período *">
            <PeriodoSelector mes={form.periodoMes} anio={form.periodoAnio} periodos={Object.keys(liquidaciones)} etiquetaPeriodos="Liquidados:"
              onChange={(m, a) => { setForm(p => ({ ...p, periodoMes: m, periodoAnio: a })); setMontoPagar(null); }} />
          </Field>
          {!liqPeriodo && (
            <Mensaje tipo="warn">⚠️ No hay liquidación configurada para {form.periodoMes} {form.periodoAnio}. Créela en la sección Liquidaciones.</Mensaje>
          )}
        </Paso>

        {listo && liqPeriodo && (
          <Paso n={2} titulo="Montos">
            <DetalleMontos liqPeriodo={liqPeriodo} periodoLabel={`${form.periodoMes} ${form.periodoAnio}`} calculo={calculo} />
            {cuenta && (
              <div className="resumen-saldo" aria-label="Estado del período">
                <div><div className="l">Total del período</div><div className="v">{fmtMoney(cuenta.debe)}</div></div>
                <div><div className="l">Ya pagado</div><div className="v">{fmtMoney(cuenta.pagado)}</div></div>
                <div><div className="l">{saldo < 0 ? "Saldo a favor" : "Saldo pendiente"}</div>
                  <div className={`v ${saldo > 0 ? "text-danger" : "saldo-favor"}`}>{fmtMoney(Math.abs(saldo))}</div></div>
              </div>
            )}
            {yaPagado && <Mensaje tipo="ok">✅ {persona.nombre} ya está pagado para {form.periodoMes} {form.periodoAnio}.</Mensaje>}
          </Paso>
        )}

        <Paso n={listo && liqPeriodo ? 3 : 2} titulo="Cobro">
          <div className="form-grid-2">
            <Field label="Fecha de pago *"><input className="input" type="date" value={form.fecha} onChange={e => setF("fecha", e.target.value)} /></Field>
            <Field label="Método de pago *">
              <select className="select" value={form.metodo} onChange={e => setF("metodo", e.target.value)}>
                <option value="">-- Seleccione --</option>
                {cfg.metodosPago.map(m => <option key={m}>{m}</option>)}
              </select>
            </Field>
          </div>
          {listo && cuenta && !yaPagado && (
            <Field label="Monto a pagar *" hint={`Por defecto el saldo pendiente (Bs.- ${fmtMoney(saldo)}). Puede cobrar menos: quedará como pago parcial.`}>
              <input className="input input-num" type="number" inputMode="decimal" step="0.1" min="0" max={saldo}
                value={montoPagar ?? String(saldo)} onChange={e => setMontoPagar(e.target.value)} />
            </Field>
          )}
          {listo && (
            <div className="form-grid-2">
              <Field label="Monto recibido *">
                <input className="input input-num" type="number" inputMode="decimal" step="0.1" min="0" value={form.montoRecibido} onChange={e => setF("montoRecibido", e.target.value)} placeholder="0" />
              </Field>
              <Field as="div" label="Cambio">
                <div className="input input-static num" style={{ color: form.montoRecibido === "" ? "var(--text-muted)" : cambioOk ? "var(--tag-pagado-text)" : "var(--danger-text)", fontSize: 17 }}>
                  {form.montoRecibido === "" ? "—" : cambioOk ? `Bs.- ${fmtMoney(round1(recibido - aPagar))}` : `Faltan Bs.- ${fmtMoney(round1(aPagar - recibido))}`}
                </div>
              </Field>
            </div>
          )}
          {cfg.mostrarCampoNotas && (
            <Field label={`Notas / Comprobante${cfg.requiereNotas ? " *" : ""}`}>
              <textarea className="textarea" value={form.notas} onChange={e => setF("notas", e.target.value)} rows={2} placeholder="Comprobante o notas adicionales" />
            </Field>
          )}
        </Paso>

        <Mensaje tipo="error">{error}</Mensaje>
        <button className="btn btn-primary btn-lg btn-block" onClick={enviar} disabled={enviando || !liqPeriodo || yaPagado}>
          {enviando ? "Guardando…" : cfg.textos.botonEnviar}
        </button>
      </div>
    </div>
  );
}

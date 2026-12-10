import { useState, useMemo } from "react";
import { SEReparto, serviciosDeLiq, totalesPersona, totalesPorPersona, totalFactorServicio, montoPagado, personasDeLiquidacion, getPersonasSnapshot } from "../../lib/calculos.js";
import { mesActual, anioActual, periodoKey, periodoDeKey, fmtMoney, fmtNum, fmtPrecio } from "../../lib/format.js";
import { BotonWhatsApp, Mensaje, PageHeader, PeriodoSelector, Vacio } from "../../ui.jsx";
import { Dona, BarrasParticipacion } from "../../components/Graficos.jsx";
import { colorDe } from "../../lib/colores.js";
import { compartirWhatsApp, textoCobroLiquidacion, textoResumenLiquidacion } from "../../lib/whatsapp.js";
import { labelReparto } from "../../hooks/useMontos.js";
import { imprimirLiquidacion, datosInformeLiquidacion } from "../../print/reportes.js";
import { IcoAlerta, IcoCasa, IcoCerrar, IcoChevron, IcoDocumento, IcoEditar, IcoEspera, IcoGuardar, IcoImprimir, IcoMarcado, IcoOk, IcoPersonas, IcoReiniciar, IcoSinMarcar } from "../../iconos.jsx";

const REPARTOS = [
  { value: SEReparto.UNIDAD, label: "1 solo pago (por unidad)" },
  { value: SEReparto.HABITACIONES, label: "Por cantidad de habitaciones" },
  { value: SEReparto.PERSONAS, label: "Por cantidad de personas" },
];
const unidadFactor = r => (r === SEReparto.HABITACIONES ? "hab" : "pers");
const round2 = n => Math.round(n * 100) / 100;

const entero = v => Math.max(1, parseInt(v, 10) || 1);

// Habitaciones/personas de cada inquilino tal como están hoy en Personas.
const factoresActuales = activas =>
  Object.fromEntries(activas.map(p => [String(p.id), { habitaciones: entero(p.habitaciones), personas: entero(p.personas) }]));

// Borrador editable de un período: lo guardado (con sus propios factores) o, si no existe, los datos actuales.
// Las liquidaciones antiguas sin `factores` toman los datos actuales, como antes.
const borradorDePeriodo = (liq, activas) => {
  const base = liq ? structuredClone(liq) : { servicios: {}, inquilinos: {} };
  if (!base.factores || Object.keys(base.factores).length === 0) base.factores = factoresActuales(activas);
  return base;
};

// Construye la liquidación a guardar a partir del borrador y las tarifas del período.
// Usa los factores del borrador (propios de este período), nunca los datos actuales de Personas.
const construirLiquidacion = (edit, servicios, tarifasPeriodo, personas) => {
  const srvEdit = serviciosDeLiq(edit);
  const data = { servicios: {}, inquilinos: edit?.inquilinos || {}, factores: {} };
  Object.entries(edit?.factores || {}).forEach(([id, f]) => {
    data.factores[id] = { habitaciones: entero(f?.habitaciones), personas: entero(f?.personas) };
  });
  servicios.forEach(s => {
    const liq = { ...(srvEdit[s.id] || {}), totalFactura: Number(tarifasPeriodo[s.id]) || 0 };
    liq.reparto = liq.reparto || s.reparto;
    const consumo = Number(tarifasPeriodo[s.id + "_consumo"]);
    if (consumo) liq.consumoTotal = consumo; else delete liq.consumoTotal;
    data.servicios[s.id] = liq;
  });
  const participantes = getPersonasSnapshot(data, personas);
  servicios.forEach(s => {
    const tf = totalFactorServicio(s, data, participantes);
    if (tf) data.servicios[s.id].valorPorFactor = round2(data.servicios[s.id].totalFactura / tf);
    else delete data.servicios[s.id].valorPorFactor;
  });
  return data;
};

export default function VistaLiquidaciones({ cfg, personas, liquidaciones, servicios, pagos, tarifas, acciones, notificar }) {
  const activas = useMemo(() => personas.filter(p => p.activo !== false), [personas]);
  const [mes, setMes] = useState(mesActual());
  const [anio, setAnio] = useState(anioActual());
  const key = periodoKey(mes, anio);
  const liqActual = liquidaciones[key] || null;
  const tarifasPeriodo = useMemo(() => tarifas[key] || {}, [tarifas, key]);
  const [edit, setEdit] = useState(() => borradorDePeriodo(liqActual, activas));
  const [origen, setOrigen] = useState({ key, liqActual });
  const [msg, setMsg] = useState(null); // { tipo: "ok" | "warn", texto }
  const [expandKey, setExpandKey] = useState(null);

  // Recarga el borrador al cambiar de período o al llegar datos nuevos; también cuando las personas
  // cargan después que la pantalla (el borrador quedó sin participantes).
  const sinParticipantes = Object.keys(edit?.factores || {}).length === 0 && activas.length > 0;
  if (origen.key !== key || origen.liqActual !== liqActual || sinParticipantes) {
    setOrigen({ key, liqActual });
    setEdit(borradorDePeriodo(liqActual, activas));
  }

  const borrador = useMemo(() => construirLiquidacion(edit, servicios, tarifasPeriodo, personas), [edit, servicios, tarifasPeriodo, personas]);
  const inquilinosEdit = edit?.inquilinos || {};
  // Quienes participan en este período, con sus datos (aunque hoy estén inactivos o eliminados)
  const participantes = useMemo(() => Object.keys(edit?.factores || {}).map(id =>
    personas.find(p => String(p.id) === id) || { id, nombre: "(persona eliminada)" }), [edit, personas]);
  const noParticipan = activas.filter(p => !Object.prototype.hasOwnProperty.call(edit?.factores || {}, String(p.id)));
  const factoresCambiados = participantes.some(p => {
    const f = edit.factores[String(p.id)];
    const a = activas.find(x => String(x.id) === String(p.id));
    return a && (entero(f.habitaciones) !== entero(a.habitaciones) || entero(f.personas) !== entero(a.personas));
  }) || noParticipan.length > 0;

  const setFactor = (pid, campo, valor) => setEdit(prev => ({
    ...prev, factores: { ...prev.factores, [pid]: { ...prev.factores[pid], [campo]: valor } },
  }));
  const agregarParticipante = p => setEdit(prev => ({
    ...prev, factores: { ...prev.factores, [String(p.id)]: { habitaciones: entero(p.habitaciones), personas: entero(p.personas) } },
  }));
  const quitarParticipante = pid => setEdit(prev => {
    const factores = { ...prev.factores };
    const inquilinos = { ...(prev.inquilinos || {}) };
    delete factores[pid];
    delete inquilinos[pid];
    return { ...prev, factores, inquilinos };
  });
  // Reparto del borrador (se actualiza al cambiar habitaciones, personas o servicios)
  const repartoInq = useMemo(() => {
    const base = getPersonasSnapshot(borrador, personas);
    return participantes.map((p, i) => ({ id: String(p.id), label: p.nombre, valor: totalesPersona(borrador, p, servicios, base).total, color: colorDe(i) }))
      .filter(r => r.valor > 0);
  }, [borrador, personas, participantes, servicios]);
  const totalReparto = repartoInq.reduce((s, r) => s + r.valor, 0);
  const usarDatosActuales = () => setEdit(prev => ({ ...prev, factores: factoresActuales(activas) }));
  const sinTarifas = !servicios.some(s => Number(tarifasPeriodo[s.id]) > 0);

  const cambiarPeriodo = (m, a) => { setMes(m); setAnio(Number(a)); };
  const editarPeriodo = k => {
    const p = periodoDeKey(k);
    cambiarPeriodo(p.mes, p.anio);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const setReparto = (servicioId, reparto) => setEdit(prev => {
    const base = prev || { servicios: {}, inquilinos: {} };
    const srv = serviciosDeLiq(base);
    return { ...base, servicios: { ...srv, [servicioId]: { ...(srv[servicioId] || {}), reparto } } };
  });

  const setAsignados = (pid, fn) => setEdit(prev => {
    const base = prev || { servicios: {}, inquilinos: {} };
    const inq = base.inquilinos || {};
    return { ...base, inquilinos: { ...inq, [pid]: { ...(inq[pid] || {}), servicios: fn(inq[pid]?.servicios || []) } } };
  });

  const toggleServicioInquilino = (pid, sid) =>
    setAsignados(pid, lista => (lista.includes(sid) ? lista.filter(x => x !== sid) : [...lista, sid]));

  const todosTienen = sid => participantes.length > 0 && participantes.every(p => (inquilinosEdit[String(p.id)]?.servicios || []).includes(sid));
  const toggleAllServicio = sid => {
    const todos = todosTienen(sid);
    participantes.forEach(p => setAsignados(String(p.id), lista =>
      todos ? lista.filter(x => x !== sid) : (lista.includes(sid) ? lista : [...lista, sid])));
  };

  const guardar = async () => {
    const conTarifa = servicios.filter(s => Number(tarifasPeriodo[s.id]) > 0);
    if (conTarifa.length === 0) {
      setMsg({ tipo: "warn", texto: `Primero cargue las tarifas de ${mes} ${anio} en la sección Tarifas` });
      setTimeout(() => setMsg(null), 5000);
      return;
    }
    if (participantes.length === 0) {
      setMsg({ tipo: "warn", texto: "Agregue al menos un inquilino al período" });
      setTimeout(() => setMsg(null), 5000);
      return;
    }
    const sinTarifa = servicios.filter(s => !(Number(tarifasPeriodo[s.id]) > 0));
    if (sinTarifa.length && !confirm(`Sin tarifa (no se cobrarán): ${sinTarifa.map(s => s.label).join(", ")}.\n¿Guardar la liquidación igualmente?`)) return;
    const r = await acciones.guardarLiquidacion(key, borrador);
    if (r) { setMsg({ tipo: "ok", texto: `Liquidación guardada para ${mes} ${anio}` }); setTimeout(() => setMsg(null), 3000); }
  };

  const contexto = (clave, liq) => ({ cfg, clave, liq, servicios, personas, pagos });
  const imprimir = (clave, liq) => {
    if (!imprimirLiquidacion(contexto(clave, liq))) notificar("El navegador bloqueó la ventana de impresión. Permita ventanas emergentes.", "error");
  };
  const pdf = async (clave, liq) => {
    try {
      const { descargarPdfLiquidacion } = await import("../../print/liquidacionPdf.js");
      await descargarPdfLiquidacion(contexto(clave, liq));
    } catch (e) {
      notificar("No se pudo generar el PDF: " + e.message, "error");
    }
  };
  // Resumen para el grupo: en el celular adjunta el PDF; en la computadora envía el texto
  const compartirResumen = async (clave, liq) => {
    const ctx = contexto(clave, liq);
    const texto = textoResumenLiquidacion({ cfg, d: datosInformeLiquidacion(ctx) });
    let archivo;
    try {
      const { archivoPdfLiquidacion } = await import("../../print/liquidacionPdf.js");
      archivo = await archivoPdfLiquidacion(ctx);
    } catch { /* sin PDF se comparte solo el texto */ }
    return compartirWhatsApp({ texto, archivo, codigoPais: cfg.codigoPais });
  };

  return (
    <div className="stack u-gap-20">
      <PageHeader title="Liquidaciones" sub="Reparte las facturas del mes entre los inquilinos según las tarifas registradas." />

      <div className="card">
        <div className="card-body stack">
          <div className="field">
            <div className="row-between">
              <span className="label">Período</span>
              <span className={`badge ${liqActual ? "badge-ok" : "badge-warn"}`}>{liqActual ? <><IcoOk size={14} />Configurado</> : <><IcoAlerta size={14} />Sin configurar</>}</span>
            </div>
            <PeriodoSelector mes={mes} anio={anio} onChange={cambiarPeriodo} periodos={Object.keys(liquidaciones)} etiquetaPeriodos="Liquidados:" />
          </div>

          {sinTarifas && <Mensaje tipo="warn">No hay tarifas cargadas para {mes} {anio}. Regístrelas primero en la sección Tarifas.</Mensaje>}

          <div className="stack-sm">
            <div className="label">Servicios del período</div>
            <div className="liq-servicios">
            {servicios.map(s => {
              const liq = borrador.servicios[s.id];
              const tf = totalFactorServicio(s, borrador, personas);
              const precio = tf ? round2(liq.totalFactura / tf) : 0;
              const porUnidad = liq.reparto === SEReparto.UNIDAD;
              const u = unidadFactor(liq.reparto);
              return (
                <div key={s.id} className="card u-sh-none u-bg-bg-muted u-p-14">
                  <div className="row-between u-ai-start">
                    <div>
                      <div className="strong">{s.icon} {s.label}</div>
                      <div className="xsmall muted">
                        {liq.totalFactura > 0 ? (porUnidad ? `Bs.- ${fmtMoney(liq.totalFactura)} por inquilino` : `Factura Bs.- ${fmtMoney(liq.totalFactura)}`) : "Sin tarifa"}
                        {liq.consumoTotal ? ` · ${fmtNum(liq.consumoTotal)} ${s.unit}` : ""}
                      </div>
                    </div>
                    {liq.totalFactura > 0 && tf > 0 && (
                      <div className="u-t-right">
                        <div className="strong num text-accent">Bs.- {fmtPrecio(precio)}/{u}</div>
                        <div className="xsmall muted num">× {fmtNum(tf)} {u}</div>
                      </div>
                    )}
                  </div>
                  <select className="select u-mt-10" value={liq.reparto} onChange={e => setReparto(s.id, e.target.value)} aria-label={`Reparto ${s.label}`}>
                    {REPARTOS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
              );
            })}
            </div>
          </div>

          {(participantes.length > 0 || noParticipan.length > 0) && (
            <div className="stack-sm">
              <div className="row-between u-ai-start">
                <div>
                  <div className="label con-icono"><IcoPersonas size={16} />Inquilinos de {mes} {anio}</div>
                  <div className="hint">Habitaciones y personas <b>de este período</b> (no cambian los datos de Personas ni otros meses). Un inquilino <b>sin ninguna marca</b> participa de todos los servicios.</div>
                </div>
                {factoresCambiados && activas.length > 0 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={usarDatosActuales} title="Reemplaza habitaciones, personas y participantes de este período por los datos actuales de Personas">
                    <IcoReiniciar />Usar datos actuales
                  </button>
                )}
              </div>
              {/* Tabla de asignación: en pantallas medianas y grandes, una columna por servicio con la marca
                  "todos" en el encabezado; en el celular cada inquilino es una tarjeta (index.css .asig). */}
              <div className="liq-inq-grid">
              <div className="asig" style={{ "--n": servicios.length }}>
                <div className="asig-fila asig-cab">
                  <span className="asig-nombre">Inquilino</span>
                  <span className="asig-num"><IcoCasa size={14} />Hab.</span>
                  <span className="asig-num"><IcoPersonas size={14} />Pers.</span>
                  <span className="asig-todos-movil">Marcar a todos:</span>
                  {servicios.map(s => (
                    <button key={s.id} type="button" className="asig-srv-cab" onClick={() => toggleAllServicio(s.id)} aria-pressed={todosTienen(s.id)}
                      title={todosTienen(s.id) ? `Quitar ${s.label} a todos` : `Marcar ${s.label} a todos`} aria-label={`Marcar ${s.label} a todos`}>
                      <span aria-hidden="true">{s.icon}</span>
                      <span className="asig-srv-nombre">{s.label}</span>
                      {todosTienen(s.id) ? <IcoMarcado size={15} /> : <IcoSinMarcar size={15} />}
                    </button>
                  ))}
                  <span className="asig-quitar" />
                </div>
                {participantes.map(p => {
                  const pid = String(p.id);
                  const asignados = inquilinosEdit[pid]?.servicios || [];
                  const f = edit.factores[pid] || {};
                  return (
                    <div key={pid} className="asig-fila">
                      <div className="asig-nombre">
                        <span className="strong">{p.nombre}</span>
                        {p.activo === false && <span className="xsmall muted"> · inactivo</span>}
                        {asignados.length === 0 && <span className="badge asig-badge">todos</span>}
                      </div>
                      <label className="asig-num">
                        <span className="asig-etq"><IcoCasa size={14} />Hab.</span>
                        <input className="input input-num" type="number" inputMode="numeric" min="1" step="1"
                          aria-label={`Habitaciones de ${p.nombre} en ${mes} ${anio}`} value={f.habitaciones ?? ""} onChange={e => setFactor(pid, "habitaciones", e.target.value)} />
                      </label>
                      <label className="asig-num">
                        <span className="asig-etq"><IcoPersonas size={14} />Pers.</span>
                        <input className="input input-num" type="number" inputMode="numeric" min="1" step="1"
                          aria-label={`Personas de ${p.nombre} en ${mes} ${anio}`} value={f.personas ?? ""} onChange={e => setFactor(pid, "personas", e.target.value)} />
                      </label>
                      {servicios.map(s => (
                        <label key={s.id} className="asig-srv" title={s.label}>
                          <input type="checkbox" aria-label={`${s.label} para ${p.nombre}`} checked={asignados.includes(s.id)} onChange={() => toggleServicioInquilino(pid, s.id)} />
                          <span className="asig-srv-movil" aria-hidden="true">{s.icon} {s.label}</span>
                        </label>
                      ))}
                      <button type="button" className="btn btn-ghost btn-icon btn-sm asig-quitar" onClick={() => quitarParticipante(pid)}
                        aria-label={`Quitar a ${p.nombre} de ${mes} ${anio}`} title="Quitar de este período"><IcoCerrar /></button>
                    </div>
                  );
                })}
              </div>
              {repartoInq.length > 0 && (
                <div className="card u-sh-none liq-reparto">
                  <div className="card-header row-between">
                    <span className="card-title">¿Quién paga más?</span>
                    <span className="xsmall muted">{mes} {anio}</span>
                  </div>
                  <div className="card-body dash-reparto">
                    <Dona datos={repartoInq} centro={fmtMoney(totalReparto)} subCentro="Bs. total" etiqueta={`Reparto de ${mes} ${anio}`} />
                    <BarrasParticipacion datos={repartoInq} />
                  </div>
                </div>
              )}
              </div>
              {noParticipan.length > 0 && (
                <div className="row u-gap-6 u-fx-wrap">
                  <span className="xsmall muted">No participan en {mes} {anio}:</span>
                  {noParticipan.map(p => (
                    <button key={p.id} type="button" className="btn btn-secondary btn-sm" onClick={() => agregarParticipante(p)}>+ {p.nombre}</button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="card-footer stack-sm">
          {msg && <Mensaje tipo={msg.tipo}>{msg.texto}</Mensaje>}
          <button className="btn btn-primary btn-lg btn-block" onClick={guardar}><IcoGuardar />Guardar liquidación para {mes} {anio}</button>
        </div>
      </div>

      <div>
        <h2 className="section-title">Historial de liquidaciones</h2>
        {Object.keys(liquidaciones).length === 0 ? <Vacio icon={<IcoDocumento size={28} />}>No hay liquidaciones configuradas aún</Vacio> : (
          <div className="list">
            {Object.entries(liquidaciones).sort((a, b) => b[0].localeCompare(a[0])).map(([k, v]) => (
              <TarjetaLiquidacion key={k} cfg={cfg} clave={k} liq={v} servicios={servicios} personas={personas} pagos={pagos} actual={k === key} notificar={notificar}
                expandido={expandKey === k} onToggle={() => setExpandKey(expandKey === k ? null : k)}
                onEditar={() => editarPeriodo(k)} onImprimir={() => imprimir(k, v)} onPdf={() => pdf(k, v)} onCompartir={() => compartirResumen(k, v)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TarjetaLiquidacion({ cfg, clave, liq, servicios, personas, pagos, actual, notificar, expandido, onToggle, onEditar, onImprimir, onPdf, onCompartir }) {
  const { label, mes, anio } = periodoDeKey(clave);
  // Quienes participaron en esta liquidación (aunque hoy estén inactivos)
  const gente = useMemo(() => personasDeLiquidacion(liq, personas), [liq, personas]);
  const totInq = useMemo(() => totalesPorPersona(liq, servicios, gente), [liq, servicios, gente]);
  const pagado = p => montoPagado(pagos, p, mes, anio) > 0;
  const conMonto = gente.filter(p => totInq[String(p.id)]?.total > 0);
  const totalPagados = conMonto.filter(pagado).length;
  const totalPendientes = conMonto.length - totalPagados;
  const total = Object.values(totInq).reduce((s, i) => s + i.total, 0);
  const totalServicio = s => Object.values(totInq).reduce((sum, i) => sum + (i.detalles[s.id] || 0), 0);

  const enviarCobro = p => {
    const datos = totInq[String(p.id)];
    const texto = textoCobroLiquidacion({ cfg, periodo: label, nombre: p.nombre || "", detalles: datos.detalles, total: datos.total, servicios, pagado: pagado(p), enlace: window.location.origin });
    return compartirWhatsApp({ texto, telefono: p.telefono, codigoPais: cfg.codigoPais });
  };

  return (
    <div className={`card ${actual ? "card-actual" : ""}`}>
      <button type="button" className="collapse-trigger" onClick={onToggle} aria-expanded={expandido}>
        <div className="grow">
          <div className="row">
            <span className="item-title">{label}</span>
            {totalPendientes === 0 && totalPagados > 0
              ? <span className="badge badge-ok"><IcoOk size={14} />Todo pagado</span>
              : <span className="badge badge-warn">{totalPendientes} pendiente(s)</span>}
          </div>
          <div className="xsmall muted u-mt-4">
            {servicios.map(s => { const st = totalServicio(s); return st > 0 ? <span key={s.id} className="nowrap u-mr-10 u-d-inline-block">{s.icon} Bs.- {fmtMoney(st)}</span> : null; })}
          </div>
        </div>
        <div className="u-t-right">
          <div className="strong num">Bs.- {fmtMoney(total)}</div>
          <div className="xsmall muted">{totalPagados}/{conMonto.length} pagados</div>
        </div>
        <IcoChevron className="chevron" />
      </button>
      <div className="row u-p-0-18-14 u-gap-6">
        <button className="btn btn-secondary btn-sm" onClick={onEditar}><IcoEditar />Editar</button>
        <button className="btn btn-secondary btn-sm" onClick={onImprimir}><IcoImprimir />Imprimir</button>
        <button className="btn btn-secondary btn-sm" onClick={onPdf}><IcoDocumento />PDF</button>
        <BotonWhatsApp className="btn-sm" onCompartir={onCompartir} notificar={notificar} title="Compartir el resumen por WhatsApp">Compartir</BotonWhatsApp>
      </div>

      {expandido && (
        <div className="u-p-0-14-14">
          <div className="table-wrap table-stack">
            <table className="table">
              <thead>
                <tr>
                  <th>Inquilino</th>
                  {servicios.map(s => <th key={s.id} className="r">{s.icon} {s.label}</th>)}
                  <th className="r">Total</th>
                  <th className="c">Estado</th>
                  <th className="c">Enviar</th>
                </tr>
              </thead>
              <tbody>
                {gente.map(p => {
                  const datos = totInq[String(p.id)];
                  if (!datos || datos.total <= 0) return null;
                  const f = liq.factores?.[String(p.id)];
                  return (
                    <tr key={p.id}>
                      <td className="cell-head">
                        <div className="strong">{datos.nombre || "(persona eliminada)"}{p.activo === false && <span className="xsmall muted u-fw-400"> · inactivo</span>}</div>
                        <div className="xsmall muted">{datos.inmueble ? `${datos.inmueble} · ` : ""}<IcoCasa size={12} /> {f?.habitaciones || p.habitaciones || 1} hab · <IcoPersonas size={12} /> {f?.personas || p.personas || 1} pers</div>
                      </td>
                      {servicios.map(s => (
                        <td key={s.id} className="r num" data-label={`${s.icon} ${s.label}`}>{datos.detalles[s.id] > 0 ? `Bs.- ${fmtMoney(datos.detalles[s.id])}` : "—"}</td>
                      ))}
                      <td className="r num strong text-accent" data-label="Total">Bs.- {fmtMoney(datos.total)}</td>
                      <td className="c" data-label="Estado">
                        {pagado(p) ? <span className="badge badge-ok"><IcoOk size={14} />Pagado</span> : <span className="badge badge-warn"><IcoEspera size={14} />Pendiente</span>}
                      </td>
                      <td className="c" data-label="Enviar cobro">
                        <BotonWhatsApp soloIcono className="btn-sm" onCompartir={() => enviarCobro(p)} notificar={notificar}
                          title={p.telefono ? `Enviar a ${datos.nombre} por WhatsApp` : `Enviar a ${datos.nombre} (sin teléfono: elija el contacto)`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="cell-head">Totales</td>
                  {servicios.map(s => { const t = totalServicio(s); return <td key={s.id} className="r num" data-label={`${s.icon} ${s.label}`}>{t > 0 ? `Bs.- ${fmtMoney(t)}` : "—"}</td>; })}
                  <td className="r num text-accent" data-label="Total">Bs.- {fmtMoney(total)}</td>
                  <td data-label=""></td>
                  <td data-label=""></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="xsmall muted u-mt-8">
            Reparto: {servicios.map(s => {
              const ft = totalFactorServicio(s, liq, gente);
              const r = serviciosDeLiq(liq)[s.id]?.reparto || s.reparto;
              return <span key={s.id} className="u-mr-10">{s.icon} {labelReparto(r)}{ft ? ` (${fmtNum(ft)} ${unidadFactor(r)})` : ""}</span>;
            })}
          </div>
        </div>
      )}
    </div>
  );
}

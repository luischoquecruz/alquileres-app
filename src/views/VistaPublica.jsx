import { useState, useMemo } from "react";
import { getLiq, estadoCuenta, ultimoPeriodoLiquidado } from "../lib/calculos.js";
import { emptyForm, fmtMoney, round1 } from "../lib/format.js";
import { BotonWhatsApp, Field, Mensaje, PeriodoSelector, SelectorTema } from "../ui.jsx";
import { compartirWhatsApp, textoEstadoCuenta } from "../lib/whatsapp.js";
import BuscadorPersonas from "../components/BuscadorPersonas.jsx";
import DetalleMontos from "../components/DetalleMontos.jsx";
import { useMontos } from "../hooks/useMontos.js";
import { imprimirDeuda } from "../print/reportes.js";
import { IcoAlerta, IcoCandado, IcoEnlace, IcoImprimir } from "../iconos.jsx";

export default function VistaPublica({ cfg, datos, esLocal, errorCarga, cargando, onLoginClick, tema, setTema, onSetUrl, notificar, consultarDeuda }) {
  const { personas, servicios, liquidaciones, tarifas } = datos;
  const [form, setForm] = useState(emptyForm());
  const [setupUrl, setSetupUrl] = useState("");
  // Con "consulta con PIN" el servidor no envía pagos: se piden por persona tras verificar su PIN.
  const conPin = !!datos.config?.consultaConPin;
  const [pin, setPin] = useState("");
  const [consulta, setConsulta] = useState(null); // { personaId, pagos }
  const [errorPin, setErrorPin] = useState("");
  const [verificando, setVerificando] = useState(false);
  const [periodoElegido, setPeriodoElegido] = useState(false);

  // Abre en el último período liquidado si el mes actual aún no tiene liquidación (los datos llegan después del primer render)
  const ultimo = ultimoPeriodoLiquidado(liquidaciones);
  if (!periodoElegido && ultimo && !getLiq(liquidaciones, form.periodoMes, form.periodoAnio)) {
    setPeriodoElegido(true);
    setForm(f => ({ ...f, periodoMes: ultimo.mes, periodoAnio: Number(ultimo.anio) }));
  }

  const activas = useMemo(() => personas.filter(p => p.activo !== false), [personas]);
  const liqPeriodo = getLiq(liquidaciones, form.periodoMes, form.periodoAnio);
  const personaSel = personas.find(p => String(p.id) === String(form.personaId));
  const desbloqueado = !conPin || (consulta && String(consulta.personaId) === String(form.personaId));
  const pagos = useMemo(() => (conPin ? (desbloqueado ? consulta.pagos : []) : datos.pagos), [conPin, desbloqueado, consulta, datos.pagos]);

  const verificarPin = async e => {
    e.preventDefault();
    if (!personaSel || verificando) return;
    setErrorPin("");
    setVerificando(true);
    const r = await consultarDeuda(personaSel.id, pin.trim());
    setVerificando(false);
    if (!r.ok) return setErrorPin(r.error || "PIN incorrecto");
    setConsulta({ personaId: personaSel.id, pagos: r.pagos || [] });
    setPin("");
  };
  const calculo = useMontos(servicios, liqPeriodo, personaSel, activas);

  const deuda = useMemo(() => {
    if (!personaSel || !desbloqueado) return { periodos: [], total: 0, aFavor: 0 };
    const todos = estadoCuenta(personaSel, liquidaciones, servicios, activas, pagos).periodos;
    const periodos = todos.filter(p => p.saldo > 0);
    const aFavor = round1(-todos.filter(p => p.saldo < 0).reduce((s, p) => s + p.saldo, 0));
    return { periodos, total: round1(periodos.reduce((s, p) => s + p.saldo, 0)), aFavor };
  }, [personaSel, desbloqueado, liquidaciones, servicios, activas, pagos]);

  const imprimir = () => {
    if (!imprimirDeuda({ cfg, persona: personaSel, periodos: deuda.periodos, servicios, tarifas })) {
      notificar("El navegador bloqueó la ventana de impresión. Permita ventanas emergentes.", "error");
    }
  };

  const listo = form.personaId && form.periodoMes && form.periodoAnio;
  const serviciosConDeuda = servicios.filter(s => deuda.periodos.some(d => d.detalles[s.id] > 0));

  return (
    <div className="public">
      <div className="public-inner">
        <header className="hero">
          <div className="hero-eyebrow">{cfg.orgNombre} — {cfg.orgSubtitulo}</div>
          <h1 className="hero-title">{cfg.appTitulo}</h1>
          <p className="hero-sub">{cfg.appSubtitulo}</p>
        </header>

        {esLocal && personas.length === 0 && (
          <div className="card card-body stack-sm u-t-center">
            <div className="modal-icono"><IcoEnlace size={26} /></div>
            <div className="card-title">Conectar con Google Sheets</div>
            <p className="small muted">Ingrese la URL de su despliegue de Google Apps Script para sincronizar los datos.</p>
            <input className="input input-mono" value={setupUrl} onChange={e => setSetupUrl(e.target.value)} placeholder="https://script.google.com/macros/s/..." aria-label="URL de Apps Script" />
            <button className="btn btn-primary btn-block" onClick={() => onSetUrl(setupUrl)} disabled={!setupUrl.trim()}>Conectar y cargar datos</button>
          </div>
        )}

        <Mensaje tipo="error">{errorCarga && `No se pudieron cargar los datos: ${errorCarga}`}</Mensaje>

        {/* En pantallas anchas: selección a la izquierda y detalle a la derecha (index.css .publica-grid) */}
        <div className="card card-body publica-grid">
          <div className="stack publica-col-sel">
          <Field as="div" label="Inquilino">
            <BuscadorPersonas personas={activas} value={form.personaId} onChange={p => { setForm(prev => ({ ...prev, personaId: String(p.id), inquilino: p.nombre })); setErrorPin(""); }}
              placeholder={cargando && personas.length === 0 ? "Cargando…" : "Busque su nombre"} />
          </Field>
          <Field as="div" label="Período">
            <PeriodoSelector mes={form.periodoMes} anio={form.periodoAnio} periodos={Object.keys(liquidaciones)} etiquetaPeriodos="Disponibles:"
              onChange={(m, a) => { setPeriodoElegido(true); setForm(p => ({ ...p, periodoMes: m, periodoAnio: a })); }} />
          </Field>

          {conPin && personaSel && !desbloqueado && (
            <form className="stack-sm" onSubmit={verificarPin}>
              <Field label="PIN para ver su deuda" hint="Se lo entrega el administrador. Su deuda solo se muestra con el PIN correcto.">
                <div className="row u-fx-nowrap">
                  <input className="input input-num" type="password" inputMode="numeric" autoComplete="off" maxLength={8}
                    value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ""))} aria-describedby="pin-error" />
                  <button type="submit" className="btn btn-primary" disabled={verificando || pin.length < 4}>{verificando ? "Verificando…" : "Ver mi deuda"}</button>
                </div>
              </Field>
              <div id="pin-error"><Mensaje tipo="error">{errorPin}</Mensaje></div>
            </form>
          )}

          {!liqPeriodo && !cargando && (
            <Mensaje tipo="warn">No hay liquidación para {form.periodoMes} {form.periodoAnio}. Elija uno de los períodos disponibles o consulte al administrador.</Mensaje>
          )}
          </div>

          <div className="stack publica-col-det">

          {listo && liqPeriodo && <DetalleMontos liqPeriodo={liqPeriodo} periodoLabel={`${form.periodoMes} ${form.periodoAnio}`} calculo={calculo} />}

          {deuda.total > 0 && (
            <div className="stack-sm">
              <div className="row-between">
                <div className="strong text-danger con-icono"><IcoAlerta />Deuda acumulada — Bs.- {fmtMoney(deuda.total)}</div>
                <div className="row">
                  <button className="btn btn-secondary btn-sm" onClick={imprimir}><IcoImprimir />Imprimir</button>
                  <BotonWhatsApp className="btn-sm" notificar={notificar} title="Compartir el detalle de la deuda por WhatsApp"
                    onCompartir={() => compartirWhatsApp({ texto: textoEstadoCuenta({ cfg, nombre: personaSel.nombre, periodos: deuda.periodos, servicios, soloDeuda: true }), codigoPais: cfg.codigoPais })}>
                    Compartir
                  </BotonWhatsApp>
                </div>
              </div>
              <div className="table-wrap table-stack">
                <table className="table">
                  <thead>
                    <tr><th>Período</th><th>Servicios</th><th className="r">Pagado</th><th className="r">Saldo</th></tr>
                  </thead>
                  <tbody>
                    {deuda.periodos.map(d => (
                      <tr key={d.key}>
                        <td className="cell-head strong">{d.label}</td>
                        <td data-label="Servicios">
                          <span>
                            {serviciosConDeuda.filter(s => d.detalles[s.id] > 0).map(s => (
                              <span key={s.id} className="xsmall nowrap u-d-block">{s.icon} Bs.- {fmtMoney(d.detalles[s.id])}</span>
                            ))}
                            <span className="strong num u-d-block">Bs.- {fmtMoney(d.debe)}</span>
                          </span>
                        </td>
                        <td className="r num" data-label="Pagado">Bs.- {fmtMoney(d.pagado)}</td>
                        <td className="r num strong text-danger" data-label="Saldo">Bs.- {fmtMoney(d.saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {deuda.aFavor > 0 && (
            <Mensaje tipo="ok">Saldo a favor — Bs.- {fmtMoney(deuda.aFavor)} (pagó de más en algún período; consulte al administrador).</Mensaje>
          )}

          {listo && <p className="xsmall muted u-t-center">Los pagos los registra el administrador.</p>}
          </div>
        </div>

        <footer className="public-footer">
          <button className="btn btn-ghost" onClick={onLoginClick}><IcoCandado />Iniciar sesión</button>
          <SelectorTema tema={tema} onChange={setTema} compacto />
        </footer>
      </div>
    </div>
  );
}

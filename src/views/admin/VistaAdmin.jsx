import { useState, useMemo, useEffect } from "react";
import { useMobile } from "../../hooks/useMobile.js";
import PagoNuevo from "./PagoNuevo.jsx";
import Inicio from "./Inicio.jsx";
import CobroRapido from "./CobroRapido.jsx";
import Historial from "./Historial.jsx";
import InformeFinanciero from "./InformeFinanciero.jsx";
import ResumenPersona from "./ResumenPersona.jsx";
import VistaLiquidaciones from "./VistaLiquidaciones.jsx";
import VistaServicios from "./VistaServicios.jsx";
import VistaPersonas from "./VistaPersonas.jsx";
import VistaTarifas from "./VistaTarifas.jsx";
import VistaUsuarios from "./VistaUsuarios.jsx";
import VistaRegistro from "./VistaRegistro.jsx";
import { filtrosIniciales, aplicarFiltros } from "../../lib/filtros.js";
import { SelectorTema } from "../../ui.jsx";
import { IcoCandado, IcoCobro, IcoInicio, IcoConfig, IcoDocumento, IcoEspera, IcoFinanzas, IcoHistorial, IcoLlave, IcoLocal, IcoMenu, IcoPagar, IcoPaquete, IcoPersonas, IcoRecargar, IcoRecibo, IcoRegistro, IcoSalir, IcoTarifas } from "../../iconos.jsx";

// Secciones agrupadas; `corto` se usa en la navegación inferior del celular.
const GRUPOS = [
  ["Operación", [
    { id: "inicio", label: "Inicio", corto: "Inicio", Icono: IcoInicio },
    { id: "cobro-rapido", label: "Cobro rápido", corto: "Cobro", Icono: IcoCobro },
    { id: "nuevo-pago", label: "Registrar Pago", corto: "Registrar", Icono: IcoPagar },
    { id: "historial", label: "Historial", corto: "Historial", Icono: IcoHistorial, cuenta: d => d.pagos.filter(p => p.estado !== "Anulado").length },
    { id: "liquidaciones", label: "Liquidaciones", corto: "Liquidar", Icono: IcoDocumento },
    { id: "tarifas", label: "Tarifas", corto: "Tarifas", Icono: IcoTarifas },
  ]],
  ["Reportes", [
    { id: "informe", label: "Resumen Financiero", corto: "Finanzas", Icono: IcoFinanzas },
    { id: "resumen-persona", label: "Resumen por Persona", corto: "Por persona", Icono: IcoRecibo },
  ]],
  ["Administración", [
    { id: "personas", label: "Personas", corto: "Personas", Icono: IcoPersonas, cuenta: d => d.personas.length },
    { id: "servicios", label: "Servicios", corto: "Servicios", Icono: IcoPaquete, cuenta: d => d.servicios.length },
    { id: "usuarios", label: "Usuarios", corto: "Usuarios", Icono: IcoCandado },
    { id: "registro", label: "Registro de cambios", corto: "Registro", Icono: IcoRegistro },
  ]],
];
const SECCIONES = GRUPOS.flatMap(([, items]) => items);
const NAV_MOVIL = ["inicio", "cobro-rapido", "historial", "liquidaciones"];

const nombreAccesible = (s, datos) => `${s.label}${s.cuenta ? ` (${s.cuenta(datos)})` : ""}`;

export default function VistaAdmin({ cfg, datos, acciones, sesion, cargando, esLocal, onRecargar, onLogout, onConfig, onCambiarPassword, tema, setTema, notificar, cargarRegistro }) {
  const { personas, servicios, pagos, liquidaciones, tarifas, usuarios } = datos;
  const isMobile = useMobile();
  const [tab, setTab] = useState("inicio");
  const [masAbierto, setMasAbierto] = useState(false);
  const [filtros, setFiltros] = useState(filtrosIniciales);
  const filtrados = useMemo(() => aplicarFiltros(pagos, filtros), [pagos, filtros]);

  const ir = id => {
    setTab(id);
    setMasAbierto(false);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    if (!masAbierto) return;
    const esc = e => { if (e.key === "Escape") setMasAbierto(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [masAbierto]);

  const comunes = { cfg, acciones, notificar };
  const contenido = {
    inicio: () => <Inicio datos={datos} ir={ir} />,
    "cobro-rapido": () => <CobroRapido {...comunes} datos={datos} />,
    "nuevo-pago": () => <PagoNuevo {...comunes} datos={datos} />,
    historial: () => <Historial {...comunes} pagos={pagos} personas={personas} filtrados={filtrados} filtros={filtros} setFiltros={setFiltros} servicios={servicios} cargando={cargando} esLocal={esLocal} />,
    informe: () => <InformeFinanciero cfg={cfg} notificar={notificar} filtrados={filtrados} filtros={filtros} setFiltros={setFiltros} servicios={servicios} />,
    "resumen-persona": () => <ResumenPersona cfg={cfg} datos={datos} notificar={notificar} />,
    liquidaciones: () => <VistaLiquidaciones {...comunes} personas={personas} liquidaciones={liquidaciones} servicios={servicios} pagos={pagos} tarifas={tarifas} />,
    tarifas: () => <VistaTarifas {...comunes} tarifas={tarifas} servicios={servicios} />,
    servicios: () => <VistaServicios {...comunes} servicios={servicios} />,
    personas: () => <VistaPersonas {...comunes} personas={personas} />,
    usuarios: () => <VistaUsuarios {...comunes} usuarios={usuarios} personas={personas} sesion={sesion} />,
    registro: () => <VistaRegistro cargarRegistro={cargarRegistro} />,
  };

  const inicial = String(sesion.nombre || "?").charAt(0).toUpperCase();

  return (
    <div className="admin">
      {!isMobile && (
        <aside className="sidebar no-print">
          <div className="sidebar-brand">
            <div className="sidebar-org">{cfg.orgNombre}</div>
            <div className="sidebar-title">Panel Administrador</div>
          </div>
          <nav aria-label="Secciones">
            {GRUPOS.map(([grupo, items]) => (
              <div key={grupo} className="nav-group">
                <div className="nav-group-label">{grupo}</div>
                {items.map(s => (
                  <button key={s.id} className="nav-item" onClick={() => ir(s.id)} aria-current={tab === s.id ? "page" : undefined} aria-label={nombreAccesible(s, datos)}>
                    <span className="nav-icon" aria-hidden="true"><s.Icono size={20} /></span>
                    <span>{s.label}</span>
                    {s.cuenta && <span className="nav-count" aria-hidden="true">{s.cuenta(datos)}</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-footer">
            {esLocal && <div className="local-badge u-m-0-0-12"><IcoLocal size={14} />Solo local (sin Google Sheets)</div>}
            <div className="user-chip">
              <div className="avatar" aria-hidden="true">{inicial}</div>
              <div className="grow">
                <div className="strong truncate">{sesion.nombre}</div>
                <div className="xsmall u-op-7">Administrador</div>
              </div>
            </div>
            <div className="sidebar-tools">
              <button className="btn btn-sm btn-on-dark" onClick={onRecargar} title="Actualizar datos" aria-label="Actualizar datos">{cargando ? <IcoEspera /> : <IcoRecargar />}</button>
              <button className="btn btn-sm btn-on-dark" onClick={onConfig} title="Configuración" aria-label="Configuración"><IcoConfig /></button>
              <button className="btn btn-sm btn-on-dark" onClick={onCambiarPassword} title="Cambiar contraseña" aria-label="Cambiar contraseña"><IcoLlave /></button>
            </div>
            <div className="u-mt-8"><SelectorTema tema={tema} onChange={setTema} sobreOscuro compacto /></div>
            <button className="btn btn-sm btn-on-dark btn-block u-mt-8" onClick={onLogout}>Salir</button>
          </div>
        </aside>
      )}

      <div className="admin-main">
        {isMobile && (
          <header className="topbar no-print">
            <div className="topbar-title">
              <div className="topbar-org truncate">{cfg.orgNombre}{esLocal ? " · Local" : ""}</div>
              <div className="topbar-section">Panel Administrador</div>
            </div>
            <button className="btn btn-icon" onClick={onRecargar} aria-label="Actualizar datos">{cargando ? <IcoEspera /> : <IcoRecargar />}</button>
          </header>
        )}

        <main className="admin-content">{contenido[tab]()}</main>
      </div>

      {isMobile && (
        <>
          <nav className="bottom-nav no-print" aria-label="Secciones principales">
            {NAV_MOVIL.map(id => {
              const s = SECCIONES.find(x => x.id === id);
              return (
                <button key={id} onClick={() => ir(id)} aria-current={tab === id ? "page" : undefined}>
                  <span className="nav-icon" aria-hidden="true"><s.Icono size={20} /></span>{s.corto}
                </button>
              );
            })}
            <button onClick={() => setMasAbierto(true)} aria-current={!NAV_MOVIL.includes(tab) ? "page" : undefined} aria-haspopup="dialog">
              <span className="nav-icon" aria-hidden="true"><IcoMenu size={20} /></span>Más
            </button>
          </nav>

          {masAbierto && (
            <>
              <div className="sheet-backdrop" onClick={() => setMasAbierto(false)} />
              <div className="sheet" role="dialog" aria-modal="true" aria-label="Más opciones">
                <div className="sheet-handle" />
                <div className="user-chip u-p-0-4">
                  <div className="avatar" aria-hidden="true">{inicial}</div>
                  <div className="grow">
                    <div className="strong truncate">{sesion.nombre}</div>
                    <div className="xsmall muted">Administrador</div>
                  </div>
                </div>
                {GRUPOS.map(([grupo, items]) => (
                  <div key={grupo}>
                    <div className="sheet-section">{grupo}</div>
                    <div className="sheet-grid">
                      {items.map(s => (
                        <button key={s.id} className="sheet-tile" onClick={() => ir(s.id)} aria-current={tab === s.id ? "page" : undefined}>
                          <span className="nav-icon" aria-hidden="true"><s.Icono size={20} /></span>
                          {s.label}{s.cuenta ? ` (${s.cuenta(datos)})` : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="sheet-section">Apariencia</div>
                <SelectorTema tema={tema} onChange={setTema} />
                <div className="sheet-section">Cuenta</div>
                <div className="sheet-list">
                  <button onClick={() => { setMasAbierto(false); onConfig(); }}><IcoConfig /> Configuración</button>
                  <button onClick={() => { setMasAbierto(false); onCambiarPassword(); }}><IcoLlave /> Cambiar contraseña</button>
                  <button onClick={onLogout} className="text-danger"><IcoSalir /> Cerrar sesión</button>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

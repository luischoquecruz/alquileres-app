import { useState, useEffect, useMemo } from "react";
import { useDatos } from "./hooks/useDatos.js";
import { Avisos } from "./ui.jsx";
import LoginModal from "./components/LoginModal.jsx";
import PanelConfig from "./components/PanelConfig.jsx";
import CambiarPassword from "./components/CambiarPassword.jsx";
import VistaPublica from "./views/VistaPublica.jsx";
import VistaInquilino from "./views/VistaInquilino.jsx";
import VistaAdmin from "./views/admin/VistaAdmin.jsx";

export default function App() {
  const store = useDatos();
  const { datos, sesion, acciones, tema, setTema, oscuro } = store;
  // Enlaces antiguos con #admin ya no dan acceso: solo abren el login
  const [loginOpen, setLoginOpen] = useState(() => window.location.hash === "#admin" && !sesion);
  const [showConfig, setShowConfig] = useState(false);
  const [cambiarVoluntario, setCambiarVoluntario] = useState(false);

  // El servidor bloquea toda acción mientras la contraseña sea temporal o la de fábrica,
  // así que el cambio es obligatorio (también si la página se recarga con esa sesión).
  const debeCambiar = !!sesion?.debeCambiarPassword;

  useEffect(() => {
    document.body.classList.toggle("dark", !!oscuro);
  }, [oscuro]);

  useEffect(() => {
    if (window.location.hash === "#admin") history.replaceState(null, "", window.location.pathname + window.location.search);
  }, []);

  const cfg = useMemo(() => {
    const c = datos.config;
    if (!oscuro) return c;
    return { ...c, colorPrimario: c.darkColorPrimario, colorAcento: c.darkColorAcento, colorFondo: c.darkColorFondo, colorFondoAlt: c.darkColorFondoAlt };
  }, [datos.config, oscuro]);

  useEffect(() => { document.title = datos.config.appTitulo; }, [datos.config.appTitulo]);

  // Los colores configurables se exponen como variables CSS para todo el sistema de diseño
  useEffect(() => {
    const root = document.documentElement.style;
    if (cfg.colorPrimario) root.setProperty("--primary", cfg.colorPrimario);
    if (cfg.colorAcento) root.setProperty("--accent", cfg.colorAcento);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", cfg.colorPrimario || "#065f46");
  }, [cfg.colorPrimario, cfg.colorAcento]);

  const handleLogin = async (usuario, password) => {
    const r = await store.login(usuario, password);
    if (r.ok) setLoginOpen(false);
    return r;
  };

  const cambiarPassword = async (actual, nueva) => !!(await acciones.cambiarPassword(actual, nueva));

  let vista;
  if (sesion?.rol === "admin" && !debeCambiar) {
    vista = (
      <VistaAdmin cfg={cfg} datos={datos} acciones={acciones} sesion={sesion} cargando={store.cargando} esLocal={store.esLocal}
        onRecargar={store.cargar} onLogout={store.logout} onConfig={() => setShowConfig(true)} onCambiarPassword={() => setCambiarVoluntario(true)}
        tema={tema} setTema={setTema} notificar={store.notificar} cargarRegistro={store.cargarRegistro || acciones.cargarRegistro} />
    );
  } else if (sesion?.rol === "inquilino" && !debeCambiar) {
    vista = <VistaInquilino cfg={cfg} sesion={sesion} datos={datos} onLogout={store.logout} onCambiarPassword={cambiarPassword} />;
  } else {
    vista = (
      <VistaPublica cfg={cfg} datos={datos} esLocal={store.esLocal} errorCarga={store.errorCarga} cargando={store.cargando}
        onLoginClick={() => setLoginOpen(true)} tema={tema} setTema={setTema}
        onSetUrl={store.setGasUrl} notificar={store.notificar} consultarDeuda={store.consultarDeuda} />
    );
  }

  return (
    <>
      {vista}
      {loginOpen && !sesion && (
        <LoginModal cfg={cfg} onLogin={handleLogin} onClose={() => setLoginOpen(false)} recuperacion={store.recuperacion} esLocal={store.esLocal} />
      )}
      {showConfig && sesion?.rol === "admin" && !debeCambiar && (
        <PanelConfig config={datos.config} gasUrl={store.gasUrl} onClose={() => setShowConfig(false)}
          onGuardar={async c => !!(await acciones.guardarConfig(c))} onCambiarUrl={store.setGasUrl} />
      )}
      {sesion && (debeCambiar || cambiarVoluntario) && (
        <CambiarPassword cfg={cfg} obligatorio={debeCambiar} onGuardar={cambiarPassword}
          onClose={() => setCambiarVoluntario(false)} onLogout={store.logout} />
      )}
      <Avisos avisos={store.avisos} />
    </>
  );
}

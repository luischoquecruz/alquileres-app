import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { crearApi, leerSesionGuardada, borrarSesion, guardarSesion } from "../api/client.js";
import { CONFIG_DEFAULT, GAS_URL_DEFAULT, SERVICIOS_POR_DEFECTO, limpiarConfig } from "../config.js";
import { vincularPagos } from "../lib/calculos.js";
import { local, KEYS } from "../lib/storage.js";

const VACIO = { config: CONFIG_DEFAULT, personas: [], servicios: SERVICIOS_POR_DEFECTO, tarifas: {}, liquidaciones: {}, pagos: [], usuarios: [] };

// La URL guardada por versiones anteriores ("alquileres_config".appsScriptUrl) se ignora a propósito:
// apuntaba a la implementación antigua de Apps Script, incompatible con este frontend.
const urlInicial = () => local.get(KEYS.gasUrl) ?? GAS_URL_DEFAULT;

const normalizar = data => {
  const personas = data.personas || [];
  return {
    config: limpiarConfig(data.config),
    personas,
    servicios: data.servicios?.length ? data.servicios : SERVICIOS_POR_DEFECTO,
    tarifas: data.tarifas || {},
    liquidaciones: data.liquidaciones || {},
    pagos: vincularPagos(data.pagos || [], personas),
    usuarios: data.usuarios || [],
  };
};

const reemplazar = (lista, obj) => {
  const i = lista.findIndex(x => String(x.id) === String(obj.id));
  return i >= 0 ? lista.map((x, j) => (j === i ? obj : x)) : [...lista, obj];
};
const quitar = (lista, id) => lista.filter(x => String(x.id) !== String(id));
const actualizarPago = (pagos, id, cambios) => pagos.map(p => (String(p.id) === String(id) ? { ...p, ...cambios } : p));

// Tema: "sistema" (sigue al dispositivo), "claro" u "oscuro". Migra el valor antiguo (bool en KEYS.darkMode).
const TEMAS = ["sistema", "claro", "oscuro"];
const temaInicial = () => {
  const t = local.get(KEYS.tema);
  if (TEMAS.includes(t)) return t;
  const viejo = local.get(KEYS.darkMode, local.get("alquileres_config")?.darkMode);
  return viejo === true ? "oscuro" : viejo === false ? "claro" : "sistema";
};
const consultaOscuro = () => {
  try { return window.matchMedia?.("(prefers-color-scheme: dark)") || null; } catch { return null; }
};

// Preferencia de tema por dispositivo. Devuelve `oscuro` (bool efectivo); App aplica la clase
// "dark" al body con ese valor (el hook no toca el DOM para mantenerse fácil de probar).
function useTema() {
  const [tema, setTemaState] = useState(temaInicial);
  const [sistemaOscuro, setSistemaOscuro] = useState(() => !!consultaOscuro()?.matches);
  useEffect(() => {
    const mq = consultaOscuro();
    if (!mq) return undefined;
    const alCambiar = e => setSistemaOscuro(e.matches);
    mq.addEventListener?.("change", alCambiar);
    return () => mq.removeEventListener?.("change", alCambiar);
  }, []);
  const setTema = useCallback(t => {
    if (!TEMAS.includes(t)) return;
    local.set(KEYS.tema, t);
    setTemaState(t);
  }, []);
  const oscuro = tema === "oscuro" || (tema === "sistema" && sistemaOscuro);
  return { tema, setTema, oscuro };
}

export function useDatos() {
  const { tema, setTema, oscuro } = useTema();
  const [gasUrl, setGasUrlState] = useState(urlInicial);
  const [sesion, setSesion] = useState(() => leerSesionGuardada()?.sesion || null);
  const [datos, setDatos] = useState(() => (sesion ? VACIO : normalizar({ ...VACIO, ...local.get(KEYS.cache, {}) })));
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState("");
  const [avisos, setAvisos] = useState([]);
  const sembrado = useRef(false);

  const notificar = useCallback((texto, tipo = "ok") => {
    const id = Date.now() + Math.random();
    setAvisos(a => [...a, { id, texto, tipo }]);
    setTimeout(() => setAvisos(a => a.filter(x => x.id !== id)), tipo === "error" ? 7000 : 3500);
  }, []);

  const api = useMemo(() => crearApi(gasUrl, {
    onSesionExpirada: () => { setSesion(null); notificar("Su sesión expiró. Inicie sesión nuevamente.", "error"); },
  }), [gasUrl, notificar]);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const j = await api.bootstrap();
      const nuevos = normalizar(j.data);
      setDatos(nuevos);
      setErrorCarga("");
      // Sesión guardada que el servidor ya no reconoce (expiró, o se cambió la contraseña en otro lado)
      if (!j.sesion && leerSesionGuardada()) { borrarSesion(); setSesion(null); }
      if (j.sesion) {
        // El servidor es la fuente de verdad de debeCambiarPassword (también al recargar la página)
        setSesion(j.sesion);
        const guardada = leerSesionGuardada();
        if (guardada) guardarSesion({ ...guardada, sesion: j.sesion });
      }
      if (!j.sesion) local.set(KEYS.cache, j.data); // solo se cachean datos públicos
      // Primera vez con hoja de servicios vacía: guarda los servicios por defecto
      if (j.sesion?.rol === "admin" && !j.data.servicios?.length && !sembrado.current) {
        sembrado.current = true;
        for (const [orden, s] of SERVICIOS_POR_DEFECTO.entries()) await api.call("upsertServicio", { servicio: { ...s, orden } });
      }
    } catch (e) {
      setErrorCarga(e.message);
    } finally {
      setCargando(false);
    }
  }, [api]);

  useEffect(() => { cargar(); }, [cargar]);

  // Aplica el cambio en pantalla de inmediato y lo envía al backend; si falla, avisa y recarga.
  const mutar = useCallback(async (action, payload, aplicar, mensajeOk) => {
    if (aplicar) setDatos(aplicar);
    try {
      const r = await api.call(action, payload);
      if (mensajeOk) notificar(mensajeOk);
      return r;
    } catch (e) {
      notificar(e.message, "error");
      cargar();
      return null;
    }
  }, [api, cargar, notificar]);

  const acciones = useMemo(() => ({
    guardarConfig: config => mutar("saveConfig", { config }, d => ({ ...d, config: limpiarConfig(config) }), "Configuración guardada"),
    guardarPersona: persona => mutar("upsertPersona", { persona }, d => ({ ...d, personas: reemplazar(d.personas, persona) })),
    eliminarPersona: id => mutar("deletePersona", { id }, d => ({ ...d, personas: quitar(d.personas, id) })),
    guardarServicio: servicio => mutar("upsertServicio", { servicio }, d => ({ ...d, servicios: reemplazar(d.servicios, servicio) })),
    eliminarServicio: id => mutar("deleteServicio", { id }, d => ({ ...d, servicios: quitar(d.servicios, id) })),
    guardarTarifa: (clave, datosTarifa) => mutar("setTarifa", { clave, datos: datosTarifa }, d => ({ ...d, tarifas: { ...d.tarifas, [clave]: datosTarifa } })),
    guardarLiquidacion: (clave, liq) => mutar("setLiquidacion", { clave, datos: liq }, d => ({ ...d, liquidaciones: { ...d.liquidaciones, [clave]: liq } })),
    registrarPago: async pago => {
      const r = await mutar("createPago", { pago });
      if (r) setDatos(d => ({ ...d, pagos: [...d.pagos, { ...pago.montos, ...pago, id: r.id ?? pago.id, creadoEn: r.creadoEn, estado: pago.estado || "Pagado" }] }));
      return r;
    },
    // Los pagos no se borran: se anulan (quedan en el historial con quién, cuándo y por qué) y se pueden restaurar.
    anularPago: async (id, motivo = "") => {
      const r = await mutar("anularPago", { id, motivo }, null, "Pago anulado");
      if (r) setDatos(d => ({ ...d, pagos: actualizarPago(d.pagos, id, r.pago || { estado: "Anulado" }) }));
      return r;
    },
    restaurarPago: async id => {
      const r = await mutar("restaurarPago", { id }, null, "Pago restaurado");
      if (r) setDatos(d => ({ ...d, pagos: actualizarPago(d.pagos, id, r.pago || { estado: "Pagado", anuladoPor: "", anuladoEn: "", motivoAnulacion: "" }) }));
      return r;
    },
    guardarUsuario: usuario => {
      const { password: _p, ...visible } = usuario;
      return mutar("upsertUsuario", { usuario }, d => ({ ...d, usuarios: reemplazar(d.usuarios, visible) }), "Usuario guardado");
    },
    eliminarUsuario: id => mutar("deleteUsuario", { id }, d => ({ ...d, usuarios: quitar(d.usuarios, id) }), "Usuario eliminado"),
    asignarPin: (personaId, pin) => mutar("setPin", { personaId, pin },
      d => ({ ...d, personas: d.personas.map(p => (String(p.id) === String(personaId) ? { ...p, tienePin: !!pin } : p)) }),
      pin ? "PIN asignado" : "PIN eliminado"),
    // Al cambiarla se actualiza la sesión guardada (ya no debe cambiarla) y se recargan los datos:
    // con debeCambiarPassword el servidor solo entregaba datos públicos.
    cambiarPassword: async (actual, nueva) => {
      const r = await mutar("changePassword", { actual, nueva }, null, "Contraseña actualizada");
      if (r) {
        const guardada = leerSesionGuardada();
        const nuevaSesion = { ...(guardada?.sesion || {}), ...(r.sesion || {}), debeCambiarPassword: false };
        if (guardada) guardarSesion({ ...guardada, sesion: nuevaSesion });
        setSesion(nuevaSesion);
        await cargar();
      }
      return r;
    },
  }), [mutar, cargar]);

  // Recuperación de contraseña: no requiere sesión. Los errores se devuelven para mostrarlos en el formulario.
  const recuperacion = useMemo(() => ({
    solicitar: async usuario => {
      try {
        const j = await api.call("solicitarRecuperacion", { usuario });
        return { ok: true, mensaje: j.mensaje, codigoLocal: j.codigoLocal };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },
    confirmar: async (usuario, codigo, nueva) => {
      try {
        await api.call("confirmarRecuperacion", { usuario, codigo, nueva });
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },
  }), [api]);

  // Registro de cambios (solo admin). Devuelve el error para mostrarlo en la pantalla.
  const cargarRegistro = useCallback(async (limite = 200) => {
    try {
      const j = await api.call("getRegistro", { limite });
      return { ok: true, registro: j.registro || [] };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }, [api]);

  // Consulta pública de deuda de una persona (con PIN si config.consultaConPin).
  const consultarDeuda = useCallback(async (personaId, pin) => {
    try {
      const j = await api.call("consultarDeuda", { personaId, pin });
      const personas = datos.personas;
      return { ok: true, pagos: vincularPagos(j.pagos || [], personas) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }, [api, datos.personas]);

  const login = useCallback(async (usuario, password) => {
    try {
      const j = await api.login(usuario, password);
      setSesion(j.sesion);
      await cargar();
      return { ok: true, sesion: j.sesion, debeCambiarPassword: j.debeCambiarPassword };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }, [api, cargar]);

  const logout = useCallback(async () => {
    await api.logout();
    setSesion(null);
    setDatos(d => ({ ...VACIO, config: d.config }));
    cargar();
  }, [api, cargar]);

  const setGasUrl = useCallback(url => {
    local.set(KEYS.gasUrl, url.trim());
    borrarSesion();
    setSesion(null);
    setGasUrlState(url.trim());
  }, []);

  return {
    datos, cargando, errorCarga, cargar, sesion, login, logout, acciones, avisos, notificar, gasUrl, setGasUrl, esLocal: api.esLocal,
    recuperacion, consultarDeuda, cargarRegistro, tema, setTema, oscuro,
  };
}

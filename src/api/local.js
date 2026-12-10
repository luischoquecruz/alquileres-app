// Backend en el navegador para el modo "solo local" (sin URL de Apps Script).
// Implementa las mismas acciones y reglas que Code.gs sobre un objeto en localStorage.
import { local, KEYS } from "../lib/storage.js";
import { SERVICIOS_POR_DEFECTO } from "../config.js";

const PASSWORD_DEFECTO = "admin123";
const MAX_INTENTOS = 5;
const BLOQUEO_MS = 15 * 60 * 1000;
const CODIGO_MS = 15 * 60 * 1000;
const MAX_SOLICITUDES_HORA = 3;
const VENTANA_DUPLICADO_MS = 120 * 1000;
const CAMPOS_PAGO_PUBLICOS = ["id", "personaId", "inquilino", "periodoMes", "periodoAnio", "estado", "total"];
const MENSAJE_RECUPERACION = "Si el usuario existe y tiene un email registrado, le enviamos un código de 6 dígitos válido por 15 minutos.";

const sha256 = async txt => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
};
const hashPassword = async (pw, salt = crypto.randomUUID().replace(/-/g, "")) => `sha256$1$${salt}$${await sha256(salt + ":" + pw)}`;
const esHash = s => String(s || "").startsWith("sha256$");
const verificarPassword = async (pw, guardada) => {
  if (!guardada) return false;
  if (!esHash(guardada)) return String(pw) === String(guardada);
  return (await hashPassword(String(pw), guardada.split("$")[2])) === guardada;
};
const esVerdadero = v => v === true || String(v).toUpperCase() === "TRUE";
const soloCampos = (obj, campos) => Object.fromEntries(campos.filter(c => obj[c] !== undefined).map(c => [c, obj[c]]));
const sinPin = ({ pin, ...p }) => ({ ...p, tienePin: !!pin });

// Importa los datos que guardaban versiones anteriores de la app en claves sueltas.
const migrarClavesAntiguas = () => ({
  config: local.get("alquileres_config"),
  personas: local.get("alquileres_personas_local", []),
  servicios: local.get("alquileres_servicios_local", null) || SERVICIOS_POR_DEFECTO,
  tarifas: local.get("alquileres_tarifas_local", {}),
  liquidaciones: local.get("alquileres_liquidacion_local", {}),
  pagos: local.get("alquileres_pagos_local", []),
  usuarios: local.get("alquileres_usuarios_local", []),
});

const error = (msg, code) => ({ ok: false, error: msg, code });

export function crearBackendLocal() {
  const leer = () => local.get(KEYS.dbLocal) || migrarClavesAntiguas();
  const guardar = db => local.set(KEYS.dbLocal, db);
  const leerMapa = clave => { try { return new Map(JSON.parse(sessionStorage.getItem(clave) || "[]")); } catch { return new Map(); } };
  const sesiones = leerMapa("alquileres_local_tokens");
  const persistirSesiones = () => { try { sessionStorage.setItem("alquileres_local_tokens", JSON.stringify([...sesiones])); } catch { /* sin almacenamiento */ } };
  // Equivalente a CacheService: intentos fallidos, códigos de recuperación (solo en memoria)
  const cache = new Map();
  const cacheGet = k => { const e = cache.get(k); if (!e) return null; if (e.hasta < Date.now()) { cache.delete(k); return null; } return e.v; };
  const cachePut = (k, v, ms) => cache.set(k, { v, hasta: Date.now() + ms });

  const upsert = (lista, obj) => {
    const i = lista.findIndex(x => String(x.id) === String(obj.id));
    if (i >= 0) lista[i] = obj; else lista.push(obj);
  };
  const quitar = (lista, id) => lista.filter(x => String(x.id) !== String(id));
  const buscarUsuario = (db, usuario) => {
    const q = String(usuario || "").trim().toLowerCase();
    return q ? db.usuarios.find(x => String(x.email || "").trim().toLowerCase() === q || String(x.nombre || "").trim().toLowerCase() === q) : null;
  };
  const sesionDe = (u, debeCambiar) => ({
    id: u.id, nombre: u.nombre, email: u.email, rol: u.rol === "admin" ? "admin" : "inquilino",
    personaId: u.personaId || null, debeCambiarPassword: !!debeCambiar,
  });
  const actualizarSesionesDe = (idUsuario, cambios) => {
    for (const [t, s] of sesiones) if (String(s.id) === String(idUsuario)) sesiones.set(t, { ...s, ...cambios });
    persistirSesiones();
  };

  const handle = async body => {
    const db = leer();
    db.usuarios = db.usuarios || [];
    db.pagos = db.pagos || [];
    db.personas = db.personas || [];
    const ses = body.token ? sesiones.get(body.token) || null : null;
    const { action } = body;
    const conPin = !!db.config?.consultaConPin;

    if (action === "bootstrap") {
      const rol = ses && !ses.debeCambiarPassword ? ses.rol : null;
      const data = { config: db.config, servicios: db.servicios, tarifas: db.tarifas, liquidaciones: db.liquidaciones };
      if (rol === "admin") {
        data.personas = db.personas.map(sinPin);
        data.pagos = db.pagos;
        data.usuarios = db.usuarios.map(({ password: _p, ...u }) => u);
      } else {
        data.personas = db.personas.map(p => { const { pin: _pin, telefono: _t, email: _e, notas: _n, ...r } = p; return r; });
        const publicos = db.pagos.map(p => soloCampos(p, CAMPOS_PAGO_PUBLICOS));
        if (rol === "inquilino") {
          const propios = db.pagos.filter(p => String(p.personaId) === String(ses.personaId));
          const ids = new Set(propios.map(p => String(p.id)));
          data.pagos = conPin ? propios : publicos.filter(p => !ids.has(String(p.id))).concat(propios);
        } else {
          data.pagos = conPin ? [] : publicos;
        }
      }
      return { ok: true, sesion: ses, data };
    }

    if (action === "login") {
      if (db.usuarios.length === 0) {
        db.usuarios.push({ id: 1, nombre: "Administrador", email: "admin", password: await hashPassword(PASSWORD_DEFECTO), rol: "admin", personaId: null, debeCambiar: true });
      }
      const usuario = String(body.usuario || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!usuario || !password) return error("Ingrese usuario y contraseña", "AUTH");
      const claveIntentos = "fail_" + usuario;
      const intentos = Number(cacheGet(claveIntentos)) || 0;
      if (intentos >= MAX_INTENTOS) return error("Demasiados intentos. Espere 15 minutos o use \"¿Olvidó su contraseña?\".", "BLOQUEADO");
      const u = buscarUsuario(db, usuario);
      if (!u || !(await verificarPassword(password, u.password))) {
        cachePut(claveIntentos, intentos + 1, BLOQUEO_MS);
        return error("Credenciales incorrectas", "AUTH");
      }
      cache.delete(claveIntentos);
      const eraTextoPlano = !esHash(u.password);
      if (eraTextoPlano) { u.password = await hashPassword(password); u.debeCambiar = true; }
      const debeCambiar = password === PASSWORD_DEFECTO || eraTextoPlano || esVerdadero(u.debeCambiar);
      guardar(db);
      const sesion = sesionDe(u, debeCambiar);
      const token = crypto.randomUUID();
      sesiones.set(token, sesion);
      persistirSesiones();
      return { ok: true, token, sesion, debeCambiarPassword: debeCambiar };
    }

    if (action === "logout") { sesiones.delete(body.token); persistirSesiones(); return { ok: true }; }

    if (action === "solicitarRecuperacion") {
      const usuario = String(body.usuario || "").trim().toLowerCase();
      const respuesta = { ok: true, mensaje: MENSAJE_RECUPERACION };
      if (!usuario) return respuesta;
      const claveSol = "recsol_" + usuario;
      const solicitudes = Number(cacheGet(claveSol)) || 0;
      if (solicitudes >= MAX_SOLICITUDES_HORA) return respuesta;
      cachePut(claveSol, solicitudes + 1, 60 * 60 * 1000);
      const u = buscarUsuario(db, usuario);
      if (!u) return respuesta;
      const codigo = String(Math.floor(100000 + Math.random() * 900000));
      cachePut("rec_" + u.id, { hash: await sha256(u.id + ":" + codigo), intentos: 0 }, CODIGO_MS);
      // Sin servidor de correo en modo local: el código se devuelve para mostrarlo en pantalla.
      return { ...respuesta, codigoLocal: codigo };
    }

    if (action === "confirmarRecuperacion") {
      const invalido = error("Código inválido o expirado", "CODIGO");
      const u = buscarUsuario(db, body.usuario);
      if (!u) return invalido;
      const rec = cacheGet("rec_" + u.id);
      if (!rec) return invalido;
      if (rec.hash !== await sha256(u.id + ":" + String(body.codigo || "").trim())) {
        rec.intentos += 1;
        if (rec.intentos >= MAX_INTENTOS) cache.delete("rec_" + u.id);
        return invalido;
      }
      const nueva = String(body.nueva || "");
      if (nueva.length < 6) return error("La nueva contraseña debe tener al menos 6 caracteres", "VALIDACION");
      if (nueva === PASSWORD_DEFECTO) return error("Elija una contraseña distinta a la contraseña por defecto", "VALIDACION");
      u.password = await hashPassword(nueva);
      u.debeCambiar = false;
      guardar(db);
      cache.delete("rec_" + u.id);
      cache.delete("fail_" + String(u.email || "").trim().toLowerCase());
      cache.delete("fail_" + String(u.nombre || "").trim().toLowerCase());
      actualizarSesionesDe(u.id, { debeCambiarPassword: false });
      return { ok: true };
    }

    if (action === "consultarDeuda") {
      const persona = db.personas.find(p => String(p.id) === String(body.personaId));
      if (!persona) return error("Persona no encontrada", "VALIDACION");
      if (conPin) {
        const clave = "failpin_" + persona.id;
        const intentos = Number(cacheGet(clave)) || 0;
        if (intentos >= MAX_INTENTOS) return error("Demasiados intentos. Espere 15 minutos.", "BLOQUEADO");
        if (!persona.pin || !(await verificarPassword(String(body.pin || ""), persona.pin))) {
          cachePut(clave, intentos + 1, BLOQUEO_MS);
          return error("PIN incorrecto", "PIN");
        }
        cache.delete(clave);
      }
      const pagos = db.pagos.filter(p => String(p.personaId) === String(persona.id)).map(p => soloCampos(p, CAMPOS_PAGO_PUBLICOS));
      return { ok: true, pagos };
    }

    if (!ses) return error("Sesión expirada. Inicie sesión nuevamente.", "SESION");

    if (action === "changePassword") {
      const u = db.usuarios.find(x => String(x.id) === String(ses.id));
      if (!u) return error("Usuario no encontrado", "AUTH");
      if (String(body.nueva || "").length < 6) return error("La nueva contraseña debe tener al menos 6 caracteres", "VALIDACION");
      if (String(body.nueva) === PASSWORD_DEFECTO) return error("Elija una contraseña distinta a la contraseña por defecto", "VALIDACION");
      if (!(await verificarPassword(String(body.actual || ""), u.password))) return error("La contraseña actual no es correcta", "AUTH");
      u.password = await hashPassword(body.nueva);
      u.debeCambiar = false;
      guardar(db);
      actualizarSesionesDe(u.id, { debeCambiarPassword: false });
      return { ok: true, sesion: sesiones.get(body.token) };
    }

    if (ses.rol !== "admin") return error("Permiso denegado", "PERMISO");
    if (ses.debeCambiarPassword) return error("Debe cambiar su contraseña antes de continuar", "CAMBIAR_PASSWORD");

    switch (action) {
      case "saveConfig": db.config = body.config; break;
      case "createPago": {
        const p = body.pago || {};
        if (!p.personaId || !p.periodoMes || !p.periodoAnio) return error("Pago incompleto", "VALIDACION");
        if (!(Number(p.total) > 0)) return error("El total debe ser mayor a cero", "VALIDACION");
        const ahora = Date.now();
        const dup = db.pagos.some(x => String(x.personaId) === String(p.personaId) && x.periodoMes === p.periodoMes &&
          String(x.periodoAnio) === String(p.periodoAnio) && Number(x.total) === Number(p.total) &&
          ahora - new Date(x.creadoEn).getTime() < VENTANA_DUPLICADO_MS);
        if (dup) return error("Ese pago ya se registró hace un momento", "DUPLICADO");
        const ultimo = db.pagos.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0);
        const nuevo = { ...p.montos, ...p, id: Math.max(ahora, ultimo + 1), creadoEn: new Date(ahora).toISOString(), estado: p.estado || "Pagado" };
        db.pagos.push(nuevo);
        guardar(db);
        return { ok: true, id: nuevo.id, creadoEn: nuevo.creadoEn };
      }
      case "deletePago": db.pagos = quitar(db.pagos, body.id); break;
      case "upsertPersona": {
        const anterior = db.personas.find(x => String(x.id) === String(body.persona?.id));
        const { pin: _pin, tienePin: _t, ...persona } = body.persona || {};
        upsert(db.personas, { ...persona, ...(anterior?.pin ? { pin: anterior.pin } : {}) });
        break;
      }
      case "deletePersona": db.personas = quitar(db.personas, body.id); break;
      case "setPin": {
        const persona = db.personas.find(x => String(x.id) === String(body.personaId));
        if (!persona) return error("Persona no encontrada", "VALIDACION");
        const pin = body.pin == null ? "" : String(body.pin).trim();
        if (pin && !/^\d{4,8}$/.test(pin)) return error("El PIN debe tener entre 4 y 8 dígitos", "VALIDACION");
        if (pin) persona.pin = await hashPassword(pin); else delete persona.pin;
        break;
      }
      case "upsertServicio": upsert(db.servicios, body.servicio); break;
      case "deleteServicio": db.servicios = quitar(db.servicios, body.id); break;
      case "setTarifa": if (body.datos == null) delete db.tarifas[body.clave]; else db.tarifas[body.clave] = body.datos; break;
      case "setLiquidacion": if (body.datos == null) delete db.liquidaciones[body.clave]; else db.liquidaciones[body.clave] = body.datos; break;
      case "upsertUsuario": {
        const u = body.usuario || {};
        if (!String(u.nombre || "").trim() || !String(u.email || "").trim()) return error("Nombre y usuario son obligatorios", "VALIDACION");
        const existente = db.usuarios.find(x => String(x.id) === String(u.id));
        if (db.usuarios.some(x => String(x.id) !== String(u.id) && String(x.email).toLowerCase() === String(u.email).trim().toLowerCase())) {
          return error("Ya existe un usuario con ese email/usuario", "VALIDACION");
        }
        if (!u.password && !existente) return error("La contraseña es obligatoria", "VALIDACION");
        if (u.password && String(u.password).length < 6) return error("La contraseña debe tener al menos 6 caracteres", "VALIDACION");
        if (u.password && String(u.password) === PASSWORD_DEFECTO) return error("Elija una contraseña distinta a la contraseña por defecto", "VALIDACION");
        if (existente?.rol === "admin" && u.rol !== "admin" && db.usuarios.filter(x => x.rol === "admin").length <= 1) {
          return error("Debe quedar al menos un administrador", "VALIDACION");
        }
        const propio = String(u.id) === String(ses.id);
        const password = u.password ? await hashPassword(u.password) : existente.password;
        // Contraseña puesta por el admin a otra persona = temporal: se pide cambiarla al entrar
        const debeCambiar = u.password ? !propio : !!existente?.debeCambiar;
        upsert(db.usuarios, {
          id: u.id, nombre: String(u.nombre).trim(), email: String(u.email).trim(), password,
          rol: u.rol === "admin" ? "admin" : "inquilino", personaId: u.personaId || null, debeCambiar,
        });
        break;
      }
      case "deleteUsuario": {
        if (String(body.id) === String(ses.id)) return error("No puede eliminar su propio usuario", "VALIDACION");
        const u = db.usuarios.find(x => String(x.id) === String(body.id));
        if (u?.rol === "admin" && db.usuarios.filter(x => x.rol === "admin").length <= 1) return error("Debe quedar al menos un administrador", "VALIDACION");
        db.usuarios = quitar(db.usuarios, body.id);
        break;
      }
      default: return error("Acción desconocida: " + action, "ERROR");
    }
    guardar(db);
    return { ok: true };
  };

  return { handle };
}

import { useState } from "react";
import { Modal, Field, Mensaje } from "../ui.jsx";

// Tres pantallas: "login", "solicitar" (pide el código) y "confirmar" (código + nueva contraseña).
// Los mensajes de recuperación son genéricos: no revelan si un usuario existe.
export default function LoginModal({ onLogin, onClose, recuperacion, esLocal }) {
  const [paso, setPaso] = useState("login");
  const [usuario, setUsuario] = useState("");
  const [password, setPassword] = useState("");
  const [verPass, setVerPass] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [enviando, setEnviando] = useState(false);

  const ir = p => { setPaso(p); setError(""); setInfo(""); };

  const enviarLogin = async e => {
    e.preventDefault();
    if (enviando) return;
    setError("");
    setEnviando(true);
    const r = await onLogin(usuario, password);
    setEnviando(false);
    if (!r.ok) setError(r.error);
  };

  const solicitar = async e => {
    e.preventDefault();
    if (enviando || !usuario.trim()) return;
    setError("");
    setEnviando(true);
    const r = await recuperacion.solicitar(usuario.trim());
    setEnviando(false);
    if (!r.ok) return setError(r.error || "No se pudo enviar el código. Intente de nuevo.");
    setPaso("confirmar");
    setError("");
    setInfo(r.codigoLocal
      ? `Modo local (sin email): su código es ${r.codigoLocal}`
      : r.mensaje || "Si el usuario existe y tiene un email registrado, le enviamos un código de 6 dígitos. Revise su correo (también la carpeta de spam).");
  };

  const confirmar = async e => {
    e.preventDefault();
    if (enviando) return;
    if (!/^\d{6}$/.test(codigo.trim())) return setError("El código tiene 6 dígitos");
    if (nueva.length < 6) return setError("La nueva contraseña debe tener al menos 6 caracteres");
    if (nueva !== repetir) return setError("Las contraseñas no coinciden");
    setError("");
    setEnviando(true);
    const r = await recuperacion.confirmar(usuario.trim(), codigo.trim(), nueva);
    setEnviando(false);
    if (!r.ok) return setError(r.error || "Código inválido o expirado");
    setPassword("");
    setCodigo(""); setNueva(""); setRepetir("");
    ir("login");
    setInfo("Contraseña actualizada. Ya puede ingresar con la nueva contraseña.");
  };

  return (
    <Modal onClose={onClose}>
      {paso === "login" && (
        <form onSubmit={enviarLogin} className="modal-body stack">
          <div>
            <div style={{ fontSize: 34, textAlign: "center" }} aria-hidden="true">🔐</div>
            <h2 className="modal-title">Iniciar sesión</h2>
            <p className="small muted" style={{ textAlign: "center" }}>Ingrese con su usuario y contraseña</p>
          </div>
          <Mensaje tipo="ok">{info}</Mensaje>
          <Mensaje tipo="error">{error}</Mensaje>
          <Field label="Usuario / Email">
            <input className="input" autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} value={usuario} onChange={e => setUsuario(e.target.value)} />
          </Field>
          <Field as="div" label="Contraseña">
            <div className="input-group">
              <input className="input" type={verPass ? "text" : "password"} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••" aria-label="Contraseña" />
              <button type="button" className="addon" style={{ cursor: "pointer" }} onClick={() => setVerPass(v => !v)} aria-label={verPass ? "Ocultar contraseña" : "Mostrar contraseña"}>{verPass ? "🙈" : "👁️"}</button>
            </div>
          </Field>
          {recuperacion && (
            <div style={{ textAlign: "right", marginTop: -8 }}>
              <button type="button" className="link-btn" onClick={() => ir("solicitar")}>¿Olvidó su contraseña?</button>
            </div>
          )}
          <div className="stack-sm">
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={enviando || !usuario || !password}>
              {enviando ? "Verificando…" : "Ingresar"}
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={onClose}>Cancelar</button>
          </div>
        </form>
      )}

      {paso === "solicitar" && (
        <form onSubmit={solicitar} className="modal-body stack">
          <div>
            <div style={{ fontSize: 34, textAlign: "center" }} aria-hidden="true">✉️</div>
            <h2 className="modal-title">Recuperar contraseña</h2>
            <p className="small muted" style={{ textAlign: "center" }}>
              {esLocal ? "Modo local: el código se mostrará en pantalla." : "Le enviaremos un código de 6 dígitos al email registrado en su usuario."}
            </p>
          </div>
          <Mensaje tipo="error">{error}</Mensaje>
          <Field label="Usuario / Email">
            <input className="input" autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} value={usuario} onChange={e => setUsuario(e.target.value)} />
          </Field>
          <p className="xsmall muted">
            ¿Su usuario no tiene email? Pida al administrador una contraseña temporal; al ingresar con ella se le pedirá cambiarla.
          </p>
          <div className="stack-sm">
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={enviando || !usuario.trim()}>
              {enviando ? "Enviando…" : "Enviar código"}
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => ir("login")}>Volver</button>
          </div>
        </form>
      )}

      {paso === "confirmar" && (
        <form onSubmit={confirmar} className="modal-body stack">
          <div>
            <div style={{ fontSize: 34, textAlign: "center" }} aria-hidden="true">🔑</div>
            <h2 className="modal-title">Nueva contraseña</h2>
          </div>
          <Mensaje tipo="ok">{info}</Mensaje>
          <Mensaje tipo="error">{error}</Mensaje>
          <Field label="Código de 6 dígitos" hint="Vence en 15 minutos">
            <input className="input input-num" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label="Nueva contraseña" hint="Mínimo 6 caracteres">
            <input className="input" type="password" autoComplete="new-password" value={nueva} onChange={e => setNueva(e.target.value)} />
          </Field>
          <Field label="Repetir nueva contraseña">
            <input className="input" type="password" autoComplete="new-password" value={repetir} onChange={e => setRepetir(e.target.value)} />
          </Field>
          <div className="stack-sm">
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={enviando}>
              {enviando ? "Guardando…" : "Cambiar contraseña"}
            </button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => ir("solicitar")}>Pedir otro código</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

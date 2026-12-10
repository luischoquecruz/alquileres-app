import { useState } from "react";
import { Modal, Field, Mensaje } from "../ui.jsx";
import { IcoLlave } from "../iconos.jsx";

// `obligatorio`: la contraseña es temporal o la de fábrica; el servidor no permite nada más
// hasta cambiarla, así que no se puede cerrar (solo cerrar sesión).
export default function CambiarPassword({ obligatorio, onGuardar, onClose, onLogout }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  const enviar = async e => {
    e.preventDefault();
    if (!actual) return setError("Ingrese su contraseña actual");
    if (nueva.length < 6) return setError("La nueva contraseña debe tener al menos 6 caracteres");
    if (nueva !== repetir) return setError("Las contraseñas no coinciden");
    if (nueva === actual) return setError("La nueva contraseña debe ser distinta de la actual");
    setError("");
    setEnviando(true);
    const ok = await onGuardar(actual, nueva);
    setEnviando(false);
    if (ok) onClose();
  };

  return (
    <Modal onClose={obligatorio ? undefined : onClose}>
      <form onSubmit={enviar} className="modal-body stack">
        <div>
          <div className="modal-icono"><IcoLlave size={28} /></div>
          <h2 className="modal-title">Cambiar contraseña</h2>
        </div>
        {obligatorio && (
          <Mensaje tipo="warn">Está usando una contraseña temporal o la contraseña por defecto. Cámbiela para continuar.</Mensaje>
        )}
        <Mensaje tipo="error">{error}</Mensaje>
        <Field label={obligatorio ? "Contraseña actual (la temporal)" : "Contraseña actual"}>
          <input className="input" type="password" autoComplete="current-password" autoFocus value={actual} onChange={e => setActual(e.target.value)} />
        </Field>
        <Field label="Nueva contraseña" hint="Mínimo 6 caracteres">
          <input className="input" type="password" autoComplete="new-password" value={nueva} onChange={e => setNueva(e.target.value)} />
        </Field>
        <Field label="Repetir nueva contraseña">
          <input className="input" type="password" autoComplete="new-password" value={repetir} onChange={e => setRepetir(e.target.value)} />
        </Field>
        <div className="form-grid-2">
          {obligatorio
            ? <button type="button" className="btn btn-secondary" onClick={onLogout}>Cerrar sesión</button>
            : <button type="button" className="btn btn-secondary" onClick={onClose}>Cancelar</button>}
          <button type="submit" className="btn btn-primary" disabled={enviando}>{enviando ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </Modal>
  );
}

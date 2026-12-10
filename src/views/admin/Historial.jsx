import { useState } from "react";
import { fmtMoney, fmtDate, today } from "../../lib/format.js";
import { BotonWhatsApp, Modal, PageHeader, Vacio } from "../../ui.jsx";
import { aCSV, descargarArchivo } from "../../lib/exportar.js";
import { compartirWhatsApp, textoPagos, textoRecibo } from "../../lib/whatsapp.js";
import { imprimirRecibo, imprimirPagos } from "../../print/reportes.js";
import FiltrosPagos from "./FiltrosPagos.jsx";
import { IcoAnular, IcoBuscar, IcoDescargar, IcoEspera, IcoImprimir, IcoRecibo, IcoRestaurar } from "../../iconos.jsx";

const esAnulado = p => p.estado === "Anulado";
const fmtFechaHora = iso => {
  const d = new Date(iso);
  return isNaN(d) ? String(iso || "") : d.toLocaleString("es-BO", { dateStyle: "short", timeStyle: "short" });
};

// Columnas del CSV del historial (lo filtrado)
const columnasCSV = servicios => [
  { titulo: "Fecha", valor: p => p.fecha },
  { titulo: "Inquilino", valor: p => p.inquilino },
  { titulo: "Período", valor: p => `${p.periodoMes} ${p.periodoAnio}` },
  { titulo: "Método", valor: p => p.metodo },
  { titulo: "Estado", valor: p => p.estado || "Pagado" },
  ...servicios.map(sv => ({ titulo: sv.label, valor: p => Number(p.montos?.[sv.id] ?? p[sv.id]) || 0 })),
  { titulo: "Total", valor: p => Number(p.total) || 0 },
  { titulo: "Notas", valor: p => p.notas || "" },
  { titulo: "Anulado por", valor: p => p.anuladoPor || "" },
  { titulo: "Anulado en", valor: p => p.anuladoEn || "" },
  { titulo: "Motivo de anulación", valor: p => p.motivoAnulacion || "" },
];

// Diálogo para anular un pago con motivo opcional
function DialogoAnular({ pago, onCancelar, onConfirmar }) {
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const confirmar = async e => {
    e.preventDefault();
    setEnviando(true);
    await onConfirmar(motivo.trim());
    setEnviando(false);
  };
  return (
    <Modal ancho={440} onClose={enviando ? undefined : onCancelar}>
      <form onSubmit={confirmar} className="modal-body stack">
        <h2 className="modal-title">Anular pago</h2>
        <p className="small u-m-0">
          Pago de <b>{pago.inquilino}</b> — {pago.periodoMes} {pago.periodoAnio}, <b>Bs.- {fmtMoney(pago.total)}</b>.
          Quedará en el historial como anulado y se puede restaurar.
        </p>
        <label className="stack-sm">
          <span className="label">Motivo (opcional)</span>
          <textarea className="input" rows={3} maxLength={200} value={motivo} onChange={e => setMotivo(e.target.value)}
            placeholder="Ej.: registrado por error" autoFocus />
        </label>
        <div className="row u-jc-end u-gap-8">
          <button type="button" className="btn btn-secondary" onClick={onCancelar} disabled={enviando}>Cancelar</button>
          <button type="submit" className="btn btn-danger" disabled={enviando}>{enviando ? "Anulando…" : "Anular pago"}</button>
        </div>
      </form>
    </Modal>
  );
}

export default function Historial({ cfg, pagos, personas = [], filtrados, filtros, setFiltros, servicios, acciones, cargando, esLocal, notificar }) {
  const [anulando, setAnulando] = useState(null);
  const soloAnulados = filtros.estado === "Anulado";
  // El total suma solo pagos vigentes; con el filtro "Anulado" muestra el total anulado
  const total = filtrados.filter(p => soloAnulados || !esAnulado(p)).reduce((s, i) => s + Number(i.total || 0), 0);
  const ordenados = [...filtrados].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || Number(b.id) - Number(a.id));
  const bloqueada = () => notificar("El navegador bloqueó la ventana de impresión. Permita ventanas emergentes.", "error");

  const telefonoDe = pago => personas.find(p => String(p.id) === String(pago.personaId))?.telefono;
  const enviarRecibo = pago => compartirWhatsApp({ texto: textoRecibo({ cfg, pago, servicios }), telefono: telefonoDe(pago), codigoPais: cfg.codigoPais });
  const compartirFiltrados = () => compartirWhatsApp({ texto: textoPagos({ cfg, pagos: ordenados, total, desde: filtros.desde, hasta: filtros.hasta }), codigoPais: cfg.codigoPais });

  const anular = async motivo => {
    await acciones.anularPago(anulando.id, motivo);
    setAnulando(null);
  };
  const restaurar = s => acciones.restaurarPago(s.id);
  const exportarCSV = () => {
    descargarArchivo(`pagos_${filtros.desde || "inicio"}_a_${filtros.hasta || today()}.csv`, aCSV(ordenados, columnasCSV(servicios)));
  };

  return (
    <div>
      <PageHeader title="Historial de pagos" sub={`${pagos.length} registro(s) en total${esLocal ? " · modo local" : ""}`}>
        <button className="btn btn-secondary" onClick={() => imprimirPagos({ cfg, pagos: ordenados, total }) || bloqueada()} disabled={!filtrados.length}>
          <IcoImprimir />Imprimir filtrados
        </button>
        <button className="btn btn-secondary" onClick={exportarCSV} disabled={!filtrados.length} title="Descargar lo filtrado como CSV (Excel)">
          <IcoDescargar />Exportar CSV
        </button>
        {filtrados.length > 0 && <BotonWhatsApp onCompartir={compartirFiltrados} notificar={notificar} title="Compartir el listado filtrado por WhatsApp">Compartir</BotonWhatsApp>}
      </PageHeader>

      <FiltrosPagos filtros={filtros} setFiltros={setFiltros} metodos={cfg.metodosPago} />

      {filtrados.length > 0 && (
        <div className="row-between small secondary u-m-0-4-10">
          <span>{filtrados.length} pago(s) en el filtro</span>
          <span>{soloAnulados ? "Total anulado" : "Total"} <strong className={`num ${soloAnulados ? "text-danger" : "text-ok"}`}>Bs.- {fmtMoney(total)}</strong></span>
        </div>
      )}

      {cargando && pagos.length === 0 ? <Vacio icon={<IcoEspera size={28} />}>Cargando…</Vacio>
        : pagos.length === 0 ? <Vacio icon={<IcoRecibo size={28} />}>Sin registros de pago</Vacio>
        : filtrados.length === 0 ? <Vacio icon={<IcoBuscar size={28} />}>Sin pagos con estos filtros. Pruebe ampliar el rango de fechas.</Vacio>
        : (
          <div className="list">
            {ordenados.map(s => {
              const anulado = esAnulado(s);
              return (
              <article key={s.id} className={`card list-item${anulado ? " es-anulado" : ""}`}>
                <div className="grow">
                  <div className="row-between u-fx-nowrap u-ai-start">
                    <div className="item-title">{s.inquilino}</div>
                    <div className={`strong num ${anulado ? "monto-anulado" : "text-ok"} u-fs-17`}>Bs.- {fmtMoney(s.total)}</div>
                  </div>
                  <div className="badges u-mt-8">
                    <span className="badge badge-pink">{s.periodoMes} {s.periodoAnio}</span>
                    <span className="badge">{fmtDate(s.fecha)}</span>
                    <span className="badge badge-info">{cfg.metodosIconos[s.metodo] || "💳"} {s.metodo}</span>
                    <span className={`badge ${anulado ? "badge-danger" : s.estado === "Pendiente" ? "badge-warn" : "badge-ok"}`}>{s.estado || "Pagado"}</span>
                  </div>
                  {s.notas && <div className="xsmall u-c-text-comment u-fst-italic u-mt-6">“{s.notas}”</div>}
                  {anulado && (
                    <div className="xsmall anulado-info">
                      Anulado{s.anuladoPor ? ` por ${s.anuladoPor}` : ""}{s.anuladoEn ? ` el ${fmtFechaHora(s.anuladoEn)}` : ""}
                      {s.motivoAnulacion ? ` — motivo: ${s.motivoAnulacion}` : ""}
                    </div>
                  )}
                </div>
                <div className="actions u-fd-column">
                  {anulado ? (
                    <button className="btn btn-secondary btn-sm" onClick={() => restaurar(s)} aria-label={`Restaurar pago de ${s.inquilino}`} title="Restaurar pago"><IcoRestaurar />Restaurar</button>
                  ) : (
                    <>
                      <BotonWhatsApp soloIcono className="btn-sm" onCompartir={() => enviarRecibo(s)} notificar={notificar} title="Enviar recibo por WhatsApp" />
                      <button className="btn btn-secondary btn-icon btn-sm" onClick={() => imprimirRecibo({ cfg, pago: s, servicios }) || bloqueada()} aria-label="Imprimir recibo" title="Imprimir recibo"><IcoImprimir /></button>
                      <button className="btn btn-danger btn-icon btn-sm" onClick={() => setAnulando(s)} aria-label={`Anular pago de ${s.inquilino}`} title="Anular pago"><IcoAnular /></button>
                    </>
                  )}
                </div>
              </article>
              );
            })}
          </div>
        )}
      {anulando && <DialogoAnular pago={anulando} onCancelar={() => setAnulando(null)} onConfirmar={anular} />}
    </div>
  );
}

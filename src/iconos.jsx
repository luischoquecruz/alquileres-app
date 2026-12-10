// Iconos de la interfaz (lucide-react), con nombres en español y un tamaño/grosor común.
// Son decorativos (aria-hidden) salvo que se les pase un aria-label. Los botones de solo icono
// deben llevar su propio aria-label. Los íconos de servicios y métodos de pago NO están aquí:
// son contenido configurable que se guarda en la hoja.
import {
  Ban, ChartColumn, ChevronDown, CircleCheck, ClipboardList, CreditCard, Download, Eye, EyeOff,
  FileText, Folder, LayoutDashboard, Hand, Hourglass, House, KeyRound, Landmark, Link, Lock, LogOut, Mail, Menu,
  Package, Palette, PartyPopper, Pause, Pencil, Phone, Plus, Printer, Receipt, RefreshCw, RotateCcw,
  Save, ScrollText, Search, Settings, Square, SquareCheck, Sun, Moon, SunMoon, TriangleAlert, Undo2,
  User, Users, Wallet, X,
} from "lucide-react";

const crear = (Componente, nombre) => {
  const Icono = ({ size = 18, strokeWidth = 2, className = "", ...props }) => (
    <Componente size={size} strokeWidth={strokeWidth} className={`icono ${className}`}
      aria-hidden={props["aria-label"] ? undefined : "true"} focusable="false" {...props} />
  );
  Icono.displayName = `Icono${nombre}`;
  return Icono;
};

export const IcoAnular = crear(Ban, "Anular");
export const IcoAlerta = crear(TriangleAlert, "Alerta");
export const IcoBuscar = crear(Search, "Buscar");
export const IcoCandado = crear(Lock, "Candado");
export const IcoCasa = crear(House, "Casa");
export const IcoCerrar = crear(X, "Cerrar");
export const IcoChevron = crear(ChevronDown, "Chevron");
export const IcoCobro = crear(SquareCheck, "Cobro");
export const IcoInicio = crear(LayoutDashboard, "Inicio");
export const IcoConfig = crear(Settings, "Config");
export const IcoCorreo = crear(Mail, "Correo");
export const IcoDescargar = crear(Download, "Descargar");
export const IcoDocumento = crear(FileText, "Documento");
export const IcoEditar = crear(Pencil, "Editar");
export const IcoEnlace = crear(Link, "Enlace");
export const IcoEspera = crear(Hourglass, "Espera");
export const IcoFiesta = crear(PartyPopper, "Fiesta");
export const IcoFinanzas = crear(ChartColumn, "Finanzas");
export const IcoGuardar = crear(Save, "Guardar");
export const IcoHistorial = crear(ClipboardList, "Historial");
export const IcoImprimir = crear(Printer, "Imprimir");
export const IcoInstitucion = crear(Landmark, "Institucion");
export const IcoLlave = crear(KeyRound, "Llave");
export const IcoLocal = crear(Folder, "Local");
export const IcoMarcado = crear(SquareCheck, "Marcado");
export const IcoMas = crear(Plus, "Mas");
export const IcoMenu = crear(Menu, "Menu");
export const IcoOcultar = crear(EyeOff, "Ocultar");
export const IcoOk = crear(CircleCheck, "Ok");
export const IcoPagar = crear(CreditCard, "Pagar");
export const IcoPaleta = crear(Palette, "Paleta");
export const IcoPausa = crear(Pause, "Pausa");
export const IcoPaquete = crear(Package, "Paquete");
export const IcoPersona = crear(User, "Persona");
export const IcoPersonas = crear(Users, "Personas");
export const IcoRecibo = crear(Receipt, "Recibo");
export const IcoRecargar = crear(RefreshCw, "Recargar");
export const IcoRegistro = crear(ScrollText, "Registro");
export const IcoReiniciar = crear(RotateCcw, "Reiniciar");
export const IcoRestaurar = crear(Undo2, "Restaurar");
export const IcoSaludo = crear(Hand, "Saludo");
export const IcoSalir = crear(LogOut, "Salir");
export const IcoSinMarcar = crear(Square, "SinMarcar");
export const IcoSol = crear(Sun, "Sol");
export const IcoLuna = crear(Moon, "Luna");
export const IcoSistema = crear(SunMoon, "Sistema");
export const IcoTarifas = crear(Wallet, "Tarifas");
export const IcoTelefono = crear(Phone, "Telefono");
export const IcoVer = crear(Eye, "Ver");
export const IcoFormulario = crear(FileText, "Formulario");

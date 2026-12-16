export type Pension = "onp" | "habitat" | "integra" | "prima" | "profuturo" | "ninguno";

/** Estado de la suscripción mensual de una empresa. */
export type SubscriptionStatus = "activa" | "cancelada";

/** Suscripción mensual de una empresa (plan, día de cobro y vencimiento). */
export type Subscription = {
  /** Precio mensual del plan (S/). El superadmin lo edita. */
  monthlyPrice: number;
  /** Día de cobro del mes (1–31). `null` = último día del mes. */
  billingDay: number | null;
  /** Fecha de alta de la suscripción (ISO). */
  startDate: string | null;
  /** Fecha de vencimiento: el día del próximo cobro (ISO). */
  paidUntil: string | null;
  /** Estado de la suscripción. */
  status: SubscriptionStatus;
};

export type Regime = "general" | "pequena" | "micro" | "practicante";

/**
 * Régimen laboral de la EMPRESA (REMYPE). Los colaboradores lo heredan al
 * registrarse. "mype" se ofrece por control tributario, pero sus cálculos son
 * los del régimen general (la micro y pequeña empresa se eligen aparte).
 */
export type CompanyRegime = "general" | "mype" | "pequena" | "micro";

export type ContractType = "indefinido" | "plazo_fijo" | "practicas";

export type EmployeeStatus = "activo" | "cesado";

export type AfpFund = "habitat" | "integra" | "prima" | "profuturo";

/** Sexo, tal como lo pide el T-Registro (se codifica 1/2 al generar el archivo). */
export type Sex = "masculino" | "femenino";

/** Vínculo del familiar a cargo (tabla 19 del Anexo 2 de SUNAT). */
export type DependentKind = "conyuge" | "concubino" | "hijo" | "hijo_incapacitado" | "gestante";

/**
 * Familiar a cargo (derechohabiente) que se declara en el T-Registro. Los hijos
 * son los que alimentan la asignación familiar y la estructura 13 (ALTAS).
 */
export type Dependent = {
  id: string;
  kind: DependentKind;
  names: string;
  paternal: string;
  maternal: string;
  dni: string;
  birthDate: string;
  sex: Sex;
  /** Tipo de documento que acredita el vínculo (tabla 27). Opcional. */
  bondType?: string;
  /** N° del documento que acredita el vínculo. Obligatorio para concubino(a) e hijo incapacitado. */
  bondNumber?: string;
};

export type WorkMode = 
  | "presencial"    // Oficina central (Aplica Geocerca estricta en Tambopata)
  | "campo"         // Galponeros / Operarios en campo (Modo offline-first / GPS flexible)
  | "virtual"       // Personal remoto en Lima, Piura, etc. (Sin geocerca física estricta)
  | "hibrido"       // Alterna entre campo y oficina
  | "itinerante";   // Gerencia / Viajeros frecuentes (Jean y Ericka - Bypass geográfico con auditoría GPS)

/** Aseguradoras que la empresa tiene contratadas. Las tasas varían por proveedor. */
export type InsurerKind = "sctr" | "eps" | "vida_ley";

export type Insurer = {
  id: string;
  name: string;
  kind: InsurerKind;
  /** SCTR: prima de pensión (%). Solo aplica a kind === "sctr". */
  pensionRate?: number;
  /** SCTR: prima de salud (%). Solo aplica a kind === "sctr". */
  healthRate?: number;
  /** EPS / Vida Ley: tasa total a cargo del empleador (%). */
  rate?: number;
  active: boolean;
};

/**
 * Tramo de la escala progresiva acumulativa del impuesto a la renta de quinta
 * categoría. `span` es el ancho del tramo expresado en UIT; `null` marca el
 * último tramo (sin tope superior).
 */
export type FifthCategoryBand = {
  span: number | null;
  rate: number;
};

/**
 * Parámetros del cálculo de retención de quinta categoría. Son editables porque
 * la UIT, la deducción fija y los tramos cambian por norma (la deducción de 7
 * UIT y la escala pueden variar entre años).
 */
export type FifthCategoryParams = {
  /** Deducción fija expresada en UIT (7 UIT en la referencia 2026). */
  deductionUit: number;
  /** Escala progresiva acumulativa, ordenada de menor a mayor renta. */
  bands: FifthCategoryBand[];
};

export type Company = {
  id: string; // Identificador único para multiempresa (ej: "inmoa", "7pollitos", "plumifero")
  name: string;
  /** Nombre corto para el saludo y las cabeceras (ej. "INMOA", "Plumífero"). */
  shortName: string;
  tradeName: string;
  ruc: string;
  address: string;
  city: string;
  email: string;
  phone: string;
  brandName: string;
  brandMark: string;
  brandColor: string;
  accentColor: string;
  /** Logo de la empresa como data URL (PNG/JPG). Vacío = sin logo. */
  logo?: string;
  /** Régimen laboral de la empresa (REMYPE). Los colaboradores lo heredan. */
  regime: CompanyRegime;
  /**
   * Constancia de acreditación al régimen REMYPE: solo la fecha. La constancia
   * escaneada se adjunta aparte (sustento ante fiscalización).
   */
  mypeAccreditationDate: string;
  /** Constancia de acreditación REMYPE escaneada, como data URL (PDF/JPG/PNG). */
  mypeAccreditationFile?: string;
  rmv: number;
  uit: number;
  /** Parámetros de la retención de quinta categoría (deducción y tramos). */
  fifthCategory: FifthCategoryParams;
  topeAfp: number;
  essalud: number;
  onp: number;
  afpAporte: number;
  afpSeguro: number;
  afpComision: Record<AfpFund, number>;
  /** Aporte adicional del trabajador a la EPS (%) sobre la remuneración. */
  epsAporteTrabajador: number;
  /** Aseguradoras vigentes (SCTR, EPS, Vida Ley) con sus tasas editables. */
  insurers: Insurer[];
  /** Suscripción mensual de la empresa (plan, día de cobro y vencimiento). */
  subscription: Subscription;
};

export type Area = {
  id: string;
  name: string;
  companyId: string;
};

/** Cobertura de salud del trabajador: EsSalud regular o EPS. */
export type HealthInsurance = "essalud" | "eps";

/** Tipo de documento adjunto del colaborador. */
export type AttachmentKind = "tRegistroAlta" | "tRegistroBaja" | "contrato" | "liquidacion";

export type EmployeeAttachment = {
  /** Nombre del archivo, para mostrarlo en la ficha. */
  name: string;
  /** Contenido como data URL. */
  dataUrl: string;
  /** Fecha del documento (ISO), cuando aplica. */
  date: string;
};

/** Documentos adjuntos del colaborador, por tipo. Vacío = no se cargó. */
export type EmployeeAttachments = Partial<Record<AttachmentKind, EmployeeAttachment>>;

/** Boleta de pago anterior cargada por RR.HH. (PDF o imagen), una por periodo. */
export type EmployeePayslipFile = {
  id: string;
  /** Periodo de la boleta, `YYYY-MM`. */
  period: string;
  /** Nombre del archivo, para mostrarlo. */
  name: string;
  /** Contenido como data URL. */
  dataUrl: string;
  /** Fecha de carga (ISO). */
  uploadedAt: string;
};

/** Un cese cerrado, conservado en el histórico del colaborador. */
export type CessationRecord = {
  /** Fecha de cese (ISO). */
  endDate: string;
  /** Motivo (renuncia, fin de contrato, despido, etc.). */
  reason: string;
  /** Fecha en que se registró el cese en la app (ISO). */
  registeredAt: string;
  /**
   * Ingreso del periodo que terminó con este cese (ISO). Permite recalcular su
   * liquidación después de una reincorporación, cuando `hireDate` ya apunta al
   * periodo nuevo. En registros antiguos falta y se asume el `hireDate` actual.
   */
  hireDate?: string;
};

/**
 * Beneficio social cubierto por un pago de liquidación al cese.
 */
export type LiquidationConcept = "cts" | "gratificacion" | "vacaciones";

/**
 * Registro del pago de la liquidación de beneficios sociales al cese.
 *
 * Cierra el vínculo económico: los beneficios truncados (CTS, gratificación con
 * su bonificación y vacaciones) ya se pagaron, así que el colaborador deja de
 * entrar en los cálculos de beneficios devengados hasta el cese. Si se
 * reincorpora, los períodos nuevos se calculan con normalidad.
 */
export type LiquidationPayment = {
  /** Fecha de cese a la que corresponde la liquidación (ISO). */
  asOf: string;
  /** Monto total pagado (S/). */
  amount: number;
  /** Fecha en que se pagó (ISO). */
  paidAt: string;
  /** Beneficios incluidos en el pago. */
  concepts: LiquidationConcept[];
  /** Sustento o referencia del pago (número de operación, acta, etc.). */
  note?: string;
};

/** Un cambio de remuneración: monto nuevo y fecha desde la que rige. */
export type SalaryChange = {
  /** Fecha desde la que rige el monto (inclusive), en formato ISO `YYYY-MM-DD`. */
  from: string;
  /** Sueldo mensual en soles desde esa fecha. */
  salary: number;
  /** Motivo o sustento del cambio (opcional). */
  note?: string;
};

/**
 * Un cambio de cobertura de salud: cobertura (y EPS, si aplica) desde una fecha.
 * La cobertura define la bonificación extraordinaria de la gratificación (9% con
 * EsSalud, 6.75% con EPS), así que un cambio a mitad de año debe usar la
 * cobertura vigente al cierre del semestre de cada gratificación.
 */
export type HealthChange = {
  /** Fecha desde la que rige la cobertura (inclusive), ISO `YYYY-MM-DD`. */
  from: string;
  /** Cobertura de salud vigente desde esa fecha. */
  healthInsurance: HealthInsurance;
  /** Aseguradora EPS (id de company.insurers) cuando la cobertura es EPS. */
  epsInsurerId?: string | null;
  /** Motivo o sustento del cambio (opcional). */
  note?: string;
};

/** Nivel de acceso del colaborador dentro de la app. */
export type AccessRole = ViewerMode;

export type Employee = {
  id: string;
  code: string;
  /** Empresa a la que pertenece. Filtra todo lo que ve el colaborador. */
  companyId: string;
  names: string;
  paternal: string;
  maternal: string;
  dni: string;
  email: string;
  phone: string;
  birthDate: string;
  /**
   * Sexo del colaborador. Lo exige el T-Registro (estructura 4) y las
   * estructuras de derechohabientes. Opcional para no romper datasets antiguos.
   */
  sex?: Sex;
  /** Nacionalidad (tabla 4 del Anexo 2). Por defecto Perú (9589) al generar. */
  nationality?: string;
  address: string;
  /** Ubigeo del domicilio (6 dígitos, tabla 28). Lo exige el T-Registro. */
  ubigeo?: string;
  /** Situación educativa (tabla 9). La exige la estructura 5 del T-Registro. */
  educationLevel?: string;
  /** Ocupación (tablas 10/30). La exige la estructura 5 del T-Registro. */
  occupation?: string;
  /**
   * Familiares a cargo (derechohabientes) declarados en el T-Registro. Los de
   * tipo "hijo" alimentan la asignación familiar y la estructura 13 (ALTAS).
   */
  dependents?: Dependent[];
  hireDate: string;
  endDate: string | null;
  status: EmployeeStatus;
  areaId: string;
  position: string;
  managerId: string | null;
  contract: ContractType;
  regime: Regime;
  salary: number;
  /**
   * Histórico de cambios de remuneración, ordenado por fecha. El primer registro
   * suele ser el sueldo de ingreso. `salary` sigue siendo el sueldo vigente (el
   * último cambio). Los cálculos de períodos pasados usan el monto que regía en
   * esa fecha (ver `salaryForDate`/`salaryForPeriod` en `salary.ts`).
   */
  salaryHistory?: SalaryChange[];
  familyAllowance: boolean;
  /**
   * Si el colaborador está afecto a la retención de renta de quinta categoría.
   * Cuando es `true`, la planilla calcula y descuenta la retención mensual a
   * partir de la proyección anual de sus ingresos. Los practicantes y quienes
   * no superan la deducción fija quedan fuera.
   */
  fifthCategory: boolean;
  /**
   * 1/6 de la gratificación percibida en el semestre anterior (S/), usado para
   * el cálculo de la CTS. Si no se indica, se calcula como sueldo/6. Reemplaza
   * el antiguo caso especial por DNI, que incrustaba datos personales en el
   * código de cálculo.
   */
  sextoGratificacion?: number | null;
  pension: Pension;
  /**
   * Código Único de Identificación del Sistema Privado de Pensiones (CUSPP).
   * Lo asigna la AFP; es obligatorio para declarar en AFPnet. Vacío para ONP o
   * sin régimen pensionario.
   */
  cuspp: string;

  // Seguridad social y seguros (base del cálculo de beneficios y aportes)
  /** Cobertura de salud: EsSalud regular o EPS. */
  healthInsurance: HealthInsurance;
  /**
   * Histórico de cambios de cobertura de salud, ordenado por fecha. El primer
   * registro suele ser la cobertura de ingreso. `healthInsurance` sigue siendo la
   * cobertura vigente (el último cambio). Las gratificaciones usan la cobertura
   * que regía al cierre de su semestre (9% EsSalud / 6.75% EPS), así que un
   * cambio a mitad de año no debe reescribir las gratificaciones anteriores
   * (ver `healthForDate`/`healthForPeriod` en `health.ts`).
   */
  healthHistory?: HealthChange[];
  /** Aseguradora EPS (id de company.insurers) cuando healthInsurance === "eps". */
  epsInsurerId: string | null;
  /** SCTR: aseguradora contratada (id de company.insurers) o null. */
  sctrInsurerId: string | null;
  /** Seguro de Vida Ley: aseguradora contratada (id de company.insurers) o null. */
  vidaLeyInsurerId: string | null;

  // Modalidad de Trabajo para Asistencia y Geofencing
  workMode: WorkMode;

  // Nuevos campos para gestión bancaria y depósito de beneficios
  salaryBank: string;     // Banco para pago de remuneraciones (ej: "BCP", "BBVA", "Interbank")
  salaryAccount: string;  // N° de cuenta o CCI para pago de remuneraciones
  ctsBank: string;        // Entidad financiera para depósito de CTS (ej: "BCP", "Caja Piura")
  ctsAccount: string;     // N° de cuenta para depósito de CTS

  /** Compatibilidad legada si existen vistas antiguas que lean 'bank' y 'account' */
  bank?: string;
  account?: string;

  /**
   * Cantidad de hijos, derivada de `dependents` (los de tipo "hijo" o
   * "hijo_incapacitado"). Se conserva como número para la asignación familiar y
   * compatibilidad; el detalle por hijo vive en `dependents`.
   */
  children: number;
  /** Días de vacaciones gozados antes de entrar a Moasist. */
  vacationHistory: number;

  /**
   * Documentos del colaborador (T-Registro de alta/baja, contrato firmado,
   * liquidación). Se guardan como data URL dentro del dataset.
   */
  attachments?: EmployeeAttachments;

  /**
   * Boletas de pago anteriores que RR.HH. sube a mano (PDF o imagen), una por
   * periodo. Sirven para conservar el histórico de meses trabajados antes de
   * usar la app, o para adjuntar el documento firmado.
   */
  payslipFiles?: EmployeePayslipFile[];

  /**
   * Histórico de ceses y reincorporaciones. Cada cese guarda su fecha y motivo;
   * al reincorporarse se abre un periodo nuevo sin borrar el anterior.
   */
  cessations?: CessationRecord[];

  /**
   * Pagos de liquidación registrados al cese. Mientras exista un pago que cubra
   * el período devengado, ese beneficio deja de calcularse para la persona.
   * Ver `benefits-paid.ts`.
   */
  liquidations?: LiquidationPayment[];

  /**
   * Marca de persona ficticia sembrada por la demo. Solo la usan las personas
   * del seed; las creadas por el formulario o la importación nunca la llevan.
   * Es la única señal que decide qué borra "Quitar personas de ejemplo", para
   * no confundir personas reales que compartan el dominio de correo.
   */
  isDemo?: boolean;
};

export type RequestKind = "vacaciones" | "licencia" | "permiso" | "descanso_medico";

export type RequestStatus = "pendiente" | "aprobada" | "rechazada";

export type TimeRequest = {
  id: string;
  employeeId: string;
  companyId: string;
  kind: RequestKind;
  start: string;
  end: string;
  status: RequestStatus;
  note: string;
  createdAt: string;
  decidedAt?: string;
};

export type AttendanceKind =
  | "presente"
  | "tardanza"
  | "falta"
  | "remoto"
  | "vacaciones"
  | "licencia"
  | "descanso";

export type Attendance = {
  id: string;
  employeeId: string;
  companyId: string;
  date: string;
  kind: AttendanceKind;
  checkIn: string;
  checkOut: string;
  extra25: number;
  extra35: number;
};

export type DocKind = "contrato" | "boleta" | "politica" | "anexo" | "certificado";

export type DocItem = {
  id: string;
  employeeId: string | null;
  companyId: string;
  title: string;
  kind: DocKind;
  date: string;
  status: "firmado" | "pendiente" | "vigente";
  period?: string;
};

export type PayKind = "ingreso" | "descuento" | "aporte";

export type PayLine = {
  code: string;
  name: string;
  amount: number;
  kind: PayKind;
};

export type Payslip = {
  employeeId: string;
  period: string;
  factor: number;
  lines: PayLine[];
  gross: number;
  discounts: number;
  net: number;
  essalud: number;
  /** Aporte del empleador a la EPS (complemento/sustituto de EsSalud). */
  eps: number;
  /** Prima SCTR total a cargo del empleador (salud + pensión). */
  sctr: number;
  /** SCTR: prima de salud a cargo del empleador. */
  sctrSalud: number;
  /** SCTR: prima de pensión a cargo del empleador. */
  sctrPension: number;
  /** Prima del Seguro de Vida Ley a cargo del empleador. */
  vidaLey: number;
  pensionBase: number;
  fifth: number;
  cts: number | null;
  cappedPension: boolean;
  /**
   * Días laborables evaluados del período (solo los días ya cerrados) y días no
   * justificados que se descontaron. `fullMonth` indica que RR.HH. forzó el mes
   * completo para esta persona, ignorando las ausencias.
   */
  evaluatedDays?: number;
  absentDays?: number;
  fullMonth?: boolean;
};

export type ViewerMode = "superadmin" | "rrhh" | "jefatura" | "colaborador";

export type Viewer = {
  mode: ViewerMode;
  employeeId: string;
  /** Empresa que el viewer está viendo. Un RR.HH. de empresa queda fijado a la suya. */
  companyId: string;
};

/**
 * Conceptos que NO afectan la planilla y se pagan aparte (pestaña Adicionales):
 * comisiones y bonos, que se registran a mano por colaborador y período. Las
 * horas extra, tardanzas y el trabajo en feriado/domingo NO se guardan aquí:
 * se derivan de las marcaciones de asistencia al momento de calcular.
 */
export type AdditionalEntry = {
  id: string;
  employeeId: string;
  companyId: string;
  /** Período de planilla `YYYY-MM`. */
  period: string;
  /** Comisión del mes (S/). 0 si no se registró. */
  commission: number;
  /** Bono del mes (S/). 0 si no se registró. */
  bonus: number;
};

export type HrData = {
  company: Company;
  /** Todas las empresas. Solo el superadmin puede cambiarlas; el resto ve solo la suya. */
  companies: Company[];
  areas: Area[];
  employees: Employee[];
  requests: TimeRequest[];
  attendance: Attendance[];
  documents: DocItem[];
  snapshots: Record<string, Payslip[]>;
  /** Comisiones y bonos por colaborador y período (pestaña Adicionales). */
  additionals?: AdditionalEntry[];
  /** Marcas en domingo/feriado que RR.HH. ya revisó (ids de asistencia). */
  reviewedRestMarks?: string[];
  /**
   * Cálculo rápido de RR.HH.: personas cuya planilla del período se liquida por
   * mes completo, ignorando las ausencias (por ejemplo, cuando el colaborador
   * olvidó marcar y no justificó la falta).
   */
  fullMonthOverrides?: FullMonthOverride[];
  /**
   * Primera y última marca de la empresa (no del viewer). La planilla la usa
   * para saber en qué fechas la app estuvo en uso: así el colaborador, que solo
   * recibe sus propias marcas, calcula lo mismo que RR.HH.
   */
  attendanceWindow?: AttendanceWindow;
  viewer: Viewer;
};

export type AttendanceWindow = { since: string | null; until: string | null };

/** Período y persona que RR.HH. liquidó por mes completo (sin descuentos por falta). */
export type FullMonthOverride = {
  employeeId: string;
  companyId: string;
  /** Período de planilla `YYYY-MM`. */
  period: string;
};

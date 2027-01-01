export type WorkspaceSection =
  | "branches"
  | "summary"
  | "dispatch"
  | "fleet"
  | "documents"
  | "requests"
  | "team"
  | "service"
  | "my-requests"
  | "branch-requests";

export const DISPATCHER_NAV = [
  { id: "dispatch", label: "Диспетчерская" },
  { id: "requests", label: "Заявки" },
  { id: "fleet", label: "Парк техники" },
  { id: "documents", label: "Сроки" },
  { id: "team", label: "Команда" },
  { id: "service", label: "Обслуживание" },
] satisfies { id: WorkspaceSection; label: string }[];

/** Вкладки внутри «Парк техники» */
export type FleetTab = "units" | "waybills" | "timesheet" | "fuel";

export const FLEET_TABS: { id: FleetTab; label: string }[] = [
  { id: "units", label: "Техника" },
  { id: "waybills", label: "Путевые" },
  { id: "timesheet", label: "Табель" },
  { id: "fuel", label: "Транзакции" },
];

export const FLEET_TAB_COPY: Record<FleetTab, string> = {
  units: "Парк: статус и куда назначена каждая машина. Добавление — вручную или со скана ПТС/СТС.",
  waybills: "Путевой выпускается из назначенной заявки. Номер филиала не повторяется.",
  timesheet: "Рабочие часы, сверхурочные и выходные по подразделениям.",
  fuel: "Заправки по чекам и топливной программе.",
};

/** Аппарат ТУ РПВВ: операционка + контроль всех филиалов */
export const GUP_DISPATCHER_NAV: { id: WorkspaceSection; label: string }[] = [
  ...DISPATCHER_NAV.slice(0, 1),
  { id: "summary", label: "Сводка" },
  ...DISPATCHER_NAV.slice(1, 2),
  { id: "branches", label: "Филиалы и ГУП" },
  ...DISPATCHER_NAV.slice(2),
];

export const APPLICANT_NAV: { id: WorkspaceSection; label: string }[] = [
  { id: "my-requests", label: "Мои заявки" },
];

export const BRANCH_NAV: { id: WorkspaceSection; label: string }[] = [
  { id: "branch-requests", label: "Заявки филиала" },
];

export const PAGE_COPY: Partial<Record<WorkspaceSection, string>> = {
  summary: "Очередь, простой и сроки по всем филиалам.",
  branches: "Контроль филиалов из ТУ РПВВ: очередь, парк и куда назначена техника.",
  dispatch: "Каждая машина на своём месте. Каждый выезд под контролем.",
  fleet: "Техника, путевые, табель и топливо — всё по парку.",
  documents: "Права, медосмотр и техосмотр: просрочено и ближайшие 30 дней.",
  requests: "От новой задачи до назначенного экипажа.",
  team: "Диспетчеры и экипажи.",
  service: "Плановые работы и возвращение техники в строй.",
  "my-requests": "Ваши заявки на технику. Статус и создание новых.",
  "branch-requests": "Все заявки филиала для контроля.",
};

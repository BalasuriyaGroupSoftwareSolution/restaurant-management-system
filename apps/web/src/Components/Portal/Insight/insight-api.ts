/** Shapes the Phase 6 analytics routes return, and small formatting helpers. */
export interface Totals {
  orders: number;
  salesMinor: number;
  netMinor: number;
  discountMinor: number;
  refundsMinor: number;
  voidedOrders: number;
  averageOrderMinor: number;
}
export interface WithChange extends Totals {
  previous: Totals;
  change: { salesBp: number | null; ordersBp: number | null; averageOrderBp: number | null };
}
export interface Compare {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  total: WithChange;
  byBranch: (WithChange & { branchId: string; name: string; code: string; regionId: string | null; shareBp: number })[];
  byRegion: (WithChange & { regionId: string; name: string; branches: number })[];
  byDay: { date: string; salesMinor: number; previousDate: string; previousSalesMinor: number }[];
}
export interface Products {
  salesMinor: number;
  products: { productId: string; name: string; category: string; quantity: number; salesMinor: number; shareBp: number; attachBp: number; previousQuantity: number; quantityChangeBp: number | null }[];
  byCategory: { category: string; quantity: number; salesMinor: number; shareBp: number }[];
  stoppedSelling: { productId: string; name: string; previousQuantity: number }[];
}
export interface StaffRow {
  staffMemberId: string;
  name: string;
  orders: number;
  salesMinor: number;
  averageOrderMinor: number;
  discountMinor: number;
  discountBp: number;
  voidedOrders: number;
  voidedItems: number;
  voidedItemsMinor: number;
  refunds: number;
}
export interface Hours {
  cells: { weekday: number; hour: number; averageOrders: number; averageSalesMinor: number }[];
}
export type MenuGroup = 'STAR' | 'PLOWHORSE' | 'PUZZLE' | 'DOG';
export interface MenuEngineering {
  popularityLineQuantity: number;
  marginLineMinor: number;
  note: string;
  items: { productId: string; variantId: string | null; name: string; quantity: number; averagePriceMinor: number; costMinor: number; marginMinor: number; totalMarginMinor: number; mixBp: number; group: MenuGroup; advice: string; missingCosts: boolean }[];
}
export interface ForecastPoint {
  date: string;
  kind: 'ACTUAL' | 'FORECAST';
  salesMinor: number;
  orders: number;
  lowMinor?: number;
  highMinor?: number;
}
export interface Forecast {
  label: 'ESTIMATE';
  basedOnDays: number;
  reliable: boolean;
  trendBp: number;
  method: string;
  points: ForecastPoint[];
  nextDaysTotalMinor: number;
}
export interface ItemForecast {
  from: string;
  to: string;
  method: string;
  items: { productId: string; name: string; quantity: number; kind: 'FORECAST' }[];
}
export interface Regions {
  regions: { id: string; name: string; branchIds: string[] }[];
  branches: { id: string; name: string; code: string; regionId: string | null }[];
}

export const pct = (bp: number | null | undefined) => (bp === null || bp === undefined ? '–' : `${(bp / 100).toFixed(bp % 100 === 0 ? 0 : 1)}%`);
export const changePercent = (bp: number | null) => (bp === null ? null : bp / 100);
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const shortDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const GROUP_TEXT: Record<MenuGroup, { label: string; tone: 'success' | 'info' | 'warning' | 'danger' }> = {
  STAR: { label: 'Star', tone: 'success' },
  PLOWHORSE: { label: 'Popular, low margin', tone: 'info' },
  PUZZLE: { label: 'High margin, few sales', tone: 'warning' },
  DOG: { label: 'Low sales, low margin', tone: 'danger' },
};

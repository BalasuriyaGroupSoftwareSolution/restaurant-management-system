/**
 * Multi-tenant core (Stage 2).
 *
 * A tenant is one restaurant business (one customer of DineFlow). It owns one or
 * more tax profiles (legal entities), branches, POS terminals and staff.
 */

/** HTTP header the dashboard and POS send to say which tenant a request is for. */
export const TENANT_HEADER = 'x-dineflow-tenant';

/** HTTP Authorization scheme a paired POS terminal uses: `Device <terminalId>.<secret>`. */
export const DEVICE_AUTH_SCHEME = 'Device';

export const TenantStatus = {
  ACTIVE: 'ACTIVE',
  SUSPENDED: 'SUSPENDED',
} as const;
export type TenantStatus = (typeof TenantStatus)[keyof typeof TenantStatus];

/**
 * Staff roles, from most to least powerful. A role is held per tenant and can
 * be limited to one branch.
 */
export const StaffRole = {
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  MANAGER: 'MANAGER',
  /** Back office only: reports, money and audit. Cannot sign in on a till. */
  ACCOUNTANT: 'ACCOUNTANT',
  CASHIER: 'CASHIER',
  WAITER: 'WAITER',
  KITCHEN: 'KITCHEN',
} as const;
export type StaffRole = (typeof StaffRole)[keyof typeof StaffRole];

/** Roles allowed to change tenant set-up (branches, terminals, tax profiles, staff). */
export const SETUP_ROLES: readonly StaffRole[] = [StaffRole.OWNER, StaffRole.ADMIN];

/** Roles that can sign in on a till. ACCOUNTANT works only in DineFlow Cloud. */
export const TILL_ROLES: readonly StaffRole[] = [
  StaffRole.OWNER,
  StaffRole.ADMIN,
  StaffRole.MANAGER,
  StaffRole.CASHIER,
  StaffRole.WAITER,
  StaffRole.KITCHEN,
];

/** Roles allowed to manage a branch day to day (terminals, staff PINs). */
export const BRANCH_MANAGER_ROLES: readonly StaffRole[] = [
  StaffRole.OWNER,
  StaffRole.ADMIN,
  StaffRole.MANAGER,
];

export const TerminalStatus = {
  /** Created in the dashboard, waiting for a POS to pair with its code. */
  UNPAIRED: 'UNPAIRED',
  /** Paired; the POS holds a device secret. */
  ACTIVE: 'ACTIVE',
  /**
   * Taken out of service (for example replaced). Its device secret no longer
   * works. Orders it had not sent can still be recovered (Stage 7).
   */
  DISABLED: 'DISABLED',
  /** Reported lost or stolen. Its device secret no longer works. */
  LOST: 'LOST',
} as const;
export type TerminalStatus = (typeof TerminalStatus)[keyof typeof TerminalStatus];

export const FilingPeriod = {
  MONTHLY: 'MONTHLY',
  QUARTERLY: 'QUARTERLY',
} as const;
export type FilingPeriod = (typeof FilingPeriod)[keyof typeof FilingPeriod];

/** What the API returns to a POS after a successful pairing. */
export interface TerminalPairingResult {
  terminalId: string;
  tenantId: string;
  branchId: string;
  /** Code within the branch, e.g. "T2". Used in receipt numbers such as T2-000431. */
  terminalCode: string;
  /** Shown once. The POS stores it encrypted (Windows DPAPI) and never displays it. */
  deviceSecret: string;
}

/**
 * Things a staff member may do. The POS checks these offline, from a copy
 * synced from the cloud (Stage 4), so the names are part of the sync contract:
 * add new ones, never rename or reuse old ones.
 */
export const Permission = {
  ORDER_TAKE: 'order.take',
  ORDER_VOID_BEFORE_SEND: 'order.void_before_send',
  ORDER_VOID_AFTER_SEND: 'order.void_after_send',
  DISCOUNT_APPLY: 'discount.apply',
  PRICE_OVERRIDE: 'price.override',
  PAYMENT_TAKE: 'payment.take',
  REFUND_ISSUE: 'refund.issue',
  DRAWER_OPEN_NO_SALE: 'drawer.open_no_sale',
  SHIFT_OPEN_CLOSE: 'shift.open_close',
  TAX_INVOICE_REQUEST: 'tax_invoice.request',
  KITCHEN_BUMP: 'kitchen.bump',
  REPORTS_VIEW: 'reports.view',
  MENU_MANAGE: 'menu.manage',
  STAFF_MANAGE: 'staff.manage',
  TERMINAL_MANAGE: 'terminal.manage',
  SETTINGS_MANAGE: 'settings.manage',
  /** See customer profiles, spending and purchase history. Phone lookup on the till needs only order.take. */
  CUSTOMER_VIEW: 'customer.view',
  /** Add, edit, deactivate and erase customers in the back office. */
  CUSTOMER_MANAGE: 'customer.manage',
  /** Create and edit promotions, coupons and segments. */
  PROMOTION_MANAGE: 'promotion.manage',
  /** Approve promotions and offer recommendations so they go live. */
  PROMOTION_APPROVE: 'promotion.approve',
  /** Loyalty settings and manual point adjustments. */
  LOYALTY_MANAGE: 'loyalty.manage',
  /** Approve a large manual points change asked for by someone else. */
  LOYALTY_APPROVE: 'loyalty.approve',
  /** See the Modules & Add-ons catalogue and this restaurant's add-ons. */
  MARKETPLACE_VIEW: 'marketplace.view',
  /** Request, buy, renew or cancel add-ons. */
  MARKETPLACE_REQUEST: 'marketplace.request',
  /** Export customer lists (personal data). */
  CUSTOMER_EXPORT: 'customer.export',
  /** Read the audit log and login history. */
  AUDIT_VIEW: 'audit.view',
  /** See vouchers, campaigns, balances and redemption history (back office). */
  VOUCHER_VIEW: 'voucher.view',
  /** Create and edit voucher campaigns and single vouchers. */
  VOUCHER_MANAGE: 'voucher.manage',
  /** Generate batches of voucher codes. Cashiers only with a special grant. */
  VOUCHER_BULK_GENERATE: 'voucher.bulk_generate',
  /** Cancel vouchers, one or many. */
  VOUCHER_CANCEL: 'voucher.cancel',
  /** Download voucher lists and print voucher sheets (they contain codes). */
  VOUCHER_EXPORT: 'voucher.export',
  /** Redeem vouchers on the till. */
  VOUCHER_REDEEM: 'voucher.redeem',
  /** Sell gift vouchers on the till (the money is owed to the customer, not a sale). */
  VOUCHER_SELL: 'voucher.sell',
  /** Override a voucher restriction (manager PIN on the till), correct a balance, resolve a flagged redemption. */
  VOUCHER_OVERRIDE: 'voucher.override',
  /** Voucher reports and financial figures. */
  VOUCHER_REPORTS: 'voucher.reports',
  /** Corporate accounts, agreements, employees and allocations. */
  CORPORATE_MANAGE: 'corporate.manage',
  /** Corporate settlements: draft, issue, mark paid. */
  CORPORATE_SETTLE: 'corporate.settle',
} as const;
export type Permission = (typeof Permission)[keyof typeof Permission];

export const ALL_PERMISSIONS: readonly Permission[] = Object.values(Permission);

/** What a role may do, and the largest discount it may give without a manager's PIN. */
export interface RolePermissions {
  role: StaffRole;
  permissions: Permission[];
  maxDiscountPercent: number;
  /** Goes up by 1 on every change, so a POS can tell its copy is out of date. */
  version: number;
}

const P = Permission;

/** Permissions a MANAGER does not get by default (the restaurant can still grant them). */
const MANAGER_EXCLUDED: readonly Permission[] = [
  P.SETTINGS_MANAGE,
  P.MARKETPLACE_VIEW,
  P.MARKETPLACE_REQUEST,
  P.CUSTOMER_EXPORT,
  P.AUDIT_VIEW,
  P.CORPORATE_SETTLE,
];

/** Starting permissions for each role. A tenant may change them, except OWNER's. */
export const DEFAULT_ROLE_PERMISSIONS: Readonly<
  Record<StaffRole, { permissions: readonly Permission[]; maxDiscountPercent: number }>
> = {
  OWNER: { permissions: ALL_PERMISSIONS, maxDiscountPercent: 100 },
  // Only the owner buys add-ons by default.
  ADMIN: { permissions: ALL_PERMISSIONS.filter((p) => p !== P.MARKETPLACE_REQUEST), maxDiscountPercent: 100 },
  MANAGER: {
    // Everything except what is listed here. New permissions that a manager
    // should NOT get by default must be added to MANAGER_EXCLUDED.
    permissions: ALL_PERMISSIONS.filter((p) => !MANAGER_EXCLUDED.includes(p)),
    maxDiscountPercent: 100,
  },
  ACCOUNTANT: {
    permissions: [P.REPORTS_VIEW, P.MARKETPLACE_VIEW, P.AUDIT_VIEW, P.VOUCHER_VIEW, P.VOUCHER_EXPORT, P.VOUCHER_REPORTS, P.CORPORATE_SETTLE],
    maxDiscountPercent: 0,
  },
  CASHIER: {
    permissions: [
      P.ORDER_TAKE,
      P.ORDER_VOID_BEFORE_SEND,
      P.DISCOUNT_APPLY,
      P.PAYMENT_TAKE,
      P.SHIFT_OPEN_CLOSE,
      P.TAX_INVOICE_REQUEST,
      P.VOUCHER_REDEEM,
      P.VOUCHER_SELL,
    ],
    maxDiscountPercent: 10,
  },
  WAITER: {
    permissions: [P.ORDER_TAKE, P.ORDER_VOID_BEFORE_SEND],
    maxDiscountPercent: 0,
  },
  KITCHEN: { permissions: [P.KITCHEN_BUMP], maxDiscountPercent: 0 },
};

/** One staff member as a paired POS keeps them, to check PINs while offline. */
export interface TerminalStaffMember {
  id: string;
  displayName: string;
  role: StaffRole;
  /** bcrypt hash of the PIN, or null if no PIN is set (that person cannot sign in on a till). */
  pinHash: string | null;
  pinUpdatedAt: string | null;
}

/**
 * What a paired POS downloads to sign staff in offline: the active staff of its
 * branch (and staff who work across all branches) and every role's permissions.
 */
export interface TerminalStaffSnapshot {
  branchId: string;
  staff: TerminalStaffMember[];
  roles: RolePermissions[];
  /** Server time when this was made, ISO 8601. */
  generatedAt: string;
}

/** Days a POS may sell without reaching the cloud before it stops (the 72-hour check-in rule). */
export const POS_MAX_OFFLINE_HOURS = 72;

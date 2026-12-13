/** Shapes the corporate API returns (money in minor units). */

export type AgreementModel = 'PREPAID' | 'POSTPAID' | 'MONTHLY_ALLOWANCE' | 'EMPLOYEE_ALLOCATION';

export interface Account {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  tin: string | null;
  creditLimitMinor: number | null;
  notes: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  agreements?: number;
  activeAgreements?: number;
}

export interface Agreement {
  id: string;
  accountId: string;
  name: string;
  model: AgreementModel;
  status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'ENDED';
  startsOn: string | null;
  endsOn: string | null;
  branchIds: string[];
  billingBasis: 'REDEEMED_AMOUNT' | 'FACE_VALUE';
  paymentTermsDays: number;
  unusedValuePolicy: 'KEEP_LIABILITY' | 'REFUND_COMPANY' | 'RELEASE_TO_INCOME';
  allowanceMinor: number | null;
  allowanceCarryOver: boolean;
  creditLimitMinor: number | null;
  accountingNote: string | null;
  rulesReviewedAt: string | null;
}

export interface Summary {
  prepaidReceivedMinor: number;
  prepaidRefundedMinor: number;
  prepaidReleasedMinor: number;
  adjustmentsMinor: number;
  prepaidHeldMinor: number;
  prepaidUnappliedMinor: number;
  usedMinor: number;
  unbilledMinor: number;
  billedMinor: number;
  paidMinor: number;
  owedMinor: number;
  overdueMinor: number;
  outstandingVoucherValueMinor: number;
  expiredVoucherValueMinor: number;
  issuedVoucherValueMinor: number;
  vouchers: number;
  flaggedRedemptions: number;
}

export interface AgreementDetail extends Agreement {
  accountName: string;
  rulesReviewed: boolean;
  campaigns: { id: string; name: string; kind: string; status: string }[];
  summary: Summary;
}

export interface Employee {
  id: string;
  employeeRef: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'ERASED';
}

export interface Settlement {
  id: string;
  agreementId: string;
  number: string;
  periodFrom: string;
  periodTo: string;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';
  redemptions: number;
  redeemedMinor: number;
  faceValueMinor: number;
  billedMinor: number;
  prepaidAppliedMinor: number;
  dueMinor: number;
  dueOn: string | null;
  issuedAt: string | null;
  paidAt: string | null;
  note: string | null;
  agreementName?: string | null;
  accountName?: string | null;
}

export interface Transaction {
  id: string;
  type: string;
  amountMinor: number;
  occurredOn: string;
  reference: string | null;
  note: string | null;
  settlementId: string | null;
}

export const MODEL_TEXT: Record<AgreementModel, string> = {
  PREPAID: 'Prepaid: the company pays first, employees spend it',
  POSTPAID: 'Pay later: the company is billed for what was used',
  MONTHLY_ALLOWANCE: 'Monthly allowance per employee',
  EMPLOYEE_ALLOCATION: 'Amounts given to chosen employees',
};
export const MODEL_SHORT: Record<AgreementModel, string> = { PREPAID: 'Prepaid', POSTPAID: 'Pay later', MONTHLY_ALLOWANCE: 'Monthly allowance', EMPLOYEE_ALLOCATION: 'Employee amounts' };
export const UNUSED_TEXT: Record<Agreement['unusedValuePolicy'], string> = {
  KEEP_LIABILITY: 'Keep it as money owed to the company (decide later)',
  REFUND_COMPANY: 'Refund it to the company',
  RELEASE_TO_INCOME: 'Count it as income (check with your accountant)',
};
export const TX_TEXT: Record<string, string> = { DEPOSIT: 'Money received', REFUND: 'Refunded to the company', ADJUSTMENT: 'Correction', RELEASE: 'Released to income', PAYMENT: 'Statement paid' };

export const SETTLEMENT_TONE: Record<Settlement['status'], 'neutral' | 'info' | 'success' | 'danger'> = { DRAFT: 'neutral', ISSUED: 'info', PAID: 'success', VOID: 'danger' };

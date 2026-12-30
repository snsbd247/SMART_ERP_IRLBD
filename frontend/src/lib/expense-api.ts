/**
 * Expense claims and petty cash API. Rows are read through the generic table
 * API; filing, paying out and every cash movement go through the server so the
 * petty cash balance is always the server's own figure.
 */
import { getApiBaseUrl, getLaravelAuthHeaders } from "@/lib/laravel-auth";

const API_BASE = getApiBaseUrl() || "";

export interface ExpenseClaim {
  id: string;
  claim_no: string;
  claim_date: string;
  employee_id: string | null;
  employee_name: string | null;
  department: string | null;
  purpose: string | null;
  total_amount: string | number;
  advance_adjustment: string | number;
  payable_amount: string | number;
  paid_amount: string | number;
  status: string;
  fund_id: string | null;
  paid_at: string | null;
  remarks: string | null;
  created_at: string | null;
}

export interface ExpenseClaimItem {
  id: string;
  expense_date: string | null;
  expense_head: string | null;
  description: string | null;
  bill_no: string | null;
  amount: string | number;
  vat_amount: string | number;
  attachment_url: string | null;
}

export interface PettyCashTransaction {
  id: string;
  txn_no: string;
  fund_id: string;
  txn_date: string;
  txn_type: string;
  amount: string | number;
  balance_after: string | number;
  expense_head: string | null;
  description: string | null;
  reference_no: string | null;
  claim_id: string | null;
}

export interface ExpenseClaimDetail {
  claim: ExpenseClaim;
  items: ExpenseClaimItem[];
  payments: PettyCashTransaction[];
}

export interface PettyCashFundRow {
  id: string;
  name: string;
  custodian_name: string | null;
  float_amount: string | number;
  balance: string | number;
  spent: number;
  is_active: boolean | number;
}

export interface NewExpenseClaim {
  claim_date: string;
  employee_id?: string | null;
  employee_name?: string | null;
  department?: string | null;
  purpose?: string | null;
  advance_adjustment?: number | null;
  remarks?: string | null;
  items: Array<{
    expense_date?: string | null;
    expense_head?: string | null;
    account_id?: string | null;
    description?: string | null;
    bill_no?: string | null;
    amount: number;
    vat_amount?: number | null;
    attachment_url?: string | null;
  }>;
}

async function apiCall(url: string, options: RequestInit = {}) {
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...getLaravelAuthHeaders(), ...(options.headers || {}) },
  });
  const json = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
  if (!res.ok) {
    const validationMessages =
      json?.errors && typeof json.errors === "object" && !Array.isArray(json.errors)
        ? Object.entries(json.errors).flatMap(([field, value]) =>
            Array.isArray(value) ? value.map((v) => `${field}: ${v}`) : [`${field}: ${String(value)}`])
        : [];
    throw new Error([json.message || `HTTP ${res.status}`, ...validationMessages].filter(Boolean).join("\n"));
  }
  return json;
}

export const PETTY_CASH_TYPES = [
  { value: "replenish", label: "Replenish (money in)" },
  { value: "payment", label: "Payment (money out)" },
  { value: "return", label: "Return to accounts" },
];

export async function createExpenseClaim(body: NewExpenseClaim): Promise<ExpenseClaimDetail> {
  const r = await apiCall(`/v1/expense-claims`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getExpenseClaim(id: string): Promise<ExpenseClaimDetail> {
  const r = await apiCall(`/v1/expense-claims/${encodeURIComponent(id)}`);
  return r.data;
}

export async function payExpenseClaim(
  id: string,
  body: { fund_id: string; payment_date: string; reference_no?: string | null },
): Promise<ExpenseClaimDetail> {
  const r = await apiCall(`/v1/expense-claims/${encodeURIComponent(id)}/pay`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function recordPettyCashEntry(body: {
  fund_id: string;
  txn_date: string;
  txn_type: string;
  amount: number;
  expense_head?: string | null;
  description?: string | null;
  reference_no?: string | null;
}): Promise<{ transaction: PettyCashTransaction; fund: PettyCashFundRow }> {
  const r = await apiCall(`/v1/petty-cash/entries`, { method: "POST", body: JSON.stringify(body) });
  return r.data;
}

export async function getPettyCashSummary(): Promise<PettyCashFundRow[]> {
  const r = await apiCall(`/v1/petty-cash/summary`);
  return r.data || [];
}

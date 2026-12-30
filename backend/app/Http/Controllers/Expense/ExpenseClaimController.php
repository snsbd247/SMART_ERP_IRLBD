<?php

namespace App\Http\Controllers\Expense;

use App\Http\Controllers\BaseController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Expense claims and petty cash. An employee files a claim with its bills,
 * accounts approves it from the inbox, and the payment is made from a petty
 * cash box whose running balance is kept here, never in the browser.
 */
class ExpenseClaimController extends BaseController
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'claim_date' => ['required', 'date'],
            'employee_id' => ['nullable', 'string', 'max:36'],
            'employee_name' => ['nullable', 'string', 'max:150'],
            'department' => ['nullable', 'string', 'max:150'],
            'purpose' => ['nullable', 'string', 'max:300'],
            'advance_adjustment' => ['nullable', 'numeric', 'min:0'],
            'branch_id' => ['nullable', 'string', 'max:36'],
            'remarks' => ['nullable', 'string', 'max:500'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.expense_date' => ['nullable', 'date'],
            'items.*.expense_head' => ['nullable', 'string', 'max:150'],
            'items.*.account_id' => ['nullable', 'string', 'max:36'],
            'items.*.description' => ['nullable', 'string', 'max:300'],
            'items.*.bill_no' => ['nullable', 'string', 'max:100'],
            'items.*.amount' => ['required', 'numeric', 'min:0'],
            'items.*.vat_amount' => ['nullable', 'numeric', 'min:0'],
            'items.*.attachment_url' => ['nullable', 'string', 'max:512'],
        ]);

        $total = 0.0;
        foreach ($data['items'] as $item) {
            $total += (float) $item['amount'] + (float) ($item['vat_amount'] ?? 0);
        }
        $advance = (float) ($data['advance_adjustment'] ?? 0);
        if ($advance > $total + 0.0001) {
            return $this->error('The advance adjustment cannot be more than the claimed amount.', 422);
        }

        $user = $request->user();
        $id = (string) Str::uuid();

        DB::transaction(function () use ($id, $data, $total, $advance, $user) {
            DB::table('expense_claims')->insert([
                'id' => $id,
                'claim_no' => $this->nextNumber('expense_claims', 'claim_no', 'EXP'),
                'claim_date' => $data['claim_date'],
                'employee_id' => $data['employee_id'] ?? null,
                'employee_name' => ($data['employee_name'] ?? null) ?: ($user?->name ?? null),
                'department' => $data['department'] ?? null,
                'purpose' => $data['purpose'] ?? null,
                'total_amount' => round($total, 2),
                'advance_adjustment' => round($advance, 2),
                'payable_amount' => round($total - $advance, 2),
                'paid_amount' => 0,
                'status' => 'pending',
                'branch_id' => $data['branch_id'] ?? null,
                'created_by' => $user?->id,
                'remarks' => $data['remarks'] ?? null,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach ($data['items'] as $item) {
                DB::table('expense_claim_items')->insert([
                    'id' => (string) Str::uuid(),
                    'claim_id' => $id,
                    'expense_date' => $item['expense_date'] ?? null,
                    'expense_head' => $item['expense_head'] ?? null,
                    'account_id' => $item['account_id'] ?? null,
                    'description' => $item['description'] ?? null,
                    'bill_no' => $item['bill_no'] ?? null,
                    'amount' => $item['amount'],
                    'vat_amount' => $item['vat_amount'] ?? 0,
                    'attachment_url' => $item['attachment_url'] ?? null,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });

        return $this->created($this->claim($id), 'Claim filed and sent for approval.');
    }

    public function show(string $id)
    {
        $data = $this->claim($id);

        return $data['claim'] ? $this->success($data) : $this->error('Claim not found.', 404);
    }

    public function approve(Request $request, string $id)
    {
        return $this->decide($request, $id, 'approved');
    }

    public function reject(Request $request, string $id)
    {
        return $this->decide($request, $id, 'rejected');
    }

    private function decide(Request $request, string $id, string $status)
    {
        $row = DB::table('expense_claims')->where('id', $id)->first();
        if (!$row) {
            return $this->error('Claim not found.', 404);
        }
        if ($row->status !== 'pending') {
            return $this->error('This claim is already ' . $row->status . '.', 422);
        }

        $user = $request->user();
        DB::table('expense_claims')->where('id', $id)->update([
            'status' => $status,
            'approved_by' => $status === 'approved' ? $user?->id : null,
            'approved_at' => $status === 'approved' ? now() : null,
            'remarks' => $request->input('note') ?: $row->remarks,
            'updated_at' => now(),
        ]);

        return $this->success($this->claim($id), 'Claim ' . $status . '.');
    }

    /** The approved claim is paid out of a petty cash box. */
    public function pay(Request $request, string $id)
    {
        $data = $request->validate([
            'fund_id' => ['required', 'string', 'max:36'],
            'payment_date' => ['required', 'date'],
            'reference_no' => ['nullable', 'string', 'max:100'],
        ]);

        $row = DB::table('expense_claims')->where('id', $id)->first();
        if (!$row) {
            return $this->error('Claim not found.', 404);
        }
        if ($row->status !== 'approved') {
            return $this->error('Only an approved claim can be paid; this one is ' . $row->status . '.', 422);
        }

        $fund = DB::table('petty_cash_funds')->where('id', $data['fund_id'])->first();
        if (!$fund) {
            return $this->error('Petty cash fund not found.', 404);
        }

        $amount = (float) $row->payable_amount;
        if ($amount > (float) $fund->balance + 0.0001) {
            return $this->error('The petty cash balance is not enough for this payment.', 422);
        }

        $user = $request->user();
        DB::transaction(function () use ($id, $row, $fund, $data, $amount, $user) {
            $balance = round((float) $fund->balance - $amount, 2);

            DB::table('petty_cash_transactions')->insert([
                'id' => (string) Str::uuid(),
                'txn_no' => $this->nextNumber('petty_cash_transactions', 'txn_no', 'PC'),
                'fund_id' => $fund->id,
                'txn_date' => $data['payment_date'],
                'txn_type' => 'payment',
                'amount' => $amount,
                'balance_after' => $balance,
                'description' => 'Expense claim ' . $row->claim_no,
                'reference_no' => $data['reference_no'] ?? null,
                'claim_id' => $id,
                'branch_id' => $row->branch_id,
                'created_by' => $user?->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('petty_cash_funds')->where('id', $fund->id)->update([
                'balance' => $balance,
                'updated_at' => now(),
            ]);

            DB::table('expense_claims')->where('id', $id)->update([
                'status' => 'paid',
                'fund_id' => $fund->id,
                'paid_amount' => $amount,
                'paid_at' => now(),
                'updated_at' => now(),
            ]);
        });

        return $this->success($this->claim($id), 'Claim paid from petty cash.');
    }

    /** Money put into or taken back out of a petty cash box. */
    public function pettyCashEntry(Request $request)
    {
        $data = $request->validate([
            'fund_id' => ['required', 'string', 'max:36'],
            'txn_date' => ['required', 'date'],
            'txn_type' => ['required', 'string', 'in:replenish,payment,return'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'expense_head' => ['nullable', 'string', 'max:150'],
            'account_id' => ['nullable', 'string', 'max:36'],
            'description' => ['nullable', 'string', 'max:300'],
            'reference_no' => ['nullable', 'string', 'max:100'],
        ]);

        $fund = DB::table('petty_cash_funds')->where('id', $data['fund_id'])->first();
        if (!$fund) {
            return $this->error('Petty cash fund not found.', 404);
        }

        $amount = (float) $data['amount'];
        $signed = $data['txn_type'] === 'replenish' ? $amount : -$amount;
        $balance = round((float) $fund->balance + $signed, 2);
        if ($balance < -0.0001) {
            return $this->error('The petty cash balance is not enough for this entry.', 422);
        }

        $user = $request->user();
        $id = (string) Str::uuid();

        DB::transaction(function () use ($id, $data, $fund, $amount, $balance, $user) {
            DB::table('petty_cash_transactions')->insert([
                'id' => $id,
                'txn_no' => $this->nextNumber('petty_cash_transactions', 'txn_no', 'PC'),
                'fund_id' => $fund->id,
                'txn_date' => $data['txn_date'],
                'txn_type' => $data['txn_type'],
                'amount' => $amount,
                'balance_after' => $balance,
                'expense_head' => $data['expense_head'] ?? null,
                'account_id' => $data['account_id'] ?? null,
                'description' => $data['description'] ?? null,
                'reference_no' => $data['reference_no'] ?? null,
                'branch_id' => $fund->branch_id,
                'created_by' => $user?->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            DB::table('petty_cash_funds')->where('id', $fund->id)->update([
                'balance' => $balance,
                'updated_at' => now(),
            ]);
        });

        return $this->created([
            'transaction' => DB::table('petty_cash_transactions')->where('id', $id)->first(),
            'fund' => DB::table('petty_cash_funds')->where('id', $fund->id)->first(),
        ], 'Petty cash entry recorded.');
    }

    /** Every box with its balance and what it has spent. */
    public function pettyCashSummary()
    {
        $funds = DB::table('petty_cash_funds')->whereNull('deleted_at')->orderBy('name')->get();
        $spent = DB::table('petty_cash_transactions')
            ->select('fund_id', DB::raw("SUM(CASE WHEN txn_type = 'replenish' THEN 0 ELSE amount END) as spent"))
            ->groupBy('fund_id')
            ->pluck('spent', 'fund_id');

        return $this->success($funds->map(fn ($f) => [
            'id' => $f->id,
            'name' => $f->name,
            'custodian_name' => $f->custodian_name,
            'float_amount' => $f->float_amount,
            'balance' => $f->balance,
            'spent' => (float) ($spent[$f->id] ?? 0),
            'is_active' => $f->is_active,
        ]));
    }

    private function claim(string $id): array
    {
        return [
            'claim' => DB::table('expense_claims')->where('id', $id)->first(),
            'items' => DB::table('expense_claim_items')->where('claim_id', $id)->orderBy('created_at')->get(),
            'payments' => DB::table('petty_cash_transactions')->where('claim_id', $id)->orderBy('created_at')->get(),
        ];
    }

    private function nextNumber(string $table, string $column, string $prefix): string
    {
        $like = $prefix . '-' . now()->format('Ymd') . '-';
        $last = DB::table($table)->where($column, 'like', $like . '%')->max($column);
        $next = $last ? ((int) substr($last, strlen($like))) + 1 : 1;

        return $like . str_pad((string) $next, 4, '0', STR_PAD_LEFT);
    }
}

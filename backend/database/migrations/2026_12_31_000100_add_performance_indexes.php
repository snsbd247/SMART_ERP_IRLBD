<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Indexes for the query paths the live site actually runs: the ledger and
 * trial balance (voucher_entries joined to acc_vouchers), the dashboard
 * totals (chart_of_accounts by account_type), and the date/status/branch
 * filters every new paperless module list screen uses.
 *
 * Every index is added only when the table exists and the index does not,
 * so the migration is safe to re-run and safe on the sqlite test database.
 */
return new class extends Migration
{
    /** table => [index name => columns] */
    private const INDEXES = [
        // Ledger: filter by account, then join the voucher. The composite lets
        // MySQL satisfy both sides from one index instead of account_id alone.
        'voucher_entries' => [
            'voucher_entries_account_voucher_index' => ['account_id', 'voucher_id'],
        ],
        // Every report excludes cancelled vouchers and bounds a date range.
        'acc_vouchers' => [
            'acc_vouchers_status_date_index' => ['status', 'voucher_date'],
        ],
        // The dashboard plucks account ids by type four times per load.
        'chart_of_accounts' => [
            'chart_of_accounts_account_type_index' => ['account_type'],
        ],
        // The paperless module lists: newest first, by branch, soft deletes.
        'delivery_proofs' => [
            'delivery_proofs_challan_id_index' => ['challan_id'],
            'delivery_proofs_branch_created_index' => ['branch_id', 'created_at'],
        ],
        'expense_claims' => [
            'expense_claims_branch_created_index' => ['branch_id', 'created_at'],
        ],
        'customer_complaints' => [
            'customer_complaints_branch_created_index' => ['branch_id', 'created_at'],
        ],
        'gate_passes' => [
            'gate_passes_created_at_index' => ['created_at'],
        ],
        'attachments' => [
            'attachments_created_at_index' => ['created_at'],
        ],
        'audit_log' => [
            'audit_log_record_id_index' => ['record_id'],
        ],
        'grns_v2' => [
            'grns_v2_supplier_id_index' => ['supplier_id'],
            'grns_v2_branch_created_index' => ['branch_id', 'created_at'],
        ],
        'delivery_challans' => [
            'delivery_challans_branch_created_index' => ['branch_id', 'created_at'],
        ],
    ];

    public function up(): void
    {
        foreach (self::INDEXES as $table => $indexes) {
            if (!Schema::hasTable($table)) continue;
            $columns = Schema::getColumnListing($table);
            foreach ($indexes as $name => $cols) {
                if (array_diff($cols, $columns)) continue;      // column missing on this build
                if ($this->indexExists($table, $name)) continue;
                Schema::table($table, fn (Blueprint $t) => $t->index($cols, $name));
            }
        }
    }

    public function down(): void
    {
        foreach (self::INDEXES as $table => $indexes) {
            if (!Schema::hasTable($table)) continue;
            foreach (array_keys($indexes) as $name) {
                if (!$this->indexExists($table, $name)) continue;
                Schema::table($table, fn (Blueprint $t) => $t->dropIndex($name));
            }
        }
    }

    private function indexExists(string $table, string $name): bool
    {
        $connection = Schema::getConnection();
        if ($connection->getDriverName() === 'sqlite') {
            return (bool) $connection->selectOne(
                "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?", [$name]
            );
        }

        return (bool) $connection->selectOne(
            'SELECT INDEX_NAME FROM information_schema.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1',
            [$table, $name]
        );
    }
};

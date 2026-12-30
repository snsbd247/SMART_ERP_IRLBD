<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Public document verification behind the QR codes printed on gate passes,
 * delivery challans and store issue slips. A guard or a receiver scans the
 * code and sees only enough to confirm the paper is genuine: the number, the
 * date, the party and the current status. No prices, no stock, no contacts.
 */
class DocumentVerifyController extends BaseController
{
    private const DOCS = [
        'gate-pass' => [
            'table' => 'gate_passes',
            'no' => 'pass_no',
            'label' => 'Gate Pass',
            'fields' => [
                'Date' => 'pass_date',
                'Type' => 'pass_type',
                'Party' => 'party_name',
                'Vehicle' => 'vehicle_no',
                'Carried by' => 'carried_by',
                'Gate out' => 'gate_out_at',
                'Gate in' => 'gate_in_at',
            ],
            'items' => ['table' => 'gate_pass_items', 'fk' => 'gate_pass_id', 'qty' => 'qty'],
        ],
        'delivery-challan' => [
            'table' => 'delivery_challans',
            'no' => 'dc_number',
            'label' => 'Delivery Challan',
            'fields' => [
                'Date' => 'dc_date',
                'Quantity' => 'qty',
            ],
            'items' => null,
        ],
        'store-issue' => [
            'table' => 'store_issues',
            'no' => 'issue_no',
            'label' => 'Store Issue Slip',
            'fields' => [
                'Date' => 'issue_date',
                'Issued to' => 'issued_to',
                'Department' => 'department',
            ],
            'items' => ['table' => 'store_issue_items', 'fk' => 'issue_id', 'qty' => 'qty'],
        ],
    ];

    public function show(Request $request, string $type, string $number)
    {
        $cfg = self::DOCS[$type] ?? null;
        if (!$cfg) {
            return $this->error('Unknown document type.', 404);
        }
        if (!\Schema::hasTable($cfg['table'])) {
            return $this->error('Document not found.', 404);
        }

        $row = DB::table($cfg['table'])->where($cfg['no'], $number)->first();
        if (!$row) {
            return $this->error('Document not found.', 404);
        }

        $details = [];
        foreach ($cfg['fields'] as $label => $column) {
            if (property_exists($row, $column) && $row->$column !== null && $row->$column !== '') {
                $details[] = ['label' => $label, 'value' => (string) $row->$column];
            }
        }

        $lineCount = null;
        $totalQty = null;
        if ($cfg['items'] && \Schema::hasTable($cfg['items']['table'])) {
            $lines = DB::table($cfg['items']['table'])->where($cfg['items']['fk'], $row->id);
            $lineCount = (clone $lines)->count();
            $totalQty = (float) (clone $lines)->sum($cfg['items']['qty']);
        }

        $company = DB::table('company_settings')->first();

        return $this->success([
            'doc_type' => $cfg['label'],
            'number' => (string) $row->{$cfg['no']},
            'status' => (string) ($row->status ?? 'unknown'),
            'details' => $details,
            'line_count' => $lineCount,
            'total_qty' => $totalQty,
            'company_name' => $company->company_name ?? null,
            'company_logo_url' => $company->company_logo_url ?? null,
            'verified_at' => now()->toIso8601String(),
        ]);
    }
}

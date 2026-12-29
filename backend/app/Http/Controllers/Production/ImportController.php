<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ItemMaster;
use App\Models\ProdCycleTime;
use App\Models\ProdMachine;
use App\Models\ProdMould;
use App\Models\ProdSection;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * CSV import of production master data, so the factory list can be loaded in one
 * go instead of being typed row by row. Rows are matched on `code`, so re-running
 * the same file updates instead of duplicating.
 */
class ImportController extends BaseController
{
    /** The header each import expects, for the download-a-template button. */
    public function template(string $kind)
    {
        $headers = [
            'machines' => ['code', 'name', 'machine_class', 'machine_type', 'section_name', 'status', 'notes'],
            'moulds' => ['code', 'name', 'ownership', 'customer_code', 'cavity_count', 'product_code', 'status', 'notes'],
            'cycle-times' => ['machine_code', 'mould_code', 'product_code', 'cycle_seconds', 'cavity_override'],
        ];

        if (! isset($headers[$kind])) {
            return $this->error('Unknown import type.', 422);
        }

        return $this->success(['headers' => $headers[$kind]]);
    }

    public function machines(Request $request)
    {
        return $this->run($request, function (array $row) {
            $class = strtolower(trim($row['machine_class'] ?? ''));
            $type = strtolower(trim($row['machine_type'] ?? ''));

            if (! in_array($class, ['moulding', 'printing'], true)) {
                throw new \RuntimeException("machine_class must be moulding or printing, got '{$class}'.");
            }
            if (! in_array($type, ['ebm', 'ibm', 'injection', 'printing'], true)) {
                throw new \RuntimeException("machine_type must be ebm, ibm, injection or printing, got '{$type}'.");
            }

            $sectionId = null;
            if (! empty($row['section_name'])) {
                $section = ProdSection::where('name', trim($row['section_name']))->first();
                if (! $section) {
                    throw new \RuntimeException("Section '{$row['section_name']}' was not found.");
                }
                $sectionId = $section->id;
            }

            ProdMachine::updateOrCreate(
                ['code' => trim($row['code'])],
                [
                    'name' => trim($row['name']),
                    'machine_class' => $class,
                    'machine_type' => $type,
                    'section_id' => $sectionId,
                    'status' => trim($row['status'] ?? '') ?: 'running',
                    'notes' => $row['notes'] ?? null,
                ]
            );
        });
    }

    public function moulds(Request $request)
    {
        return $this->run($request, function (array $row) {
            $ownership = strtolower(trim($row['ownership'] ?? 'own')) ?: 'own';
            if (! in_array($ownership, ['own', 'customer'], true)) {
                throw new \RuntimeException("ownership must be own or customer, got '{$ownership}'.");
            }

            $customerId = null;
            if (! empty($row['customer_code'])) {
                $customerId = DB::table('customers')
                    ->where('code', trim($row['customer_code']))
                    ->value('id');
                if (! $customerId) {
                    throw new \RuntimeException("Customer '{$row['customer_code']}' was not found.");
                }
            }
            if ($ownership === 'customer' && ! $customerId) {
                throw new \RuntimeException('A customer-owned mould needs a customer_code.');
            }

            ProdMould::updateOrCreate(
                ['code' => trim($row['code'])],
                [
                    'name' => trim($row['name']),
                    'ownership' => $ownership,
                    'customer_id' => $customerId,
                    'cavity_count' => max(1, (int) ($row['cavity_count'] ?? 1)),
                    'product_id' => $this->itemId($row['product_code'] ?? null),
                    'status' => trim($row['status'] ?? '') ?: 'running',
                    'notes' => $row['notes'] ?? null,
                ]
            );
        });
    }

    public function cycleTimes(Request $request)
    {
        return $this->run($request, function (array $row) {
            $seconds = (float) ($row['cycle_seconds'] ?? 0);
            if ($seconds <= 0) {
                throw new \RuntimeException('cycle_seconds must be greater than zero.');
            }

            $machineId = null;
            if (! empty($row['machine_code'])) {
                $machineId = ProdMachine::where('code', trim($row['machine_code']))->value('id');
                if (! $machineId) {
                    throw new \RuntimeException("Machine '{$row['machine_code']}' was not found.");
                }
            }

            $mouldId = null;
            if (! empty($row['mould_code'])) {
                $mouldId = ProdMould::where('code', trim($row['mould_code']))->value('id');
                if (! $mouldId) {
                    throw new \RuntimeException("Mould '{$row['mould_code']}' was not found.");
                }
            }

            $productId = $this->itemId($row['product_code'] ?? null);

            if (! $mouldId && ! $productId) {
                throw new \RuntimeException('A cycle time needs either a mould_code (moulding) or a product_code (printing).');
            }

            ProdCycleTime::updateOrCreate(
                ['machine_id' => $machineId, 'mould_id' => $mouldId, 'product_id' => $productId],
                [
                    'cycle_seconds' => $seconds,
                    'cavity_override' => ! empty($row['cavity_override']) ? (int) $row['cavity_override'] : null,
                    'is_active' => true,
                ]
            );
        });
    }

    // ───────────────────────── helpers ──────────────────────────

    private function itemId(?string $code): ?string
    {
        if (! $code || trim($code) === '') {
            return null;
        }
        $id = ItemMaster::where('item_code', trim($code))->value('id');
        if (! $id) {
            throw new \RuntimeException("Product '{$code}' was not found in the item master.");
        }

        return $id;
    }

    /**
     * Run `$handler` over every row of the posted `rows` array. Nothing is saved
     * unless every row is good, so a bad file never leaves half the list loaded.
     */
    private function run(Request $request, callable $handler)
    {
        $data = $request->validate([
            'rows' => ['required', 'array', 'min:1'],
            'rows.*' => ['array'],
        ]);

        $errors = [];
        $saved = 0;

        DB::beginTransaction();
        try {
            foreach ($data['rows'] as $i => $row) {
                $row = array_change_key_case(array_map(
                    fn ($v) => is_string($v) ? trim($v) : $v,
                    $row
                ));

                if (empty(array_filter($row, fn ($v) => $v !== null && $v !== ''))) {
                    continue; // blank line
                }

                try {
                    $handler($row);
                    $saved++;
                } catch (\Throwable $e) {
                    $errors[] = ['row' => $i + 2, 'message' => $e->getMessage()];
                }
            }

            if ($errors) {
                DB::rollBack();

                return $this->error('The file has errors; nothing was imported.', 422, $errors);
            }

            DB::commit();
        } catch (\Throwable $e) {
            DB::rollBack();

            return $this->error($e->getMessage(), 422);
        }

        return $this->success(['imported' => $saved]);
    }
}

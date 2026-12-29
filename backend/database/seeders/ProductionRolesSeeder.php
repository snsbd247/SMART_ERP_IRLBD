<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Roles for the production module. Permissions in this app are per module, so
 * these three differ only in how much of `manufacturing` they may touch; who may
 * file for which section/shift is decided by the prod_shift_incharges mapping.
 *
 * Idempotent: an existing role keeps its id and only gets its permission row
 * refreshed, so re-running this on live changes no user assignment.
 */
class ProductionRolesSeeder extends Seeder
{
    public function run(): void
    {
        $roles = [
            ['Production In-charge', 'Files shift production entries for his own section and shift.', 1, 1, 0, 0],
            ['Production Manager', 'Reviews and approves production entries and receives.', 1, 1, 1, 0],
            ['Store Keeper (FG)', 'Receives finished goods into the store and books raw-material consumption.', 1, 1, 1, 0],
        ];

        foreach ($roles as [$name, $desc, $view, $add, $edit, $delete]) {
            $role = DB::table('custom_roles')->where('name', $name)->first();

            if ($role) {
                $roleId = $role->id;
            } else {
                $roleId = (string) Str::uuid();
                DB::table('custom_roles')->insert([
                    'id' => $roleId,
                    'name' => $name,
                    'description' => $desc,
                    'created_at' => now(),
                ]);
            }

            $perm = [
                'module' => 'manufacturing',
                'can_view' => $view,
                'can_add' => $add,
                'can_edit' => $edit,
                'can_delete' => $delete,
            ];

            $existing = DB::table('role_permissions')
                ->where('custom_role_id', $roleId)
                ->where('module', 'manufacturing')
                ->first();

            if ($existing) {
                DB::table('role_permissions')->where('id', $existing->id)->update($perm);
            } else {
                DB::table('role_permissions')->insert($perm + [
                    'id' => (string) Str::uuid(),
                    'custom_role_id' => $roleId,
                ]);
            }
        }
    }
}

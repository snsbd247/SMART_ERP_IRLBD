<?php

namespace Database\Seeders;

use App\Models\ProdSection;
use App\Models\ProdShift;
use Illuminate\Database\Seeder;

class ProductionBaselineSeeder extends Seeder
{
    public function run(): void
    {
        $shifts = [
            ['code' => 'DAY',   'name' => 'Day Shift',   'start_time' => '08:00:00', 'end_time' => '20:00:00'],
            ['code' => 'NIGHT', 'name' => 'Night Shift', 'start_time' => '20:00:00', 'end_time' => '08:00:00'],
        ];
        foreach ($shifts as $s) {
            ProdShift::firstOrCreate(['code' => $s['code']], $s + ['is_active' => true]);
        }

        $sections = [
            ['code' => 'BLOW', 'name' => 'Blow Moulding (EBM + IBM)'],
            ['code' => 'INJ',  'name' => 'Injection Moulding'],
            ['code' => 'PRN',  'name' => 'Printing'],
        ];
        foreach ($sections as $s) {
            ProdSection::firstOrCreate(['code' => $s['code']], $s + ['is_active' => true]);
        }
    }
}

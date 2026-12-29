<?php

namespace App\Http\Controllers\Production;

use App\Http\Controllers\BaseController;
use App\Models\ProdShift;
use Illuminate\Http\Request;

class ShiftController extends BaseController
{
    public function index()
    {
        return $this->success(ProdShift::orderBy('start_time')->get());
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'code' => 'required|string|max:20|unique:prod_shifts,code',
            'name' => 'required|string|max:100',
            'start_time' => 'nullable|date_format:H:i',
            'end_time' => 'nullable|date_format:H:i',
            'is_active' => 'boolean',
        ]);

        return $this->created(ProdShift::create($data), 'Shift created');
    }

    public function update(Request $request, $id)
    {
        $shift = ProdShift::findOrFail($id);
        $shift->update($request->validate([
            'code' => "sometimes|string|max:20|unique:prod_shifts,code,{$id}",
            'name' => 'sometimes|string|max:100',
            'start_time' => 'nullable|date_format:H:i',
            'end_time' => 'nullable|date_format:H:i',
            'is_active' => 'boolean',
        ]));

        return $this->success($shift->fresh(), 'Shift updated');
    }

    public function destroy($id)
    {
        ProdShift::findOrFail($id)->delete();

        return $this->success(null, 'Shift deleted');
    }
}

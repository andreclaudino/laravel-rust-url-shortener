<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Setting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

class SettingsController extends Controller
{
    public function show(): JsonResponse
    {
        return response()->json(['data' => $this->current()]);
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'site_title' => ['required', 'string', 'max:120'],
            'redirect_status' => ['required', 'integer', 'in:301,302'],
            'analytics_retention_days' => ['required', 'integer', 'min:1', 'max:3650'],
        ]);

        $setting = $this->current();
        $setting->update($data);

        Cache::forget('settings:redirect_status');

        return response()->json(['data' => $setting->refresh()]);
    }

    private function current(): Setting
    {
        return Setting::query()->orderBy('id')->first()
            ?? Setting::create([
                'site_title' => 'LinkShort',
                'redirect_status' => 302,
                'analytics_retention_days' => 90,
            ]);
    }
}

<?php

use App\Http\Controllers\Api\LinkController;
use App\Http\Controllers\Api\SettingsController;
use App\Http\Controllers\Api\StatsController;
use Illuminate\Support\Facades\Route;

Route::middleware('admin.token')->prefix('admin')->group(function () {
    Route::get('links', [LinkController::class, 'index']);
    Route::post('links', [LinkController::class, 'store']);
    Route::get('links/{link}', [LinkController::class, 'show']);
    Route::match(['put', 'patch'], 'links/{link}', [LinkController::class, 'update']);
    Route::delete('links/{link}', [LinkController::class, 'destroy']);

    Route::get('stats/overview', [StatsController::class, 'overview']);

    Route::get('settings', [SettingsController::class, 'show']);
    Route::put('settings', [SettingsController::class, 'update']);
});

Route::get('version', fn () => ['laravel' => app()->version()]);

<?php

namespace App\Http\Controllers;

use App\Jobs\RecordClick;
use App\Models\Link;
use App\Models\Setting;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

class RedirectController extends Controller
{
    public function __invoke(Request $request, string $code): RedirectResponse
    {
        $link = Cache::remember("link:{$code}", 600, function () use ($code) {
            $link = Link::where('code', $code)->first();

            return $link && $link->is_active
                ? ['id' => $link->id, 'target_url' => $link->target_url]
                : null;
        });

        if (! $link) {
            abort(404);
        }

        RecordClick::dispatch($link['id'], $request->headers->get('referer'), now());

        $status = (int) Cache::remember('settings:redirect_status', 60, function () {
            return Setting::query()->orderBy('id')->value('redirect_status') ?? 302;
        });

        if (! in_array($status, [301, 302], true)) {
            $status = 302;
        }

        return redirect()->away($link['target_url'], $status);
    }
}

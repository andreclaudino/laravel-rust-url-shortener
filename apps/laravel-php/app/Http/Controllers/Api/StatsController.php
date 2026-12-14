<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Link;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class StatsController extends Controller
{
    public function overview(): JsonResponse
    {
        $driver = DB::connection()->getDriverName();
        $dayExpression = $driver === 'pgsql'
            ? "to_char(clicked_at, 'YYYY-MM-DD')"
            : "strftime('%Y-%m-%d', clicked_at)";

        $clicksPerDay = DB::table('click_events')
            ->where('clicked_at', '>=', now()->subDays(14))
            ->selectRaw("{$dayExpression} as day, COUNT(*) as clicks")
            ->groupByRaw($dayExpression)
            ->orderBy('day')
            ->get()
            ->map(fn ($row) => ['day' => $row->day, 'clicks' => (int) $row->clicks])
            ->all();

        $topLinks = DB::table('links as l')
            ->join('click_events as c', 'c.link_id', '=', 'l.id')
            ->select(['l.id', 'l.code', 'l.target_url'])
            ->selectRaw('COUNT(c.id) as clicks')
            ->groupBy('l.id', 'l.code', 'l.target_url')
            ->orderByDesc('clicks')
            ->orderBy('l.id')
            ->limit(5)
            ->get()
            ->map(fn ($row) => [
                'id' => (int) $row->id,
                'code' => $row->code,
                'target_url' => $row->target_url,
                'clicks' => (int) $row->clicks,
            ])
            ->all();

        $referrerExpression = "COALESCE(NULLIF(referrer, ''), 'direct')";
        $topReferrers = DB::table('click_events')
            ->selectRaw("{$referrerExpression} as referrer, COUNT(*) as clicks")
            ->groupByRaw($referrerExpression)
            ->orderByDesc('clicks')
            ->orderBy('referrer')
            ->limit(5)
            ->get()
            ->map(fn ($row) => ['referrer' => $row->referrer, 'clicks' => (int) $row->clicks])
            ->all();

        return response()->json([
            'totals' => [
                'links' => Link::count(),
                'active_links' => Link::where('is_active', true)->count(),
                'clicks' => DB::table('click_events')->count(),
                'clicks_today' => DB::table('click_events')->where('clicked_at', '>=', now()->startOfDay())->count(),
            ],
            'clicks_per_day' => $clicksPerDay,
            'top_links' => $topLinks,
            'top_referrers' => $topReferrers,
        ]);
    }
}

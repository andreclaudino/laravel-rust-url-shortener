<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Link;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class LinkController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'search' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);

        $perPage = (int) ($validated['per_page'] ?? 20);
        $query = Link::query()->orderByDesc('id');

        $search = trim((string) ($validated['search'] ?? ''));
        if ($search !== '') {
            $like = '%'.addcslashes($search, '\\%_').'%';
            $query->where(function ($query) use ($like) {
                $query->whereLike('code', $like, caseSensitive: false)
                    ->orWhereLike('target_url', $like, caseSensitive: false)
                    ->orWhereLike('title', $like, caseSensitive: false);
            });
        }

        $links = $query->paginate($perPage);

        return response()->json([
            'data' => $links->items(),
            'meta' => [
                'current_page' => $links->currentPage(),
                'per_page' => $links->perPage(),
                'last_page' => $links->lastPage(),
                'total' => $links->total(),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'target_url' => ['required', 'string', 'max:2048', 'url:http,https'],
            'code' => ['nullable', 'string', 'alpha_dash', 'min:3', 'max:64', 'unique:links,code'],
            'title' => ['nullable', 'string', 'max:255'],
        ]);

        $code = isset($data['code']) ? strtolower($data['code']) : $this->generateCode();

        $link = Link::create([
            'code' => $code,
            'target_url' => $data['target_url'],
            'title' => $data['title'] ?? null,
            'is_active' => true,
        ]);

        return response()->json(['data' => $link], 201);
    }

    public function show(Link $link): JsonResponse
    {
        return response()->json(['data' => $link]);
    }

    public function update(Request $request, Link $link): JsonResponse
    {
        $data = $request->validate([
            'target_url' => ['sometimes', 'required', 'string', 'max:2048', 'url:http,https'],
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $previousCode = $link->code;
        $link->fill($data)->save();

        Cache::forget("link:{$previousCode}");

        return response()->json(['data' => $link->refresh()]);
    }

    public function destroy(Link $link): JsonResponse
    {
        Cache::forget("link:{$link->code}");
        $link->delete();

        return response()->json(null, 204);
    }

    private function generateCode(): string
    {
        do {
            $code = Str::lower(Str::random(7));
        } while (Link::where('code', $code)->exists());

        return $code;
    }
}

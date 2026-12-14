<?php

namespace Tests\Feature;

use App\Jobs\RecordClick;
use App\Models\Link;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class ApiTest extends TestCase
{
    use RefreshDatabase;

    private const TOKEN = 'dev-admin-token';

    public function test_admin_endpoints_require_the_admin_token(): void
    {
        $this->getJson('/api/admin/links')->assertUnauthorized();
        $this->getJson('/api/admin/links', ['X-Admin-Token' => 'wrong'])->assertUnauthorized();
    }

    public function test_admins_can_create_list_update_and_delete_links(): void
    {
        $headers = ['X-Admin-Token' => self::TOKEN];

        $created = $this->postJson('/api/admin/links', [
            'target_url' => 'https://example.com/launch',
            'code' => 'launch',
            'title' => 'Launch page',
        ], $headers)->assertCreated()->assertJsonPath('data.code', 'launch');

        $id = $created->json('data.id');
        $this->assertDatabaseHas('links', ['code' => 'launch', 'is_active' => true]);

        $this->getJson('/api/admin/links?search=launch', $headers)
            ->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('data.0.code', 'launch');

        $this->putJson("/api/admin/links/{$id}", ['title' => 'Updated', 'is_active' => false], $headers)
            ->assertOk()
            ->assertJsonPath('data.title', 'Updated')
            ->assertJsonPath('data.is_active', false);

        $this->deleteJson("/api/admin/links/{$id}", [], $headers)->assertNoContent();
        $this->assertDatabaseMissing('links', ['id' => $id]);
    }

    public function test_invalid_link_input_returns_validation_errors(): void
    {
        $this->postJson('/api/admin/links', [
            'target_url' => 'not-a-url',
            'code' => 'Bad Code!',
        ], ['X-Admin-Token' => self::TOKEN])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['target_url', 'code']);
    }

    public function test_redirects_known_links_and_queues_the_click(): void
    {
        Queue::fake();

        Link::create([
            'code' => 'gothere',
            'target_url' => 'https://example.com/target',
            'is_active' => true,
        ]);

        $this->withHeaders(['referer' => 'https://news.ycombinator.com/'])
            ->get('/gothere')
            ->assertStatus(302)
            ->assertRedirect('https://example.com/target');

        Queue::assertPushed(RecordClick::class, fn (RecordClick $job) => $job->referrer === 'https://news.ycombinator.com/');

        $this->get('/missing-code')->assertNotFound();
    }

    public function test_inactive_links_return_not_found(): void
    {
        Link::create(['code' => 'offline', 'target_url' => 'https://example.com/', 'is_active' => false]);

        $this->get('/offline')->assertNotFound();
    }

    public function test_admins_can_update_settings(): void
    {
        $headers = ['X-Admin-Token' => self::TOKEN];

        $this->putJson('/api/admin/settings', [
            'site_title' => 'Links',
            'redirect_status' => 301,
            'analytics_retention_days' => 30,
        ], $headers)->assertOk()->assertJsonPath('data.redirect_status', 301);

        $this->getJson('/api/admin/settings', $headers)
            ->assertOk()
            ->assertJsonPath('data.site_title', 'Links');

        $this->putJson('/api/admin/settings', [
            'site_title' => '',
            'redirect_status' => 200,
            'analytics_retention_days' => 0,
        ], $headers)->assertUnprocessable()->assertJsonValidationErrors([
            'site_title', 'redirect_status', 'analytics_retention_days',
        ]);
    }

    public function test_stats_overview_returns_totals_and_series(): void
    {
        $link = Link::create(['code' => 'stats01', 'target_url' => 'https://example.com/', 'is_active' => true]);
        $link->clicks()->create(['referrer' => 'https://github.com/', 'clicked_at' => now()]);

        $this->getJson('/api/admin/stats/overview', ['X-Admin-Token' => self::TOKEN])
            ->assertOk()
            ->assertJsonPath('totals.links', 1)
            ->assertJsonPath('totals.clicks', 1)
            ->assertJsonPath('clicks_per_day.0.clicks', 1)
            ->assertJsonPath('top_links.0.code', 'stats01')
            ->assertJsonPath('top_referrers.0.referrer', 'https://github.com/');
    }
}

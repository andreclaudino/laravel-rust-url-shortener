<?php

namespace App\Jobs;

use App\Models\ClickEvent;
use DateTimeInterface;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

class RecordClick implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public function __construct(
        public int $linkId,
        public ?string $referrer,
        public DateTimeInterface $clickedAt,
    ) {}

    public function handle(): void
    {
        ClickEvent::create([
            'link_id' => $this->linkId,
            'referrer' => $this->referrer,
            'clicked_at' => $this->clickedAt,
        ]);
    }
}

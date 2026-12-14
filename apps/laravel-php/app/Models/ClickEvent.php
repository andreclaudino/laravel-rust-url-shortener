<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ClickEvent extends Model
{
    protected $fillable = ['link_id', 'referrer', 'clicked_at'];

    protected function casts(): array
    {
        return [
            'clicked_at' => 'datetime',
        ];
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Setting extends Model
{
    protected $fillable = ['site_title', 'redirect_status', 'analytics_retention_days'];

    protected function casts(): array
    {
        return [
            'redirect_status' => 'integer',
            'analytics_retention_days' => 'integer',
        ];
    }
}

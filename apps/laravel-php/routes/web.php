<?php

use Illuminate\Support\Facades\Route;

Route::redirect('/', '/admin');

Route::view('/admin', 'admin')->name('admin.dashboard');
Route::view('/admin/links', 'admin')->name('admin.links');
Route::view('/admin/settings', 'admin')->name('admin.settings');

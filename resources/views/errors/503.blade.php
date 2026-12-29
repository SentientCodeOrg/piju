@extends('errors.layout')

@section('code', '503')
@section('heading', __('errors.maintenance_heading'))
@section('body', __('errors.maintenance_body', ['app' => config('app.name')]))

<?php

namespace Tests\Feature;

use DOMDocument;
use Tests\UnitTestCase;

class RtlDocumentRootsTest extends UnitTestCase
{
    public function test_documents_emit_language_and_direction_before_client_scripts(): void
    {
        config(['inertia.ssr.enabled' => false]);
        $page = ['component' => 'Auth/Login', 'props' => [], 'url' => '/login', 'version' => null];
        foreach (['ar' => 'rtl', 'he' => 'rtl', 'fa' => 'rtl', 'en' => 'ltr'] as $locale => $direction) {
            app()->setLocale($locale);
            foreach (['inertia', 'inertia-auth', 'public.board.layout', 'errors.layout'] as $view) {
                $html = view($view, ['page' => $page, 'title' => 'Direction fixture'])->render();
                $dom = new DOMDocument();
                @$dom->loadHTML($html);
                $root = $dom->getElementsByTagName('html')->item(0);
                $this->assertSame($locale, $root->getAttribute('lang'), $view);
                $this->assertSame($direction, $root->getAttribute('dir'), $view);
            }
        }
    }
}

<?php

namespace App\Http\Controllers;

use Illuminate\Http\Response;
use Illuminate\Support\Facades\Session;

abstract class Controller
{
    //

    /**
     * Set a flash message for the next request
     *
     * ⚠️ ON `api.*` THE VERDICT STAYS ON THE REQUEST. A bearer request starts
     * no session, and `Session::save()` would write a `sessions` row per save
     * under the database driver; `settingsSaved()` reads it back from here.
     *
     * @param string $message Message text
     * @param string $type Message type (success, error, warning, info)
     */
    protected function setFlashMessage(string $message, string $type = 'success'): void
    {
        if (request()->routeIs('api.*')) {
            request()->attributes->set('flash', ['message' => $message, 'type' => $type]);

            return;
        }

        Session::put('flash', [
            'message' => $message,
            'type' => $type,
        ]);
        Session::save();
    }

    /**
     * Get flash message from session and clear it
     *
     * @return array|null ['message' => string, 'type' => string] or null
     */
    protected function getFlashMessage(): ?array
    {
        if (Session::has('flash')) {
            $flash = Session::get('flash');
            Session::forget('flash');
            return $flash;
        }

        // Also check for legacy error/success messages
        if (Session::has('error_message')) {
            $message = Session::get('error_message');
            Session::forget('error_message');
            return ['message' => $message, 'type' => 'error'];
        }

        if (Session::has('success_message')) {
            $message = Session::get('success_message');
            Session::forget('success_message');
            return ['message' => $message, 'type' => 'success'];
        }

        // Check for system info messages
        if (Session::has('system_info')) {
            $message = Session::get('system_info');
            Session::forget('system_info');
            return ['message' => $message, 'type' => 'info'];
        }

        return null;
    }

    /**
     * Redirect to a URL with a flash message
     *
     * Convenience method combining setFlashMessage() + redirect().
     *
     * @param string $url URL to redirect to
     * @param string $message Flash message text
     * @param string $type Flash message type (success, error, warning, info)
     * @param int $status HTTP status code (default: 302)
     * @return Response
     */
    protected function redirectWithFlash(string $url, string $message, string $type = 'success', int $status = 302): Response
    {
        $this->setFlashMessage($message, $type);
        return $this->redirect($url, $status);
    }

    /**
     * A path as a URL this application will serve.
     *
     * ⚠️ THE HELPER IS STILL ASKED FOR RATHER THAN INLINED, and the
     * function_exists() guard stays. Sentient OS prefixed every path with a
     * deploy-time BASE_URL because an instance could be served from a
     * subdirectory; PiJu is served from a root, so buildLocalUrl() returns
     * the path unchanged. Going through it keeps the one place that would have
     * to change if that ever stopped being true.
     *
     * @param string $path
     * @return string
     */
    protected function buildUrl(string $path): string
    {
        return function_exists('buildLocalUrl') ? buildLocalUrl($path) : $path;
    }

    /**
     * Redirect to a URL.
     *
     * ⚠️ THE SESSION IS SAVED FIRST, or the flash message set immediately
     * before this call is not there when the next request reads it.
     *
     * ⚠️ AND THE BODY IS NOT EMPTY, which looks like decoration and is not. A
     * 302 with no body makes Traefik's buffering middleware answer "no data
     * ready" — the redirect never reaches the reader and the log says nothing
     * useful. The meta refresh is the fallback for a client that ignores the
     * header.
     *
     * @param string $url
     * @param int    $status
     * @return Response
     */
    protected function redirect(string $url, int $status = 302): Response
    {
        Session::save();

        $escapedUrl = htmlspecialchars($url, ENT_QUOTES, 'UTF-8');

        $response = new Response(
            sprintf(
                '<!DOCTYPE html><html><head><meta charset="UTF-8" />'
                . '<meta http-equiv="refresh" content="0;url=\'%1$s\'" />'
                . '<title>Redirecting</title></head>'
                . '<body>Redirecting to <a href="%1$s">%1$s</a>.</body></html>',
                $escapedUrl
            ),
            $status
        );
        $response->header('Location', $url);

        return $response;
    }
}

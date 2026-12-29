<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Application Name
    |--------------------------------------------------------------------------
    |
    | This value is the name of your application, which will be used when the
    | framework needs to place the application's name in a notification or
    | other UI elements where an application name needs to be displayed.
    |
    */

    'name' => env('APP_NAME', 'Laravel'),

    /*
    |--------------------------------------------------------------------------
    | Copyright Holder
    |--------------------------------------------------------------------------
    |
    | Who holds the rights, shown in the footer beside the current year. The
    | YEAR is never stored -- it is date('Y') at render, so nothing has to be
    | edited each January.
    |
    | ⚠️ NOT THE SAME AS `name`. The software is PiJu; the rights are the
    | operator's.
    |
    | ⚠️ A NATURAL PERSON UNTIL THE COMPANY EXISTS, AND DELIBERATELY SO. This
    | was "Sentient Code" — the holder across the Sentient OS instances PiJu
    | was extracted from — while that company was still being registered.
    | Naming an entity that does not yet exist is a problem in three places at
    | once: the imprint has no legal form, address, VAT number or register
    | entry to give for it (see config/piju.php's `imprint`), the privacy
    | policy names it as the DATA CONTROLLER, and Google's OAuth verification
    | compares the developer on the consent screen against the imprint and
    | against whoever owns the domain in Search Console. Three names, one of
    | them a company with no register entry, is a rejection. Put the company
    | back here — through `APP_COPYRIGHT_HOLDER`, no code change — on the day
    | it is registered and the imprint can carry its details.
    |
    */

    'copyright_holder' => env('APP_COPYRIGHT_HOLDER', 'Alessandro Ricciuti'),

    /*
     * ⚠️ THE CONTROLLER'S OWN ADDRESS, AND THE PRIVACY POLICY LINKS IT AS SUCH
     * — "PiJu is run by <holder> (<website>)". It was https://sentientcode.org,
     * which sent a reader asking who holds their data to a different product's
     * site; with the holder a person and that company unregistered, it sent
     * them somewhere that could not answer for them at all.
     */
    'website' => env('APP_WEBSITE', 'https://piju.app'),

    /*
    |--------------------------------------------------------------------------
    | Application Environment
    |--------------------------------------------------------------------------
    |
    | This value determines the "environment" your application is currently
    | running in. This may determine how you prefer to configure various
    | services the application utilizes. Set this in your ".env" file.
    |
    */

    'env' => env('APP_ENV', 'production'),

    /*
    |--------------------------------------------------------------------------
    | Application Debug Mode
    |--------------------------------------------------------------------------
    |
    | When your application is in debug mode, detailed error messages with
    | stack traces will be shown on every error that occurs within your
    | application. If disabled, a simple generic error page is shown.
    |
    */

    'debug' => (bool) env('APP_DEBUG', false),

    /*
    |--------------------------------------------------------------------------
    | Application URL
    |--------------------------------------------------------------------------
    |
    | This URL is used by the console to properly generate URLs when using
    | the Artisan command line tool. You should set this to the root of
    | the application so that it's available within Artisan commands.
    |
    */

    'url' => env('APP_URL', 'http://localhost'),

    /*
    |--------------------------------------------------------------------------
    | Application Timezone
    |--------------------------------------------------------------------------
    |
    | Here you may specify the default timezone for your application, which
    | will be used by the PHP date and date-time functions. The timezone
    | is set to "UTC" by default as it is suitable for most use cases.
    |
    */

    'timezone' => 'UTC',

    /*
    |--------------------------------------------------------------------------
    | Application Locale Configuration
    |--------------------------------------------------------------------------
    |
    | The application locale determines the default locale that will be used
    | by Laravel's translation / localization methods. This option can be
    | set to any locale for which you plan to have translation strings.
    |
    */

    'locale' => env('APP_LOCALE', 'en'),

    'fallback_locale' => env('APP_FALLBACK_LOCALE', 'en'),

    'faker_locale' => env('APP_FAKER_LOCALE', 'en_US'),

    /*
    |--------------------------------------------------------------------------
    | Encryption Key
    |--------------------------------------------------------------------------
    |
    | This key is utilized by Laravel's encryption services and should be set
    | to a random, 32 character string to ensure that all encrypted values
    | are secure. You should do this prior to deploying the application.
    |
    */

    'cipher' => 'AES-256-CBC',

    'key' => env('APP_KEY'),

    'previous_keys' => [
        ...array_filter(
            explode(',', (string) env('APP_PREVIOUS_KEYS', ''))
        ),
    ],

    /*
    |--------------------------------------------------------------------------
    | Maintenance Mode Driver
    |--------------------------------------------------------------------------
    |
    | These configuration options determine the driver used to determine and
    | manage Laravel's "maintenance mode" status. The "cache" driver will
    | allow maintenance mode to be controlled across multiple machines.
    |
    | Supported drivers: "file", "cache", "array"
    |
    */

    'maintenance' => [
        'driver' => env('APP_MAINTENANCE_DRIVER', 'file'),
        'store' => env('APP_MAINTENANCE_STORE', 'database'),
    ],

];

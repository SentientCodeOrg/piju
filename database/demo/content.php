<?php

/**
 * What the shared demo account holds after every reset.
 *
 * Read by {@see \App\Services\Demo\DemoContent}. English on purpose: the UI
 * follows each visitor's language, the work in it is one company's.
 *
 * ⚠️ DAYS ARE OFFSETS FROM TODAY IN `Demo::TIMEZONE`, never dates — a reset
 * every 30 minutes must always open on the same shape: something overdue,
 * something due today, a fortnight of plans ahead.
 *
 * ⚠️ `who` IS `demo` OR A `Demo::MEMBERS` KEY; `parent` AND THE PAIRS IN
 * `depends` ARE KEYS DECLARED ABOVE THEM. A task row is
 * `[title, section, who, ...options]` — options: due, start, priority, labels,
 * effort, parent, done, milestone, body.
 *
 * dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D7
 */

return [
    'workspace' => 'Northwind Studio',

    'board' => [
        'name' => 'Website relaunch',
        'description' => 'The new northwind.studio: design, build and launch by the end of the month.',
        'color' => '#2a6fb5',
        'icon' => 'fas fa-globe',
        'sections' => [
            'backlog' => ['Backlog', false],
            'design' => ['Design', false],
            'build' => ['Build', false],
            'review' => ['Review', false],
            'live' => ['Launched', true],
        ],
        'labels' => [
            'design' => ['Design', '#7c6cf5'],
            'content' => ['Content', '#2f7d5b'],
            'bug' => ['Bug', '#c0392b'],
            'launch' => ['Launch', '#d97706'],
        ],
        'effort' => ['Effort', ['Small', 'Medium', 'Large']],
        'tasks' => [
            'redirects' => ['Set up redirects from the old URLs', 'backlog', 'sam', 'due' => 10, 'labels' => ['launch'], 'effort' => 'Medium',
                'body' => "Every old page needs a 301 to its new home.\n\nThe export from the old site is in the project notes."],
            'analytics' => ['Add privacy-friendly analytics', 'backlog', 'demo', 'due' => 12, 'priority' => 'low', 'effort' => 'Small'],
            'blog' => ['Migrate the 40 blog posts', 'backlog', 'giulia', 'due' => 14, 'labels' => ['content'], 'effort' => 'Large'],

            'moodboard' => ['Moodboard and visual direction', 'design', 'giulia', 'done' => true, 'labels' => ['design']],
            'homepage' => ['Homepage design', 'design', 'giulia', 'due' => -1, 'priority' => 'high', 'labels' => ['design'], 'effort' => 'Large',
                'body' => "Hero, feature grid, pricing and a footer that is not an afterthought.\n\nDesigns in Figma, feedback in the comments here."],
            'hero' => ['Hero section', null, 'giulia', 'parent' => 'homepage', 'done' => true],
            'pricing' => ['Pricing table', null, 'demo', 'parent' => 'homepage', 'due' => 2],
            'plan_names' => ['Check the plan names with sales', null, 'sam', 'parent' => 'pricing', 'due' => 1],
            'icons' => ['Icon set for the feature grid', 'design', 'giulia', 'due' => 3, 'labels' => ['design'], 'effort' => 'Small'],
            'mobile_nav' => ['Mobile navigation', 'design', 'demo', 'due' => 0, 'priority' => 'high', 'labels' => ['design'], 'effort' => 'Medium'],

            'cms' => ['Choose the CMS', 'build', 'sam', 'due' => -3, 'priority' => 'urgent', 'effort' => 'Medium',
                'body' => 'Shortlist: a headless CMS or the static site generator we already know. Decide before templates start.'],
            'templates' => ['Build page templates', 'build', 'sam', 'due' => 5, 'priority' => 'high', 'effort' => 'Large'],
            'header' => ['Header and footer', null, 'sam', 'parent' => 'templates', 'done' => true],
            'article' => ['Article template', null, 'sam', 'parent' => 'templates', 'due' => 6],
            'reading_time' => ['Reading-time estimate', null, 'demo', 'parent' => 'article', 'priority' => 'low'],
            'contact' => ['Contact form with spam protection', 'build', 'demo', 'due' => 2, 'effort' => 'Medium'],
            'images' => ['Image compression pipeline', 'build', 'sam', 'due' => 7, 'priority' => 'low', 'effort' => 'Small'],

            'about' => ['Proofread the About page', 'review', 'demo', 'due' => 1, 'labels' => ['content'], 'effort' => 'Small'],
            'a11y' => ['Accessibility pass', 'review', 'giulia', 'due' => 4, 'priority' => 'high', 'effort' => 'Medium'],
            'links' => ['Fix broken links on the Services page', 'review', 'sam', 'due' => 0, 'priority' => 'high', 'labels' => ['bug'], 'effort' => 'Small',
                'body' => "Six found so far:\n\n- /services/branding\n- /services/workshops\n- the two case-study PDFs\n- both \"Book a call\" buttons"],

            'domain' => ['Renew the domain', 'live', 'demo', 'done' => true],
            'staging' => ['Staging server', 'live', 'sam', 'done' => true],
        ],
        // [blocked, blocker] — two chains.
        'depends' => [
            ['templates', 'cms'],
            ['images', 'templates'],
            ['a11y', 'homepage'],
            ['redirects', 'a11y'],
        ],
        // `{demo}` becomes a mention of the demo account.
        'comments' => [
            ['homepage', 'giulia', 'First pass is in Figma. {demo} can you look at the hero before Friday?'],
            ['homepage', 'sam', 'The pricing table needs the new plan names first, I asked sales.'],
            ['cms', 'sam', 'Leaning towards headless. Pros and cons are in the project brief.'],
            ['a11y', 'giulia', 'Contrast on the grey buttons fails AA. I will fix those first.'],
            ['links', 'sam', 'Two of them are typos, the rest point at pages we deleted.'],
        ],
        'folder' => 'Project notes',
        'notes' => [
            ['Project brief', "## Goal\n\nA faster site that explains what Northwind does in one screen.\n\n## Scope\n\n- New homepage, services and about pages\n- Blog migrated, not redesigned\n- Launch by the end of the month\n\nSee [[Tone of voice]] for how we write, and [[Launch checklist]] for the last week."],
            ['Tone of voice', "- Plain words, short sentences.\n- Say what we did, not what we are.\n- One idea per paragraph.\n\nExamples are in the [[Project brief]]."],
            ['Launch checklist', "- [ ] Redirects tested\n- [ ] Analytics on\n- [ ] Forms send mail\n- [ ] Accessibility pass signed off\n\nDecided at the [[Kick-off meeting]]."],
            ['Kick-off meeting', "**Who:** Giulia, Sam, Demo\n\n- Giulia owns design, Sam owns the build.\n- Weekly check-in on Mondays.\n- Open question: which CMS? Sam to decide.\n\nNext: write the [[Project brief]]."],
        ],
    ],

    'timeline' => [
        'name' => 'Marketing calendar',
        'description' => 'Everything that tells people the new site exists.',
        'color' => '#d97706',
        'icon' => 'fas fa-bullhorn',
        'section' => 'Campaigns',
        'tasks' => [
            'newsletter' => ['Newsletter: October edition', null, 'sam', 'start' => -6, 'due' => -2, 'done' => true],
            'case_study' => ['Customer case study', null, 'demo', 'start' => -3, 'due' => 4],
            'press_kit' => ['Press kit', null, 'giulia', 'start' => 0, 'due' => 6, 'priority' => 'high'],
            'teasers' => ['Social teaser posts', null, 'sam', 'start' => 2, 'due' => 9],
            'ads' => ['Paid ads test', null, 'sam', 'start' => 5, 'due' => 12, 'priority' => 'low'],
            'email' => ['Launch announcement email', null, 'giulia', 'start' => 8, 'due' => 10, 'priority' => 'high'],
            'webinar' => ['Webinar: what is new', null, 'demo', 'start' => 11, 'due' => 13],
            'launch_day' => ['Launch day', null, 'demo', 'due' => 14, 'priority' => 'urgent', 'milestone' => true],
        ],
    ],

    'personal' => [
        ['Book the dentist', null, 'demo', 'due' => 0],
        ['Reply to the landlord', null, 'demo', 'due' => 0, 'priority' => 'high'],
        ['Buy a birthday present for Marta', null, 'demo', 'due' => 3],
        ['Renew the passport', null, 'demo', 'due' => 9],
        ['Read chapter 3 of Shape Up', null, 'demo', 'priority' => 'low'],
    ],

    // [title, colour, days ago that were missed] — every other day of the last 14 is checked.
    'habits' => [
        ['Walk for 20 minutes', '#2f7d5b', [3, 8]],
        ['Read 10 pages', '#2a6fb5', [5]],
        ['No phone after 22:00', '#7c6cf5', [1, 2, 9, 12]],
    ],

    // [day, start, minutes, board task key or a title of its own].
    'blocks' => [
        [0, '09:30', 90, 'mobile_nav'],
        [0, '12:30', 45, 'Lunch walk'],
        [0, '15:00', 60, 'about'],
        [1, '10:00', 30, 'Team check-in'],
        [1, '14:00', 60, 'Inbox and admin'],
    ],

    // [event, board task key] — the bell is not empty on the first visit.
    'alerts' => [
        ['assigned', 'contact'],
        ['commented', 'homepage'],
        ['mentioned', 'homepage'],
    ],
];

<?php

/**
 * The sign-in host's own root: the front door, and the four public pages
 * beside it.
 *
 * ⚠️ EVERY CLAIM HERE WAS CHECKED AGAINST THE CODE ON 2026-09-03 and the
 * design record says which sentence rests on what:
 * dev-docs/2026-09-03-pijuapp-public-product-page.md §2. Before adding a
 * sentence, find the feature. "Timeline", never "Gantt"; "a page you already
 * have open keeps working", never "works offline"; no apps, no push, no public
 * API, no SSO, no import. Prices, limits and the billing month are NOT in this
 * file — the views read them from App\Support\Tenancy\Plans, so the page
 * cannot disagree with the payments tab.
 *
 * `:app` is config('app.name'); `:month` is Plans::billingMonth(); `:email` is
 * the product's own address.
 */

return [

    // ── The shell ─────────────────────────────────────────────────────────
    'tagline' => 'Your work in one place. Your data in Europe.',
    'description' => ':app is somewhere for your work to live — your own list, your team\'s board, or a whole organisation\'s. Hosted in the European Union, private by default, free for not-for-profits.',
    'beta_badge' => 'Open beta',
    'skip' => 'Skip to content',

    'nav_product' => 'Product',
    'nav_privacy' => 'Privacy',
    'nav_pricing' => 'Pricing',
    'nav_nonprofits' => 'Non-profits',

    // ── Hero ──────────────────────────────────────────────────────────────
    'hero_lead' => 'Boards, lists, calendars and a plan for the day — for one person, a team, or a whole organisation, all in one list.',
    'hero_free' => 'Free while in public beta. Billing starts in :month — see the pricing.',

    'trust_eu' => 'Hosted in the EU',
    'trust_trackers' => 'No trackers, no cookie banner',
    'trust_nonprofits' => 'Free for non-profits',
    'trust_beta' => 'Free public beta',

    // ── Vignettes: three product views drawn in HTML ──────────────────────
    // ⚠️ THESE ARE PICTURES, NOT PROSE. Each string is a label on a mock board,
    // a mock day or the quick-add line, so keep them the length of the real
    // thing: a card title, a column name, a time.
    'vig_board_caption' => 'A board, with a limit on how much is in progress at once',
    'vig_col_todo' => 'To do',
    'vig_col_doing' => 'Doing',
    'vig_col_done' => 'Done',
    'vig_card_1' => 'Book the hall for the spring fair',
    'vig_card_2' => 'Write the volunteer briefing',
    'vig_card_3' => 'Order 200 name badges',
    'vig_card_4' => 'Send the grant report',
    'vig_card_5' => 'Renew the insurance',
    'vig_label_events' => 'Events',
    'vig_label_urgent' => 'Urgent',
    'vig_label_admin' => 'Admin',
    'vig_due_tomorrow' => 'Tomorrow',
    'vig_due_friday' => 'Friday',
    'vig_wip' => '2 of 3',

    'vig_day_caption' => 'A day planned in blocks, with a timer running on one of them',
    'vig_day_block_1' => 'Grant report — final read',
    'vig_day_block_2' => 'Volunteer briefing',
    'vig_day_timer' => 'Focus · 23:41',
    'vig_day_free' => 'free',

    'vig_quick_caption' => 'One line, and every part of it lands where it belongs',
    'vig_quick_text' => 'Call the printer',
    'vig_quick_when' => 'tomorrow 14:00',
    'vig_quick_who' => '@anna',
    'vig_quick_label' => '#urgent',
    'vig_quick_space' => '/Events',
    'vig_quick_column' => '>Doing',
    'vig_quick_priority' => '!high',
    'vig_quick_repeat' => 'every week',

    // ── Product: four stories ─────────────────────────────────────────────
    'product_kicker' => 'The product',
    'product_title' => 'One list, three sizes',
    'product_lead' => 'A person, a team and a whole organisation are the same thing at three sizes. Your tasks are one list across every workspace you belong to — narrowed by a filter, never switched.',

    'story_board_title' => 'A board that fits the work',
    'story_board_lead' => 'Every space shows its tasks as a board, a list, a calendar or a timeline, and the board decides which of those it offers.',
    'story_board_1' => 'A timeline with real dependencies: drag, resize, blocking arrows and the critical path.',
    'story_board_2' => 'Columns with a limit on work in progress.',
    'story_board_3' => 'Subtasks, a task on several boards at once, dependencies, approvals.',
    'story_board_4' => 'Custom fields — text, number, date, choice, checkbox — labels and priorities.',
    'story_board_5' => 'Comments you can pin and react to; mentions and followers; attachments.',
    'story_board_6' => 'Recurring tasks, a trash with restore, bulk actions, search with facets.',
    'story_board_7' => 'Notes with folders, a files view per space, pasted links that show their title.',
    'story_board_8' => 'Live updates as others work — with a switch to hold them while you think.',

    'story_plan_title' => 'Plan the day, not just the list',
    'story_plan_lead' => 'The backlog on the left, the day\'s clock on the right. Drag a task in and it becomes a block of time, not a deadline.',
    'story_plan_1' => 'Time blocks, and blocks that repeat.',
    'story_plan_2' => 'Focus: one task at a time, with a timer you can see.',
    'story_plan_3' => 'Time tracking, with your estimate beside what it actually took.',
    'story_plan_4' => 'Plan my day for me: AI fills the free gaps as a proposal you edit. It writes nothing itself.',
    'story_plan_5' => 'Close the day: whatever is left moves into tomorrow\'s first free gap.',
    'story_plan_6' => 'Intentions on Monday, a close on Friday.',
    'story_plan_7' => 'Streaks and goals — with an off switch.',

    'story_attention_title' => 'Built for how attention actually works',
    'story_attention_lead' => 'Designed with and for people whose attention does not run on rails. Everything in this list can be turned off.',
    'story_attention_1' => 'One thing at a time, on a surface with nothing else on it.',
    'story_attention_2' => 'A running timer you can see, and estimates you can check against reality.',
    'story_attention_3' => 'Break a task into steps, or let the assistant propose them.',
    'story_attention_4' => 'Recurring checklists for the things that come round.',
    'story_attention_5' => 'Hold live updates. A notification volume control. Quiet hours.',
    'story_attention_6' => 'Density, brightness and reduced motion, on an appearance tab of their own.',
    'story_attention_7' => 'Priority is never carried by colour alone.',

    'story_connect_title' => 'Calendars, email and AI, on your terms',
    'story_connect_lead' => 'Nothing is connected until you connect it, and every connection is yours to undo.',
    'story_connect_1' => 'Google Calendar events beside your tasks. Hide any of them.',
    'story_connect_2' => 'Subscribe to any calendar feed; publish your tasks as one, from a link you can revoke.',
    'story_connect_3' => 'Email a task to yourself at a private address.',
    'story_connect_4' => 'Choose which events reach you, and how. Quiet hours hold email until morning rather than dropping it.',
    'story_connect_5' => 'AI assist is off until an admin turns it on, capped by the month, and only ever proposes — steps for a task, a plan for the day, tasks from a brief or a photo.',

    'story_everywhere_title' => 'Everywhere you are, in your language',
    'story_everywhere_lead' => 'The same product on a laptop and a phone, in English, Italian and Spanish, in the light or the dark.',
    'story_everywhere_1' => 'Three languages, chosen per person or per workspace.',
    'story_everywhere_2' => 'Light, dark or follow the system, and eight accent colours.',
    'story_everywhere_3' => 'Install it as an app from the browser.',
    'story_everywhere_4' => 'A page you already have open keeps working without a network, and syncs when it returns.',
    'story_everywhere_5' => 'Your own time zone on screen, whatever the team\'s.',

    // ── Private by default ────────────────────────────────────────────────
    'privacy_kicker' => 'Private by default',
    'privacy_title' => 'Hosted in the EU. Walled off in the database itself.',
    'privacy_lead' => 'The application, the database and every file you upload are hosted in the European Union. Nothing leaves unless you connect it.',
    'privacy_1_title' => 'Isolation is the database\'s job',
    'privacy_1' => 'Every workspace is separated by PostgreSQL row-level security — enforced by the database, not by a filter in the code. The build fails if a table is left uncovered.',
    'privacy_2_title' => 'Delete your account and it is gone everywhere, at once',
    'privacy_2' => 'Deleting your account removes your data from every workspace you were in and then checks that nothing survived. No grace period, on purpose. Deleting a workspace gives its admins :days days to change their mind.',
    'privacy_3_title' => 'Retention is a number, not a promise',
    'privacy_3' => 'Deleted tasks are purged after :trash days. The activity record is kept for :events days.',
    'privacy_4_title' => 'No trackers, no analytics, no cookie banner',
    'privacy_4' => 'The only cookies are the session and the request token, which are strictly necessary. No third-party script loads on any page, and the fonts are served from here.',
    'privacy_5_title' => 'AI assist is off until you turn it on',
    'privacy_5' => 'Nothing is sent to an AI provider unless an admin of your workspace switches it on, and a monthly cap stops it when you say so.',
    'privacy_6_title' => 'Being assigned a task gives nobody access',
    'privacy_6' => 'Assigning a task to somebody who cannot see the board does not quietly add them to it.',
    'privacy_7_title' => 'Take your data with you',
    'privacy_7' => 'Download everything you own as a file — your tasks, comments, notes and time entries, from every workspace — whenever you like.',
    'privacy_gdpr' => 'Built in the European Union for the GDPR. A data processing agreement is available on request.',
    'privacy_read' => 'Read the :privacy, the :security and the :subprocessors.',
    'privacy_link_policy' => 'privacy policy',
    'privacy_link_security' => 'security page',
    'privacy_link_subprocessors' => 'list of subprocessors',

    // ── Pricing ───────────────────────────────────────────────────────────
    'pricing_kicker' => 'Pricing',
    'pricing_title' => 'Free while in public beta',
    'pricing_lead' => 'Three plans, one shape: the same workspace at three sizes. Moving between them is a setting, not a migration.',
    'pricing_ribbon' => 'Free during the public beta',
    'pricing_free' => 'Free',
    'pricing_per_person' => 'per person, per month',
    'pricing_from' => 'from :month',
    'pricing_teams_none' => 'No teams — your own board',
    'pricing_teams_count' => '{1} 1 team|[2,*] Up to :count teams',
    'pricing_teams_unlimited' => 'Teams without a limit',
    'pricing_seats_one' => 'Just you',
    'pricing_seats_unlimited' => 'As many people as you like',
    'pricing_billing_note' => 'Billing starts in :month. Every workspace admin will be told at least :notice days before the first charge.',
    'pricing_seat_note' => 'A seat is a person on at least one team. An admin who is in no team is free, and nothing is charged for a seat nobody is using.',
    'pricing_nonprofit_callout' => 'Free for registered not-for-profits — now, and after billing starts.',
    'pricing_nonprofit_link' => 'How to apply',

    // ── Not-for-profits ───────────────────────────────────────────────────
    'nonprofit_kicker' => 'Not-for-profits',
    'nonprofit_title' => 'Free for organisations that do not exist to make money',
    'nonprofit_lead' => 'A registered not-for-profit pays nothing — not now, and not after billing starts. Proof of status is required, and a person reads it.',
    'nonprofit_who_title' => 'Who qualifies',
    'nonprofit_who' => 'An organisation registered as not-for-profit with its national authority: in Italy the RUNTS (APS, ODV, ETS, fondazioni); in Spain the Registro Nacional de Asociaciones, fundaciones and utilidad pública; elsewhere in the EU the national register; in the UK a Charity Commission, OSCR or CCNI number; in the US a 501(c)(3). Anywhere else, ask.',
    'nonprofit_proof_title' => 'What counts as proof',
    'nonprofit_proof' => 'Your registration number, and a registry extract or determination letter as a PDF or image. The document is read once by a person and deleted :proof days after the decision; the number is what the waiver rests on.',
    'nonprofit_grant_title' => 'What you get',
    'nonprofit_grant' => 'The :plan plan — teams without a limit, as many people as you like — at €0, for :months months. We ask you to renew :notice days before it runs out, with the same form.',
    'nonprofit_not_title' => 'Who does not',
    'nonprofit_not' => 'Political parties, trade and professional associations. Schools, municipalities and other public bodies may ask, and the answer is case by case.',
    'nonprofit_how_title' => 'How to apply',
    'nonprofit_how' => 'Create a workspace, then apply from Settings → Plan. You need to be an admin of the workspace the waiver is for.',
    'nonprofit_soon' => 'The application form opens with the next release. Until then, write to :email with your organisation\'s name and registration number and we will set it up by hand.',

    // ── Security ──────────────────────────────────────────────────────────
    'security_kicker' => 'Security',
    'security_title' => 'Sign in the safe way',
    'security_1' => 'The page that takes your password is served from a different host than the pages that show other people\'s task titles.',
    'security_2' => 'Passkeys as a complete sign-in. A second factor by authenticator app or email code, with recovery codes.',
    'security_3' => 'A list of the devices that know you, each of which you can revoke.',
    'security_4' => 'Every workspace walled off by the database itself; a build that fails if one is not.',
    'security_5' => 'Deleting your account spans every workspace and proves nothing survived.',
    'security_report' => 'Found a vulnerability? Write to :email. We answer, and we do not pursue people who report in good faith.',
    'security_more' => 'The long version, with the list of subprocessors',

    // ── Footer ────────────────────────────────────────────────────────────
    'footer_privacy' => 'Privacy',
    'footer_terms' => 'Terms',
    'footer_security' => 'Security',
    'footer_imprint' => 'Imprint',
    'footer_contact' => 'Contact',
    'footer_made' => 'Made in Italy, hosted in the EU.',

    // ── The four public pages ─────────────────────────────────────────────
    'page_privacy_title' => 'Privacy policy',
    'page_terms_title' => 'Terms of service',
    'page_security_title' => 'Security',
    'page_nonprofits_title' => 'Free for not-for-profits',
    'page_imprint_title' => 'Imprint',
    'page_fallback_notice' => 'This document is available in English and Italian. The English text is the binding one.',
    'page_updated' => 'Last updated :date',
    'page_back' => 'Back to :app',

    'security_page_lead' => 'What is true about how :app is run, in one place — where it is hosted, who else touches your data and when, how long things are kept, and how to reach us.',
    'security_hosting_title' => 'Where it runs',
    'security_hosting' => 'The application, the PostgreSQL database and every uploaded file run on a server operated by :provider in the European Union. Cloudflare stands in front of both addresses: it terminates TLS, so every request passes through it, and it caches the product\'s public files. Your workspace\'s own data is not stored there, but it does travel through. Everything else that reaches a company outside the EU is named in the table below, and only for what that row says.',
    'security_isolation_title' => 'How workspaces are kept apart',
    'security_isolation' => 'Every table that holds a workspace\'s data is under PostgreSQL row-level security, forced for the application\'s own database role. A request can read only the workspaces the signed-in person belongs to, and that list is written by the application from its own membership records — never from anything the browser sends. The test suite fails if a table is left uncovered.',
    'security_signin_title' => 'Signing in',
    'security_signin' => 'Sign-in is served from :auth_host and the application from :app_host, so the page that takes a password never shares a name with the pages that render other people\'s content. Passkeys are a complete sign-in. A second factor — authenticator app or emailed code — can be required, with recovery codes. Signing in with Google or Apple attaches to an existing account only when the provider has verified the address.',
    'security_subprocessors_title' => 'Subprocessors',
    'security_subprocessors_lead' => 'The companies that process data on our behalf, what for, where, and when data reaches them.',
    'security_col_name' => 'Who',
    'security_col_purpose' => 'What for',
    'security_col_region' => 'Where',
    'security_col_when' => 'When',
    'security_purpose_hosting' => 'Hosting: the server, the database and uploaded files',
    'security_purpose_cdn' => 'The edge in front of both addresses: TLS, and caching the product\'s public files',
    'security_purpose_email' => 'Sending the product\'s email: notifications, codes, digests',
    'security_purpose_ai' => 'AI assist: the text of the task, plan, brief or note you ask it about',
    'security_purpose_google' => 'Google Calendar events you choose to show, and Google sign-in',
    'security_purpose_apple' => 'Apple sign-in',
    'security_when_always' => 'Always',
    'security_when_ai_on' => 'Only when a workspace admin has turned AI assist on',
    'security_when_connected' => 'Only when you connect your own account',
    'security_retention_title' => 'How long things are kept',
    'security_retention_trash' => 'A deleted task or space stays in the trash, restorable, for :days days, then is purged.',
    'security_retention_events' => 'The activity record is kept for :days days.',
    'security_retention_mail' => 'The record of email received into tasks is kept for :days days.',
    'security_retention_account' => 'Deleting your account removes your data from every workspace at once and verifies that nothing survived. Deleting a workspace takes effect after :days days, during which any admin can cancel it.',
    'security_cookies_title' => 'Cookies and tracking',
    'security_cookies' => 'Two cookies: the session and the request token, both strictly necessary, both first-party. No analytics, no advertising, no third-party script on any page. Fonts are served from this host.',
    'security_report_title' => 'Reporting a vulnerability',
    'security_report_body' => 'Write to :email. Say what you found and how to reproduce it; we will acknowledge it and tell you when it is fixed. We do not take action against people who report in good faith and give us time to fix things.',

    'imprint_lead' => 'Who runs :app.',
    'imprint_operator' => 'Operator',
    'imprint_contact' => 'Contact',
    'imprint_placeholder' => 'Legal form, registered address, VAT number and register entry to follow before this page is published.',

    'legal_placeholder_title' => 'Draft',
    'legal_placeholder' => 'This document is a draft awaiting legal review. The facts about hosting, isolation, retention and deletion on the :security page are current; the wording here is not yet the binding version.',
];

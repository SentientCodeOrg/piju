<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A bug report from a signed-in person, waiting for a superadmin.
 *
 * ⚠️ NO TENANT SCOPE — see the migration. The queue is product-wide; the
 * workspace named on a row is a reference, not a filter.
 *
 * @property int $id
 * @property string $title
 * @property string $description
 * @property string $kind
 * @property string|null $severity
 * @property string $status
 * @property int|null $reporter_user_id
 * @property string $reporter_email
 * @property string|null $reporter_name
 * @property string|null $page_url
 * @property string|null $page_title
 * @property string|null $route_name
 * @property string|null $viewport
 * @property string|null $user_agent
 * @property string|null $locale
 * @property string|null $ip_address
 * @property int|null $workspace_id
 * @property string|null $workspace_label
 * @property array<int, array{path: string, name: string, size: int, mime: string}> $attachments
 * @property \Illuminate\Support\Carbon $created_at
 * @property \Illuminate\Support\Carbon|null $resolved_at
 * @property int|null $resolved_by_user_id
 */
class BugReport extends Model
{
    public const SEVERITY_LOW = 'low';
    public const SEVERITY_NORMAL = 'normal';
    public const SEVERITY_HIGH = 'high';
    public const SEVERITY_CRITICAL = 'critical';

    public const KIND_BUG = 'bug';
    public const KIND_FEATURE = 'feature';

    /** @var list<string> */
    public const KINDS = [self::KIND_BUG, self::KIND_FEATURE];

    public const STATUS_OPEN = 'open';
    public const STATUS_RESOLVED = 'resolved';
    public const STATUS_ARCHIVED = 'archived';

    /** @var list<string> */
    public const SEVERITIES = [
        self::SEVERITY_LOW,
        self::SEVERITY_NORMAL,
        self::SEVERITY_HIGH,
        self::SEVERITY_CRITICAL,
    ];

    /** @var list<string> */
    public const STATUSES = [
        self::STATUS_OPEN,
        self::STATUS_RESOLVED,
        self::STATUS_ARCHIVED,
    ];

    public $timestamps = false;

    protected $table = 'bug_reports';

    protected $fillable = [
        'kind',
        'title',
        'description',
        'severity',
        'status',
        'reporter_user_id',
        'reporter_email',
        'reporter_name',
        'page_url',
        'page_title',
        'route_name',
        'viewport',
        'user_agent',
        'locale',
        'ip_address',
        'workspace_id',
        'workspace_label',
        'attachments',
        'created_at',
        'resolved_at',
        'resolved_by_user_id',
    ];

    protected $casts = [
        'attachments' => 'array',
        'created_at' => 'datetime',
        'resolved_at' => 'datetime',
        'reporter_user_id' => 'integer',
        'workspace_id' => 'integer',
        'resolved_by_user_id' => 'integer',
    ];
}

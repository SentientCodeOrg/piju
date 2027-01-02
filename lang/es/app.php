<?php

/**
 * Tasks module strings.
 *
 * The `js` array is what controllers hand to the view as $translations, which
 * is what window.t() reads. Without it t() silently returns the key.
 */

return [
    'module_name' => 'Tareas',

    // Spaces
    'spaces' => 'Espacios',
    'space' => 'Espacio',
    'new_space' => 'Nuevo espacio',
    'no_spaces' => 'Todavía no hay espacios.',
    'no_spaces_hint' => 'Un espacio contiene el trabajo de un equipo: su board, sus secciones y quién puede verlo. Crea uno para empezar.',
    'spaces_intro' => 'Un espacio contiene el trabajo de un equipo: su board, sus secciones y quién puede verlo. Una tarea puede estar en más de uno.',
    'your_spaces' => 'Tus espacios',
    'your_spaces_recent' => 'Recientes',
    'your_spaces_all' => 'Todos los espacios',
    // ⚠️ EL VOCABULARIO DE LA PÁGINA DE INICIO — ver el archivo inglés.
    'open_count' => '{0} nada abierto|{1} 1 abierto|[2,*] :count abiertos',
    'done_this_week' => '{1} 1 hecho esta semana|[2,*] :count hechos esta semana',
    'home_needs_you' => 'Te necesita ahora',
    'home_see_all' => 'Ver todo',
    'home_overdue_for_you' => 'atrasadas para ti',
    'home_space_late_count' => '{1} :count vencida|[2,*] :count vencidas',
    'home_space_late_title' => 'Vencidas en todo el espacio, de quien sean',
    'home_showing_of' => 'Mostrando :shown de :total · Ver todo',
    'home_due_today' => 'para hoy',
    'home_quiet' => 'Todo tranquilo:',
    'home_quiet_assigned' => 'sin asignaciones nuevas',
    'home_quiet_mentions' => 'sin menciones',

    'done_undo_note' => 'Tarea completada.',
    'done_undo' => 'Deshacer',
    'home_nothing_due' => 'Nada atrasado, nada para hoy.',
    // ⚠️ LA SALIDA DE LAS DOS LISTAS — ver el archivo inglés.
    'home_link_agenda' => 'Día',
    'home_link_week' => 'Esta semana',
    'home_link_month' => 'Este mes',
    'home_link_list' => 'Como lista',
    'home_link_board' => 'Como board',
    'home_link_timeline' => 'En la línea de tiempo',
    'home_link_notes' => 'Notas',
    'home_link_files' => 'Archivos',
    'home_links' => 'Enlaces rápidos',
    'home_links_lead' => 'Ir a',
    'home_link_hint' => 'Abrir en Mis tareas',
    'home_link_move' => 'Mover este enlace',
    'home_link_remove' => 'Quitar este enlace de la barra',
    'home_link_add' => 'Añadir un enlace',
    'home_link_none' => 'Todos los enlaces ya están en la barra.',
    'home_link_empty' => 'Sin enlaces rápidos. Pulsa Personalizar para volver a ponerlos.',
    'home_approvals' => 'Esperando tu aprobación',
    'home_blocked' => 'Esperando a otra persona',
    'home_mentions' => 'Te mencionaron',
    'home_assigned' => 'Últimas tareas',
    'home_assigned_to_you' => 'Asignadas a ti',
    'home_added_by_you' => 'Añadidas por ti',
    'home_files' => 'Últimos archivos',
    'home_notes' => 'Notas',
    'home_notes_latest' => 'Recientes',
    'home_notes_mine' => 'Todas las notas',
    'home_none_notes_pinned' => 'Ninguna nota fijada.',
    'home_today_plan' => 'Hoy',
    'home_space' => 'Resumen del espacio',
    'home_space_none' => 'Verás los detalles aquí en cuanto te añadan a un espacio, o crees uno.',
    'home_space_add_named' => 'Resumen del espacio: :space',
    'home_space_open' => 'Abiertas',
    'home_space_late' => 'Vencidas',
    'home_space_soon' => 'Próximos 7 días',
    'home_space_done' => 'Hechas esta semana',
    'home_space_load' => 'Quién lo lleva',
    'home_space_unassigned' => 'Nadie todavía',
    'home_space_others' => '{1} y 1 persona más|[2,*] y :count personas más',
    'home_space_quiet' => 'Nada abierto en este espacio.',
    'space_card_refused' => 'Ese espacio ya no está disponible para ti.',
    'space_card_no_room' => 'No hay sitio para otra tarjeta de espacio.',
    'home_show_more' => 'Mostrar :count más|Mostrar :count más',
    'row_menu' => 'Más acciones',
    'shift_overdue' => 'Reprogramar lo vencido',
    'when_next_monday' => 'Próximo lunes',
    'shift_overdue_n' => 'Reprogramar :count vencidas…',
    'home_close_yesterday' => 'Cerrar ayer →',
    'home_close_last_week' => 'Cerrar la semana pasada →',
    'shift_start' => 'Empezar desde',
    'shift_explained' => 'La tarea vencida más antigua pasa al día que elijas. Las demás mantienen las distancias entre ellas, así que el orden en el que trabajabas se conserva.',
    'shift_do' => 'Reprogramar',
    'shift_count' => ':count tarea se mueve|:count tareas se mueven',
    'shift_reaches' => 'hasta el :day',
    'home_customise' => 'Personalizar',
    'home_arrange_done' => 'Listo',
    'home_customise_hint' => 'Hay widgets ocultos. Haz clic en Personalizar para añadirlos.',
    'home_customise_how' => 'Pulsa ✕ en una sección para quitarla de la página. Elige de la lista de abajo para devolverla.',
    'home_customise_nothing' => 'Todos los widgets ya están en la página.',
    'home_card_add' => 'Añadir un widget',
    'home_reset' => 'Restablecer los widgets',
    'home_reset_hint' => 'Devuelve cada widget a donde estaba, incluidos los que has quitado, y apunta las tarjetas de espacio a los espacios que has fijado. Tus enlaces rápidos no se tocan.',
    'home_reset_links' => 'Restablecer los enlaces',
    'home_reset_links_hint' => 'Devuelve la barra a los enlaces con los que se empieza. Tus widgets no se tocan.',
    'home_hide_card' => 'Quitar esta tarjeta de la página',
    'home_move_card' => 'Mover esta tarjeta',
    'home_waiting' => 'Espera :count',
    'home_waiting_age' => '{0} hoy|{1} 1 día|[2,*] :count días',
    'home_clear_today' => 'Todo listo por hoy',
    'home_head_both' => ':late atrasada y :today para hoy.|:late atrasadas y :today para hoy.',
    'home_head_late_only' => ':count atrasada.|:count atrasadas.',
    'home_head_today_only' => ':count para hoy.|:count para hoy.',
    'home_late_title' => ':count tarea atrasada|:count tareas atrasadas',
    'home_late_oldest' => 'La más antigua, del :date',
    'home_late_show' => 'Mostrar',
    'home_late_hide' => 'Ocultar',
    'home_coming_up' => 'Próximamente',
    'home_day_none' => 'Nada pendiente',
    'home_day_more' => ':count más|:count más',
    'home_new_for_you' => 'Novedades para ti',
    'home_for_you' => 'Para ti',
    'home_pull_one' => 'Traer una a hoy',
    'home_setup_line' => 'Puesta en marcha: :done.',
    'home_summary_due' => ':count para hoy|:count para hoy',
    'home_summary_meetings' => ':count reunión, la primera a las :time|:count reuniones, la primera a las :time',
    'home_summary_late' => ':count atrasadas, la más antigua :age',
    'home_summary_age' => ':count día|:count días',
    'home_start_title' => 'Primeros pasos',
    'home_start_space' => 'Crea un espacio',
    'home_start_task' => 'Añade tu primera tarea',
    'home_start_due' => 'Ponle fecha a una tarea',
    'home_start_plan' => 'Planifica un bloque de tiempo',
    'home_start_invite' => 'Invita a alguien',
    'home_start_dismiss' => 'Descartar',
    'home_start_guide' => 'Lee la guía',
    'home_start_progress' => ':done de :total hechos',
    'home_start_optional' => ':step (opcional)',
    'home_review_open' => 'Revisar :count antigua|Revisar :count antiguas',
    'home_review_moved' => 'movida una vez|movida :count veces',
    'home_review_title' => '¿Sigue siendo relevante?',
    'home_review_progress' => ':n de :total',
    'home_review_reschedule' => 'Reprogramar',
    'home_review_tomorrow' => 'Mañana',
    'home_review_next_week' => 'La próxima semana',
    'home_review_someday' => 'Algún día',
    'home_review_done' => 'Hecha',
    'home_review_drop' => 'Descartar',
    'home_review_skip' => 'Omitir',
    'home_review_close' => 'Cerrar',
    'home_review_empty' => 'No queda nada antiguo',
    'home_swipes_label' => 'Deslizar filas en el móvil',
    'usage_home_heading' => 'Tarjetas de Inicio: últimos 30 días',
    'usage_home_col_card' => 'Tarjeta',
    'usage_home_col_hide' => 'Ocultadas',
    'usage_home_col_restore' => 'Restauradas',
    'usage_home_col_fold' => 'Plegadas',
    'usage_home_col_unfold' => 'Desplegadas',
    'usage_home_col_open' => 'Abiertas',
    'usage_home_empty' => 'Aún no hay actividad en las tarjetas.',
    // ⚠️ CADA TARJETA MANTIENE SU SITIO, aunque esté vacía — ver el inglés.
    'home_none_soon' => 'Nada para la próxima semana.',
    'home_none_blocked' => 'Nada espera a otra persona.',
    'home_none_mentions' => 'Nadie te ha mencionado últimamente.',
    'home_none_assigned' => 'No te han asignado nada nuevo.',
    'home_none_added' => 'No has añadido nada últimamente.',
    'home_none_files' => 'No se han añadido archivos últimamente.',
    'home_none_notes' => 'No se han escrito notas últimamente.',
    'home_today_plan_empty' => '{0} Aún no hay plan.|{1} Aún no hay plan — 1 tarea para hoy.|[2,*] Aún no hay plan — :count tareas para hoy.',
    'home_today_plan_more' => '+:count más|+:count más',
    'spaces_search_placeholder' => 'Buscar espacios…',
    'spaces_sort_team' => 'Por equipo',
    'spaces_sort_name' => 'Por nombre',
    'spaces_sort_recent' => 'Actualizados recientemente',
    'spaces_none_match' => 'Ningún espacio coincide.',
    'spaces_none_archived' => 'No hay nada archivado.',
    'spaces_archived_count' => '{1} :count espacio archivado|[2,*] :count espacios archivados',
    'archived' => 'Archivados',
    'show_archived' => 'Mostrar archivados',
    // The rail item for everything that belongs to the PERSON rather than to
    // a workspace. Settings below it is the workspace's.
    'account' => 'Cuenta',
    'settings' => 'Ajustes',
    'settings_for' => 'Ajustes de :name',
    'preferences' => 'Preferencias',
    'connections' => 'Conexiones',
    'section_back' => 'Volver a tu trabajo',
    // The rail item for the product's own screens — superadmins only.
    'system' => 'Sistema',
    'system_mailbox' => 'Buzón',
    'system_log' => 'Registro',
    'system_audit' => 'Auditoría',
    'system_bugs' => 'Fallos e ideas',
    'system_jobs' => 'Tareas en segundo plano',
    'log_dateline' => 'Las últimas entradas del registro de la aplicación, de la más reciente — solo superadmins',
    'log_file_label' => 'Archivo',
    'log_level_label' => 'Nivel',
    'log_level_any' => 'Cualquier nivel',
    'log_query_placeholder' => 'Una palabra del mensaje o de la traza',
    'log_filter' => 'Filtrar',
    'log_window_note' => ':file ocupa :size; se han leído los últimos :read.',
    'log_capped' => 'Se muestran las :shown entradas más recientes de :matched coincidentes.',
    'log_empty' => 'Nada en esta ventana coincide.',
    'mail_system_dateline' => 'Dónde llega el correo reenviado, para todas las áreas de trabajo — solo superadmins',
    'usage_workspace_label' => 'Área de trabajo',
    'usage_workspace_go' => 'Mostrar',
    'usage_workspace_search' => 'Nombre, dirección o id',
    'usage_plan_chip' => 'Plan: :plan',
    'usage_tier_label' => 'Plan',
    'usage_tier_all' => 'Todos los planes',
    'usage_tier_option' => ':name (:count)',
    'usage_tier_personal' => 'Personas individuales',
    'usage_tier_workspace' => 'Áreas de trabajo',
    'usage_tier_personal_one' => 'Persona individual',
    'usage_tier_workspace_one' => 'Área de trabajo',
    'usage_members_count' => '{0} nadie dentro|{1} 1 persona dentro|[2,*] :count personas dentro',
    'usage_workspace_capped' => 'Se muestran las primeras :shown de :matched — busca por nombre, por la dirección del titular o por id.',
    'usage_workspace_none' => 'Ningún resultado.',

    // ⚠️ THE SETTINGS SEARCH READS THESE, and it reads them out of THIS file:
    // TasksSettingsIndex entries must start `tasks.`, so a label living in
    // `profile.php` or `security.php` would be indexed as its own key. The
    // hints are deliberately full of the words nobody puts in a heading —
    // "2FA", "Authy", "Face ID", "backup codes" — because the hint is what
    // actually does the finding.
    'settings_profile' => 'Tu perfil',
    'settings_profile_hint' => 'Tu nombre, la dirección con la que inicias sesión, tu idioma y tu zona horaria.',
    'settings_photo' => 'Tu foto',
    'settings_photo_hint' => 'La imagen que aparece junto a tu nombre en cada espacio, selector y panel.',
    'settings_password' => 'Contraseña',
    'settings_password_hint' => 'Cambia tu contraseña. Al hacerlo se cierra la sesión en todos los demás dispositivos.',
    'settings_totp' => 'Aplicación de autenticación',
    'settings_totp_hint' => 'Dos factores, verificación en dos pasos, 2FA, código de un solo uso, TOTP, Google Authenticator, 1Password, Authy.',
    'settings_email_code' => 'Código por correo',
    'settings_email_code_hint' => 'Dos factores por correo: un código enviado a tu dirección cada vez que inicias sesión.',
    'settings_recovery' => 'Códigos de recuperación',
    'settings_recovery_hint' => 'Códigos de reserva para cuando has perdido el teléfono y no puedes usar tu aplicación de autenticación.',
    'settings_paired_apps' => 'Aplicaciones vinculadas',
    'settings_paired_apps_hint' => 'Los teléfonos, relojes y tabletas conectados a esta cuenta, y la clave que tiene cada uno.',
    'settings_passkeys' => 'Claves de acceso',
    'settings_passkeys_hint' => 'Inicia sesión con Face ID, Touch ID, huella, Windows Hello o una llave de seguridad en vez de una contraseña.',

    // El panel de ajustes: las pestañas abiertas sobre la página en lugar de
    // alcanzadas navegando.
    'settings_search_placeholder' => 'Buscar en los ajustes — horas de silencio, objetivos, calendarios…',
    'settings_search_short' => 'Buscar en los ajustes…',
    'settings_search_none' => 'Ningún ajuste coincide con «:term».',
    'settings_panel_failed' => 'No se ha podido cargar esta pestaña.',
    'settings_loading' => 'Cargando…',
    'settings_retry' => 'Inténtalo de nuevo',
    'settings_tab_unavailable' => 'Todavía no está disponible.',
    'settings_back' => 'Todos los ajustes',
    'timezone_narrow' => 'Escribe más para acotar la lista',

    'teams_intro' => 'Quién puede ver qué espacios. Un espacio se comparte con un equipo y no con una lista de personas, así que un cambio aquí alcanza todos los espacios en los que ese equipo trabaja.',
    // trans_choice: la cabecera del espacio cuenta lo que hay en él.
    'task_count_bare' => '{0} tareas|{1} tarea|[2,*] tareas',
    'task_count' => '{0} Sin tareas|{1} 1 tarea|[2,*] :count tareas',
    'space_count' => '{0} Sin espacios|{1} 1 espacio|[2,*] :count espacios',

    // Visibility
    'save' => 'Guardar',
    'icon' => 'Icono',
    'space_hint' => 'Dónde se agrupa este espacio y qué pasa con él cuando el trabajo termina.',
    'duplicate_space' => 'Duplicar',
    'save_as_template' => 'Guardar como plantilla',
    'copy_space_access' => 'Copiar también personas y equipos',
    'duplicate_space_go' => 'Duplicar espacio',
    'save_template_go' => 'Guardar plantilla',
    'start_from_template' => 'Empezar desde una plantilla',
    'template_none' => 'Ninguna — espacio vacío',
    'space_templates' => 'Plantillas',
    'template_name' => 'Nombre de la plantilla',
    'danger_zone' => 'Archivar o eliminar',
    'archive_hint' => 'Archivar oculta el espacio y conserva todo. Eliminar se lleva también sus tareas.',
    'visibility' => 'Visibilidad',
    'visibility_private' => 'Privado — solo las personas elegidas',
    'visibility_personal' => 'Personal — solo tú',
    'visibility_team' => 'Equipo — equipos y personas elegidas',
    'visibility_tenant' => 'Todos los del área de trabajo',
    // Las mismas cuatro respuestas en una palabra, para el botón de audiencia
    // en la cabecera del tablero — ver app.partials.space-share.
    'visibility_short_private' => 'Privado',
    'visibility_short_personal' => 'Personal',
    'visibility_short_team' => 'Equipo',
    'visibility_short_tenant' => 'Todos',

    // Roles
    'role_owner' => 'Propietario',
    'role_editor' => 'Editor',
    'role_commenter' => 'Comentarista',
    'role_viewer' => 'Lector',
    'role_author' => 'Autor',
    // :role ya va en minúsculas. El código que usan los clientes es `forbidden`, no este texto.
    'needs_role' => 'Esto requiere el rol :role.',

    // Espacios en los que vive una tarea
    // ⚠️ "ESPACIO", NO "TABLERO": el contenedor es un `task_space` en el
    // esquema y un espacio en pantalla; "tablero" queda como el nombre de la
    // VISTA kanban (`?view=board`) y de nada más.
    'on_boards' => '{1} En 1 espacio|[2,*] En :count espacios',
    'boards' => 'Espacios',
    'add_to_board' => 'Añadir a un espacio',
    'board_name' => 'Nombre del espacio',
    'include_subtasks' => 'Incluir subtareas',
    'section' => 'Sección',
    'sections' => 'Secciones',
    'new_section' => 'Nueva sección',
    'unsectioned' => 'Sin sección',
    'section_pick_hint' => ':name — haz clic para cambiarla',
    'done_section' => 'Completa las tareas que se sueltan aquí',

    // Tasks
    'source_remove' => 'Quitar el enlace de origen',
    'source_open' => 'Abrir la página de origen',
    'tasks' => 'Tareas',
    'new_task' => 'Nueva tarea',
    'no_tasks' => 'Todavía nada. Añade una tarea abajo, o desde un día del calendario.',

    /* ⚠️ See the English file — `/mine` showing a page rather than the list. */
    'mine_truncated' => 'Se muestran las primeras :count tareas. Acota la lista con un filtro o una búsqueda para ver las demás.',
    'due' => 'Vence',
    'start' => 'Inicio',
    'due_time' => 'Hora',
    // —─ Qué reloj significa una hora de este selector ─────────────
    'schedule_zone_note' => 'Las horas son las de tu propio reloj, :zone. Una tarea para las nueve es para las nueve estés donde estés.',
    'type_task' => 'Tarea',
    'type_milestone' => 'Hito',
    'type_approval' => 'Aprobación',
    'approval_approved' => 'Aprobado',
    'approval_changes_requested' => 'Cambios solicitados',
    'approval_rejected' => 'Rechazado',
    'approve' => 'Aprobar',
    'request_changes' => 'Pedir cambios',
    'reject' => 'Rechazar',
    'field_yes' => 'Sí',
    'field_no' => 'No',
    'copy_of' => 'Copia de :title',
    'follow_up_title' => 'Seguimiento: :title',
    'follow_up_body' => 'Deriva de [:title](:url).',
    'custom_fields' => 'Campos',
    'custom_fields_hint' => 'Columnas adicionales de este espacio: un cliente, una partida, una fase. Pertenecen a este espacio — una tarea movida a otro llega sin ellas.',
    'field_name' => 'Nombre del campo',
    'field_type' => 'Tipo',
    'field_choices' => 'Opciones',
    'add_choice' => 'Añadir opción',
    'choice_clear_colour' => 'Quitar el color',
    // ---- puntos de partida en un clic
    'field_templates_hint' => 'O empieza por uno de estos: luego puedes renombrarlo, cambiar sus opciones y recolorearlas.',
    'field_template_already' => 'Esta pizarra ya tiene ese campo: ":name".',
    'template_status' => 'Estado',
    'template_status_todo' => 'Por hacer',
    'template_status_doing' => 'En curso',
    'template_status_blocked' => 'Bloqueado',
    'template_status_done' => 'Hecho',
    'template_health' => 'Estado de salud',
    'template_health_on_track' => 'Según lo previsto',
    'template_health_at_risk' => 'En riesgo',
    'template_health_off_track' => 'Fuera de plan',
    'template_effort' => 'Esfuerzo',
    'template_effort_small' => 'Pequeño',
    'template_effort_medium' => 'Mediano',
    'template_effort_large' => 'Grande',
    'template_effort_xlarge' => 'Muy grande',
    'template_review' => 'Revisión',
    'template_review_draft' => 'Borrador',
    'template_review_in_review' => 'En revisión',
    'template_review_changes' => 'Cambios solicitados',
    'template_review_approved' => 'Aprobado',
    'template_waiting_on' => 'A la espera de',
    'template_waiting_on_nobody' => 'Nadie',
    'template_waiting_on_colleague' => 'Compañero',
    'template_waiting_on_external' => 'Persona externa',
    'template_waiting_on_decision' => 'Decisión',
    'field_choices_hint' => 'Una opción por línea',
    'no_fields' => 'Todavía no hay campos.',
    'field_type_text' => 'Texto',
    'field_type_number' => 'Número',
    'field_type_date' => 'Fecha',
    'field_type_select' => 'Desplegable',
    'field_type_checkbox' => 'Casilla',
    'label_name' => 'Nombre de la etiqueta',
    'add_section' => 'Añadir sección',
    'personal_space' => 'Personal',
    // What a card, a chip, a row or the drawer calls the reader's own board.
    // Not its name: "My tasks" under a task title reads as a heading.
    'personal_task' => 'Tarea personal',
    // The app bar's heading on a task's own page when its board has gone.
    // `tasks.space_id` is NOT NULL, so this names a deleted board rather
    // than a task that never had one.
    'no_space' => 'Sin espacio',
    'preview' => 'Vista previa',
    'personal_space_hint' => 'Solo tú puedes ver este espacio.',
    'add_to_personal' => 'Mis tareas (personal)',
    'collapse_section' => 'Plegar o desplegar esta sección',
    'section_name' => 'Nombre de la sección',
    'when_today' => 'Hoy',
    'when_tomorrow' => 'Mañana',
    'when_yesterday' => 'Ayer',
    'when_monday' => 'Lunes',
    // ⚠️ THE MAGNITUDE, NOT THE FACT — see the English file for why.
    'days_late' => ':count día de retraso|:count días de retraso',
    'assignee' => 'Responsable',
    'collaborators' => 'Colaboradores',
    'add_collaborator' => 'Añadir colaborador',
    'unassigned' => 'Sin asignar',
    'subtasks' => 'Subtareas',
    'subtask_view' => 'Filtrar y ordenar subtareas',
    'open_task_details' => 'Abrir los detalles',
    'nested_subtasks' => 'Tiene subtareas propias — ábrela para verlas',
    'subtask_of' => 'Subtarea de :name',
    'priority' => 'Prioridad',
    'priority_low' => 'Baja',
    'priority_medium' => 'Media',
    'priority_high' => 'Alta',
    'priority_urgent' => 'Urgente',
    'completed' => 'Completada',

    // Collaboration
    'comments' => 'Comentarios',
    'attachments' => 'Adjuntos',
    'follow' => 'Seguir',
    'following' => 'Lo sigues',
    'move_to_space' => 'Mover a un espacio…',
    'more_actions' => 'Más acciones',
    'edit' => 'Editar',
    'followers' => 'Seguidores',
    'follower' => 'Seguidor',
    'event_created' => 'creó esta tarea',
    'event_assigned' => 'se la asignó a :name',
    'event_unassigned' => 'quitó la persona asignada',
    'event_moved' => 'la movió de :from a :to',
    'event_moved_space' => 'la movió a otro espacio',
    'event_moved_within' => 'cambió su posición en la lista',
    'event_completed' => 'la completó',
    'event_reopened' => 'la reabrió',
    'event_commented' => 'comentó',
    'event_comment_pinned' => 'fijó un comentario',
    'event_comment_unpinned' => 'dejó de fijar un comentario',
    'event_attached' => 'adjuntó :file',
    'event_a_file' => 'un archivo',
    'event_labels_added' => 'añadió :labels',
    'event_labels_removed' => 'quitó :labels',
    'event_labels_changed' => 'añadió :added y quitó :removed',
    'event_labels_touched' => 'cambió las etiquetas',
    'event_duplicated' => 'hizo una copia: :title',
    'event_followed_up' => 'inició un seguimiento: :title',
    'event_converted_to_space' => 'convirtió esto en un espacio: :name',
    'event_follower_added' => 'puso a :name en esta tarea',
    'event_follower_removed' => 'quitó a :name de esta tarea',
    'event_somebody' => 'alguien',
    'event_a_space' => 'un espacio',
    'event_merged' => 'fusionó un duplicado con esta tarea: :title',
    'event_converted_to_note' => 'convirtió esto en una nota: :title',
    'event_converted_from_note' => 'creó esto a partir de una nota: :title',
    'event_a_note' => 'una nota',
    'event_type_changed' => 'convirtió esto en :to',
    'event_approval_approved' => 'lo aprobó',
    'event_approval_changes_requested' => 'pidió cambios',
    'event_approval_rejected' => 'lo rechazó',
    'event_a_task' => 'una tarea',
    'event_someone' => 'Alguien',
    // Email to task — véase dev-docs/proposals/2026-08-29-tasks-email-to-task-design.md.
    // ⚠️ :from ES EL REMITENTE, que solo dice de dónde viene el texto: quien
    // encamina el mensaje es el token de la dirección, nunca el remitente. La
    // persona que aparece junto a esta frase es la dueña de la dirección secreta.
    'event_email_inbound' => 'recibió esto por correo de :from',

    // Los eventos que dejan los campos de una tarea al cambiar — véase
    // dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md §4.5.
    'event_due_set' => 'fijó la fecha límite en :date',
    'event_due_moved' => 'movió la fecha límite del :from al :to',
    'event_due_cleared' => 'quitó la fecha límite',
    'event_due_touched' => 'cambió la fecha límite',
    'event_priority_set' => 'fijó la prioridad en :priority',
    'event_priority_cleared' => 'quitó la prioridad',
    'event_priority_touched' => 'cambió la prioridad',
    'event_renamed' => 'la renombró — se llamaba ":from"',
    'event_described' => 'editó la descripción',
    'event_deleted' => 'la movió a la papelera',
    'event_deleted_with' => 'la movió a la papelera, con :count subtareas',
    'event_field_set' => 'fijó :field en :value',
    'event_field_cleared' => 'vació :field',
    'event_a_field' => 'un campo',
    'event_time_logged' => 'registró :time',

    // ── Las filas que hablan de un ESPACIO y no de una tarea. Fase 6 de
    // dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
    'event_space_created' => 'creó este espacio',
    'event_space_duplicated' => 'duplicó este espacio desde ":from"',
    'event_space_renamed' => 'renombró el espacio — se llamaba ":from"',
    'event_space_member_added' => 'dio acceso a :name como :role',
    'event_space_member_removed' => 'quitó a :name de este espacio',
    'event_space_team_added' => 'dio acceso al equipo :name como :role',
    'event_space_team_removed' => 'quitó al equipo :name de este espacio',
    'event_space_visibility' => 'cambió quién puede ver este espacio: :to',
    'event_space_archived' => 'archivó este espacio',
    'event_space_restored' => 'restauró este espacio',
    'event_note_created' => 'escribió la nota ":title"',
    'event_note_edited' => 'reescribió la nota ":title"',
    'event_note_deleted' => 'eliminó la nota ":title"',
    'event_note_restored' => 'restauró la nota ":title"',
    'event_note_restored_version' => 'restauró una versión anterior de la nota ":title"',
    'event_some_role' => 'miembro',

    // ── Las filas que hablan del ÁREA DE TRABAJO y no de un espacio — ver
    // Activity::TYPE_MEMBER_JOINED. Solo quien ADMINISTRA el área de trabajo
    // las ve: son el historial de quién entró, y por qué puerta.
    'event_member_joined_invitation' => 'se unió al área de trabajo como :role, con una invitación',
    'event_member_joined_link' => 'se unió al área de trabajo como :role, con un enlace abierto',
    // Las mismas dos frases sin el rol, para una fila cuyo rol esta versión
    // no sabe nombrar.
    'event_member_joined_invitation_no_role' => 'se unió al área de trabajo con una invitación',
    'event_member_joined_link_no_role' => 'se unió al área de trabajo con un enlace abierto',
    'event_a_workspace' => 'un área de trabajo',

    // ── La página de novedades: el registro del módulo, no la campana que
    // clasifica. Véase dev-docs/proposals/2026-08-31-tasks-activity-feed-design.md.
    // ⚠️ NO "Actividad": esa palabra es de Proyectos en esta aplicación — la
    // misma colisión por la que aquí una tarea sigue siendo "task".
    'activity' => 'Novedades',
    'activity_filter_board' => 'Espacio',
    'activity_filter_kind' => 'Qué pasó',
    'activity_filter_window' => 'Hasta dónde',
    'activity_all_boards' => 'Todos los espacios',
    'activity_all_kinds' => 'Todo',
    'activity_kind_done' => 'Completadas y reabiertas',
    'activity_kind_said' => 'Escrito',
    'activity_kind_when' => 'Fechas límite y tiempo',
    'activity_kind_who' => 'Personas',
    'activity_kind_where' => 'Movidas',
    'activity_kind_new' => 'Creadas y a la papelera',
    'activity_window_days' => 'el último día|los últimos :count días',
    'activity_last_looked' => 'miraste el :at',
    'activity_new_above' => 'Novedades desde la última vez',
    'activity_today' => 'Hoy',
    'activity_yesterday' => 'Ayer',
    // ⚠️ EL VOCABULARIO DEL TIEMPO RELATIVO — ver el archivo inglés.
    // «hace» PRECEDE al valor en español, y ese es justamente el motivo por el
    // que la frase entera se compone desde :value en lugar de añadir un sufijo:
    // concatenar daba "3 días hace".
    'activity_date_today' => 'Hoy',
    'activity_date_yesterday' => 'Ayer',
    'time_ago_pattern' => 'hace :value',
    'time_from_now_pattern' => 'dentro de :value',
    'time_just_now' => 'ahora mismo',
    'time_year' => 'año',
    'time_years' => 'años',
    'time_month' => 'mes',
    'time_months' => 'meses',
    'time_day' => 'día',
    'time_days' => 'días',
    'time_hour' => 'hora',
    'time_hours' => 'horas',
    'time_minute' => 'minuto',
    'time_minutes' => 'minutos',
    'activity_more_changes' => '1 cambio más|:count cambios más',
    'activity_empty' => 'En el último día no pasó nada que puedas ver.|En los últimos :count días no pasó nada que puedas ver.',
    'activity_empty_filtered' => 'En el último día no pasó nada de eso que puedas ver.|En los últimos :count días no pasó nada de eso que puedas ver.',
    'activity_more' => 'Mostrar más',
    'activity_show' => 'Mostrar',
    'activity_only_person' => 'Estás viendo una sola persona.',
    'activity_only_named' => 'Estás viendo solo a :name.',
    'activity_show_everyone' => 'Mostrar a todos',
    // ⚠️ EL TÍTULO DE UN MENSAJE SIN ASUNTO, con nuestras palabras y no las de
    // la cabecera: varios clientes escriben «(sin asunto)» en lugar de omitir el
    // campo, y fiarse de ella daría a cada quien el título que escribió su
    // propio programa de correo.
    'mail_task_untitled' => 'Correo sin asunto',

    // ---------------------------------------------------------------------
    // Correo a tarea — la pestaña de ajustes (fase E2).
    // Véase dev-docs/modules/tasks/email-to-task.md.
    // ---------------------------------------------------------------------
    'mail_to_task' => 'Correo a tarea',
    'mail_dateline' => 'Tu propia dirección y lo que llega a ella',
    'mail_intro' => 'Reenvía un mensaje a tu dirección y se convierte en una tarea de tu espacio personal, normalmente en menos de un minuto.',
    // ⚠️ ES EL ESTADO EN QUE LA APLICACIÓN LLEGA, no un error: quien lee esta
    // frase no ha hecho nada mal.
    'mail_not_configured' => 'Este producto todavía no tiene un buzón de tareas, así que no hay ninguna dirección que darte. Un superadmin lo configura en Sistema.',
    'mail_address_heading' => 'Tu dirección',
    'mail_address_label' => 'Reenvía el correo a',
    'mail_address_hint' => 'El asunto pasa a ser el título y el mensaje, la primera nota. Los adjuntos todavía no viajan.',
    // ⚠️ EL SENTIDO CONTRARIO AL DE LOS FEEDS: un feed saca tu trabajo, esta
    // dirección deja que quien la conozca te meta trabajo dentro.
    'mail_secret_note' => 'Cualquiera que conozca esta dirección puede poner una tarea en tu lista. Trátala como una contraseña: no la pegues en un documento compartido ni en una conversación pública y, si lo haces, vuelve a emitirla.',
    'mail_regenerate' => 'Volver a emitir',
    'mail_regenerate_hint' => 'Crea una dirección nueva. A partir de ese momento se ignora todo lo que llegue a la anterior.',
    'mail_regenerate_confirm' => '¿Volver a emitir tu dirección? La anterior deja de funcionar de inmediato, incluido un mensaje que ya vaya de camino, y no se puede recuperar.',
    'mail_regenerated' => 'Ya tienes una dirección nueva.',
    'mail_regenerate_failed' => 'No se ha podido volver a emitir la dirección. Sigue siendo la de antes.',
    'mail_switch_heading' => 'Recepción del correo',
    'mail_enabled_label' => 'Convertir en tareas el correo enviado a mi dirección',
    'mail_enabled_hint' => 'Al desmarcarlo pausas la dirección sin renunciar a ella: mientras está en pausa no se crea nada, y al volver a activarla recuperas la misma dirección.',
    'mail_paused_hint' => 'Tu dirección está en pausa. Todo lo que llega se ignora y no se crea ninguna tarea. Al volver a activarla recuperas la misma dirección: no se te da una nueva.',
    'mail_switch_on' => 'Tu dirección vuelve a recibir.',
    'mail_switch_off' => 'Tu dirección está en pausa.',
    'mail_switch_failed' => 'No se ha podido guardar. Tu dirección sigue como estaba.',

    // El buzón de la instancia — solo lo ve un superadmin.
    'mail_instance_heading' => 'El buzón de tareas',
    'mail_instance_intro' => 'Un solo buzón para todo el producto, para todas las áreas de trabajo. La dirección de cada persona es esta con su propio secreto entre el nombre y la @.',
    'mail_instance_state_on' => 'Este buzón se consulta cada minuto.',
    'mail_instance_state_off' => 'No se consulta nada: todavía falta la dirección, el servidor, la cuenta o la contraseña.',
    'mail_source_label' => 'De dónde se lee el correo',
    'mail_source_imap' => 'Un buzón IMAP',
    'mail_source_resend' => 'Resend',
    'mail_source_hint' => 'Resend recibe en el dominio desde el que ya envía y el poller lo lee por la API: sin buzón y sin contraseña. IMAP sigue siendo compatible y es la forma más antigua; los campos de abajo son suyos y se conservan en ambos casos.',
    'mail_source_resend_missing' => 'Resend está seleccionado pero no hay ninguna API key en el entorno, así que no se lee nada. Define RESEND_API_KEY y reconstruye la caché de configuración.',
    'mail_instance_address_label' => 'Dirección de tareas',
    'mail_instance_address_hint' => 'La dirección a la que se reenvía el correo, antes del secreto. Si la vacías, desactivas correo a tarea para todo el mundo, en todas las áreas de trabajo.',
    'mail_imap_host_label' => 'Servidor IMAP',
    'mail_imap_port_label' => 'Puerto',
    'mail_imap_encryption_label' => 'Cifrado',
    'mail_imap_username_label' => 'Cuenta',
    'mail_imap_username_hint' => 'Déjalo vacío para entrar con la dirección de arriba, que es lo que casi siempre quiere un buzón dedicado.',
    'mail_imap_password_label' => 'Contraseña',
    'mail_password_kept' => 'Hay una contraseña guardada. Deja el campo vacío para conservarla.',
    'mail_password_none' => 'Todavía no hay ninguna contraseña, así que no se recoge nada.',
    'mail_imap_folder_label' => 'Carpeta',
    'mail_instance_save' => 'Guardar el buzón',
    'mail_instance_saved' => 'El buzón queda guardado.',
    // ⚠️ DICHO DONDE SE ELIGE EL BUZÓN, no descubierto después. Esta tubería no
    // responde nunca a nadie, y esa es la propiedad que hay que defender.
    'mail_instance_inbound_note' => 'Usa un buzón desde el que nadie responda. De aquí no sale nunca nada — ni rebote, ni acuse, ni respuesta automática — porque una respuesta le confirmaría a un desconocido que una dirección secreta existe de verdad.',
    'mail_address_invalid' => 'Esto no parece una dirección de correo.',
    'mail_port_invalid' => 'El puerto tiene que ser un número entre 1 y 65535.',
    'mail_encryption_invalid' => 'Elige uno de los tipos de cifrado que se ofrecen.',
    'mail_field_invalid' => 'Esto no tiene buena pinta para este campo.',
    'mail_field_too_long' => 'Esto es demasiado largo para este campo.',
    // ⚠️ SE RECHAZA, NO SE GUARDA: un buzón que ya lleva un + en el nombre no
    // puede corresponder a nadie, porque el secreto se lee desde el PRIMER + y
    // el nombre quedaría cortado por la mitad. Aceptarlo le daría a toda la
    // instancia una dirección que en silencio no recoge nada.
    'mail_address_no_plus' => 'La dirección no puede llevar un "+". El secreto de cada persona va después del + de esta dirección, así que una que ya lo tenga no correspondería nunca a nadie.',

    // Qué ha hecho hasta ahora quien lee el buzón — solo para superadmins: son
    // datos de lectura, ninguna credencial.
    'mail_poll_heading' => 'Qué ha encontrado la lectura',
    'mail_poll_never' => 'Este buzón todavía no se ha leído.',
    'mail_poll_last' => 'Última lectura :when.',
    'mail_poll_count' => 'Lecturas hasta ahora: :count. Leído hasta el mensaje :uid del buzón.',
    'mail_poll_ok' => 'La última lectura no informó de ningún error.',
    'mail_poll_error' => 'La última lectura falló el :when: :error',
    'mail_poll_quarantined' => 'Mensajes abandonados y saltados: :count. No están en ninguna tarea ni en ninguna fila del registro.',

    'no_timeline' => 'Todavía no ha pasado nada.',
    'timeline' => 'Actividad',
    'activity_all' => 'Toda la actividad',
    'archive_files' => '{0} ningún archivo|{1} 1 archivo|[2,*] :count archivos',
    'archive_entries' => '{1} 1 elemento|[2,*] :count elementos',
    'archive_unreadable' => 'No se pudo leer este archivo comprimido. Descárgalo para abrirlo.',
    'archive_folders' => '{1} 1 carpeta|[2,*] :count carpetas',
    'archive_empty' => 'Este archivo comprimido está vacío.',
    'archive_truncated' => '… y :count más sin listar.',
    'attachment_drop_lead' => 'Arrastra aquí los archivos para adjuntarlos',
    'attachment_drop_sub' => 'o haz clic para elegirlos — hasta :mb MB cada uno',
    'attachment_drop_limit' => 'Hasta :mb MB cada uno',

    'quick_add_files_hint' => 'Adjunta archivos — o suéltalos en cualquier punto de este cuadro',
    'attachment_missing' => 'No se recibió ningún archivo.',
    'attachment_storage_unwritable' => 'El almacenamiento de adjuntos no admite escritura.',
    'trash' => "Papelera",
    'trash_empty' => "No se ha eliminado nada.",
    // La búsqueda de la papelera, y lo que dice cuando no encuentra nada.
    'trash_search' => 'Busca en la papelera',
    'trash_no_results' => 'En la papelera no hay nada que coincida con «:term».',
    // Lo que cuenta la cabecera mientras hay una búsqueda activa.
    'trash_match_count' => '{0} coincidencias|{1} coincidencia|[2,*] coincidencias',
    'trash_intro' => "Las tareas y notas eliminadas permanecen aquí :days días y después desaparecen definitivamente.",
    'trash_restore' => "Restaurar",
    'trash_deleted_by' => "eliminada por :name",
    'trash_deleted_by_you' => "eliminada por ti",
    'trash_days_left' => "quedan :count días",
    'trash_days_left_one' => "Último día",
    'trash_expired' => "A punto de desaparecer",
    'trash_subtasks' => "con :count subtarea(s)",
    'trash_no_repeat' => "Una tarea restaurada no vuelve a repetirse: su regla de repetición se eliminó al borrarla.",
    // ---- Eliminación definitiva. Cadenas distintas de las del borrado normal:
    // en el resto del módulo "Eliminar" es el borrado reversible.
    'trash_purge' => "Eliminar definitivamente",
    'trash_empty_all' => "Vaciar la papelera",
    'trash_selected' => "seleccionadas",
    'trash_clear_selection' => "Salir de la selección",
    'trash_select_row' => "Seleccionar :title",
    'event_restored' => "ha restaurado esta tarea",
    'event_restored_with' => "ha restaurado esta tarea y :count más",
    'attachment_name_unavailable' => 'No se ha encontrado un nombre libre para este archivo. Prueba a renombrarlo.',
    'attachment_unreadable' => 'No se ha podido leer el archivo subido.',
    'add_task_on' => 'Añadir una tarea el :date',
    'timeline_view' => 'Cronograma',

    // ---- El Gantt: el mismo gráfico que la línea de tiempo, con una pregunta
    // más difícil. La línea de tiempo responde "cómo se distribuye todo esto";
    // este responde "qué depende de qué".
    'gantt_view' => 'Gantt',
    'gantt_summary_of' => 'Abarca sus subtareas',
    'gantt_subtasks_deeper' => '{1} 1 más dentro|[2,*] :count más dentro',
    'gantt_grid_hint' => 'Las columnas son las que dibuja tu lista.',
    'gantt_links_undrawn' => '{1} 1 enlace que no se dibuja aquí|[2,*] :count enlaces que no se dibujan aquí',
    'gantt_detail' => 'Cuánto gráfico: un cronograma esencial o el Gantt completo',
    'gantt_critical' => 'La ruta crítica: el trabajo que no puede retrasarse sin mover el final',
    'gantt_critical_short' => 'Ruta crítica',
    // The word over the view picker's panel — the dropdown the five tabs
    // become on a phone. See app.partials.view-switch.
    'view' => 'Vista',

    // ---- Qué pantallas ofrece un tablero: la forma del tablero mismo, que
    // decide su propietario y ve todo el que lo lee. No es una preferencia,
    // que es lo que significa cualquier otra palabra sobre "vista" aquí.
    // Ver App\Services\SpaceTabs.
    'tabs' => 'Pestañas',
    'tabs_hint' => 'Qué pantallas ofrece este espacio a todo el que lo lee. Board, Lista y Calendario están siempre.',
    'tab_always_shown' => 'Siempre visible',
    'tab_toggle' => 'Mostrar u ocultar esta pestaña',
    'tabs_off_hint' => 'Un enlace a una pestaña desactivada abre el board.',
    'saved_view_unavailable' => 'Este espacio ya no ofrece la pantalla que abre esta vista.',

    // ---- Notas: lo que el equipo SABE, en ?view=notes, en vez de lo que tiene
    // que hacer. Una nota no tiene responsable ni fecha límite.
    'notes_view' => 'Notas',
    'notes_count' => '{0} Sin notas|{1} 1 nota|[2,*] :count notas',
    'notes_count_title' => 'Notas de este espacio',
    'notes_empty' => 'Todavía no hay notas en este espacio.',
    'notes_empty_hint' => 'Guarda aquí lo que el equipo debe recordar: cómo se hace algo, qué se decidió, a quién preguntar.',
    // ⚠️ Las mismas dos, para un espacio con un solo lector. Ver lang/en.
    'notes_personal_empty' => 'Todavía no hay notas privadas.',
    'notes_personal_empty_hint' => 'Guarda aquí lo que necesitas recordar: cómo se hace algo, qué decidiste, a quién preguntar. Nadie más puede verlas.',
    'notes_empty_search' => 'Ninguna nota coincide con lo que has pedido.',
    'notes_truncated' => 'Se muestran las :count notas editadas más recientemente. Busca para encontrar las demás.',
    'notes_search' => 'Buscar en las notas',
    'notes_search_clear' => 'Borrar la búsqueda',
    'notes_clear' => 'Limpiar',
    'note_new' => 'Nueva nota',
    'notes_index_title' => 'Notas',
    'notes_index_empty' => 'Aún no hay notas en ninguno de tus espacios.',
    'notes_pick_space' => '¿En qué espacio va la nota?',
    'note_untitled' => 'Nota sin título',
    'space_untitled' => 'Espacio sin título',
    'note_title' => 'Título',
    'note_title_placeholder' => '¿De qué trata?',
    'note_body' => 'Nota',
    'note_body_placeholder' => 'Escribe lo que el equipo necesita saber. Escribe @ para nombrar a alguien, / para enlazar una tarea.',
    // ⚠️ Y no ofrece `@`: en un espacio privado no hay a quién nombrar.
    'note_personal_body_placeholder' => 'Escribe lo que necesitas recordar. Escribe / para enlazar una tarea.',
    'note_cancel' => 'Cancelar',
    'note_delete' => 'Eliminar la nota',
    'note_saved' => 'Nota guardada.',
    'note_deleted' => 'Nota eliminada.',
    'note_pick' => 'Elige una nota para leerla.',
    'note_pick_hint' => 'O empieza una nueva.',
    'note_by' => 'De :name',
    'note_edited_by' => 'Última edición de :name',
    'note_conflicted_copy' => ':title (versión de :name)',
    'note_forked_notice' => 'Otra persona modificó antes esta nota, así que tus cambios se guardaron en una copia aparte, ":title".',
    'note_edited_when' => 'Última edición :when',
    'note_linked_from' => 'Enlazada desde',
    'note_contents' => 'Contenido',
    'note_from_task' => 'Antes de ser una nota era una tarea.',
    'note_read_only' => 'Puedes leer este espacio, así que puedes leer sus notas. Escribir una requiere permisos de edición en el espacio.',
    'note_gone' => 'Esa nota ya no está.',
    // The daily note (D1 of dev-docs/2026-10-29-daily-note.md). ROOT keys, never `js`: the phone's
    // catalogue is built from the root group, and the web receives these as props.
    'journal_folder' => 'Diario',
    'journal_template_name' => 'Diaria',
    'journal_today' => 'La nota de hoy',
    'journal_prev_day' => 'Día anterior',
    'journal_next_day' => 'Día siguiente',
    'journal_priority' => 'Prioridad del día',
    'journal_due' => 'Vencen',
    'journal_done' => 'Hechas',
    'journal_habits' => 'Hábitos',
    'journal_day_plan' => 'Día',
    'journal_empty_past' => 'Nada registrado para este día',
    'journal_empty_future' => 'Nada planeado todavía',
    'journal_state_kept' => 'Cumplido',
    'journal_state_missed' => 'Fallido',
    'journal_state_skipped' => 'Omitido',
    // ---- El post-it: una nota puesta encima de la página desde la que se
    // abrió.
    'note_open' => 'Abrir la nota',
    'postit_body_placeholder' => 'Escribe lo que el equipo necesita saber. Escribe / para títulos, listas y más.',
    'postit_shade' => 'Plegar a la barra del título',
    'postit_unshade' => 'Desplegar',
    'postit_close' => 'Cerrar esta nota',
    'postit_rename' => 'Renombrar esta nota',
    'note_postit' => 'Abrir como post-it',
    'postit_failed' => 'No se ha podido abrir esa nota.',
    'postit_colour' => 'Color de la nota',
    'postit_colour_default' => 'Predeterminado (:name)',
    'postit_colour_yellow' => 'Amarillo',
    'postit_colour_pink' => 'Rosa',
    'postit_colour_blue' => 'Azul',
    'postit_colour_green' => 'Verde',
    'postit_colour_orange' => 'Naranja',
    'postit_colour_lilac' => 'Lila',
    'note_link_task' => 'Enlazar una tarea',
    'note_link_task_none' => 'Ninguna tarea coincide.',
    'note_link_tasks' => 'Tareas',
    'note_link_notes' => 'Notas',
    'notes_pinned' => 'Fijadas',
    'notes_pin_drop' => 'Suelta aquí para fijar',
    'notes_unfiled' => 'Sin carpeta',
    'note_menu' => 'Qué puedes hacer con esta nota',
    'note_label' => 'Etiqueta',
    'note_label_any' => 'Cualquier etiqueta',
    'note_labels' => 'Etiquetas',
    'note_move_to' => 'Mover a',
    'note_move_refused' => 'Elige otro espacio de esta área de trabajo que puedas editar.',
    'note_move_journal' => 'La nota de un día se queda en tu diario: no puede pasar a otro espacio.',
    'note_labels_none' => 'Este espacio aún no tiene etiquetas',
    'note_pin' => 'Fijar arriba',
    'note_unpin' => 'Dejar de fijar',
    'note_pinned' => 'Fijada arriba en la lista',
    'note_folder' => 'Carpeta',
    'note_folder_or_new' => 'o una carpeta nueva',
    'note_workspace_hint' => 'Dónde se guardará esta nota. Una nota se queda en el espacio de trabajo en el que se escribió.',
    'note_folder_new' => 'Nueva carpeta',
    'note_folder_add' => 'Añadir la carpeta',
    'note_folder_name' => 'Nombre de la carpeta',
    'note_folder_rename' => 'Renombrar la carpeta',
    'note_folder_rename_save' => 'Renombrar',
    'note_folder_delete' => 'Eliminar la carpeta',
    'folder_move_into_itself' => 'Una carpeta no puede ir dentro de sí misma.',
    'folder_top_level' => 'Nivel superior',
    'share_folder_move_confirm' => 'Esa carpeta está compartida. Mover esta carpeta allí hace público todo lo que contiene. ¿Continuar?',
    'share_folder_via_parent' => 'Compartida por la carpeta superior',
    'note_folder_share' => 'Compartir la carpeta',
    'note_folder_empty' => 'Todavía no hay nada aquí.',
    'note_sort' => 'Orden',
    'note_sort_manual' => 'Como las habéis puesto',
    'note_sort_name' => 'Nombre, de la A a la Z',
    'note_sort_name_desc' => 'Nombre, de la Z a la A',
    'note_sort_added' => 'Primero las más recientes',
    'note_sort_oldest' => 'Primero las más antiguas',
    'note_sort_edited' => 'Editadas hace poco',
    'note_sort_author' => 'Quién las editó',
    'note_folder_any' => 'Cualquier carpeta',
    'note_by' => 'Editada por',
    'note_by_anyone' => 'Cualquiera',
    'note_import' => 'Importar',
    'note_import_hint' => 'Markdown, Word o texto sin formato. Una nota por archivo.',
    'note_import_made' => '{0}No se pudo leer nada|{1}Una nota importada|[2,*]:count notas importadas',
    'note_import_nothing' => 'Ahí no se pudo leer nada como nota.',
    'note_import_into' => 'Insertar un archivo',
    'note_shared_only' => 'Compartidas públicamente',
    'note_is_shared' => 'Compartida públicamente',
    'note_pinned_only' => 'Solo las notas fijadas',
    // El espejo de las dos líneas de abajo: ya no hay tirador, una nota se
    // arrastra manteniéndola pulsada, y esto es lo único que lo dice.
    // El inverso de `sorted_no_drag`: ya no hay tiradores, así que nada en la
    // pantalla dice que el gesto existe. La segunda mitad importa tanto como
    // la primera — quien acaba de descubrir que se arrastra deja de pulsar.
    'hint_show' => 'Mostrar la sugerencia',
    'hint_hide' => 'Ocultar la sugerencia',
    'board_drag_hint' => 'Arrastra una tarjeta para reordenarla o moverla a otra columna. Haz clic para abrirla.',
    'calendar_drag_hint' => 'Arrastra una tarea a otro día, o a Sin fecha límite para quitársela. Haz clic para abrirla.',
    'agenda_drag_hint' => 'Arrastra una tarea a otra hora, arriba a Todo el día, o a Sin fecha límite para quitársela. Haz clic en una tarea para abrirla, o en una hora vacía para añadir una. Pellizca el trackpad para cambiar la altura de una hora.',
    'days_drag_hint' => 'Arrastra una tarea a otro día u otra hora, arriba a Todo el día para quitarle la hora, o a Sin fecha límite para quitarle la fecha. Haz clic en una tarea para abrirla, o en una hora vacía para añadir una. Pellizca el trackpad para cambiar la altura de una hora.',
    // La herramienta de la línea de tiempo: el ancho de una columna.
    'timeline_zoom' => 'Zoom del gráfico',
    'timeline_zoom_in' => 'Días más anchos',
    'timeline_zoom_out' => 'Días más estrechos',
    // La herramienta de la agenda: la altura de una hora.
    'agenda_zoom' => 'Altura de las horas',
    'agenda_zoom_in' => 'Horas más altas',
    'agenda_zoom_out' => 'Horas más bajas',
    'notes_drag_hint' => 'Arrastra una nota para reordenarla, o sobre una carpeta para archivarla.',
    'notes_sorted_no_drag' => 'Ordenadas por :order, así que no se pueden arrastrar. Elige «Como las habéis puesto» para moverlas.',
    'notes_filtered_no_drag' => 'La lista está filtrada, así que no se pueden arrastrar. Quita los filtros para moverlas.',
    'notes_spanned_no_drag' => 'Esta lista reúne las notas de todos los espacios que puedes ver, y cada una dice en qué espacio está. Para ordenarlas a mano, abre la vista Notas de ese espacio.',
    'notes_show_more' => '{1} Mostrar 1 más|[2,*] Mostrar :count más',
    'notes_show_rest' => 'Busca o filtra para ver el resto',
    'result_count_notes' => '{0} ninguna nota|{1} 1 nota|[2,*] :count notas',
    'result_count_files' => '{0} ningún archivo|{1} 1 archivo|[2,*] :count archivos',
    'result_kind_note' => 'Nota',
    'result_kind_file' => 'Archivo',

    // ---- Archivos: todo el archivador de un espacio, en ?view=files.
    'files_view' => 'Archivos',
    'files_count' => '{0} Sin archivos|{1} 1 archivo|[2,*] :count archivos',
    'files_empty' => 'Aún no hay archivos en este espacio.',
    // ⚠️ Y lo mismo en un espacio con un solo lector. Ver notes_personal_empty.
    'files_personal_empty' => 'Aún no hay archivos en tus tareas.',
    'files_empty_hint' => 'Todo lo que adjuntes a una tarea aquí aparece en esta lista.',
    'files_truncated' => 'Se muestran los :count archivos más recientes de este espacio. Acota la lista para encontrar los más antiguos.',
    'files_empty_filtered' => 'Ningún archivo coincide con lo que has pedido.',
    'files_search_placeholder' => 'Busca por nombre de archivo o de tarea',
    'files_type_all' => 'Cualquier tipo',
    'files_type_image' => 'Imágenes',
    'files_type_pdf' => 'PDF',
    'files_type_doc' => 'Documentos',
    'files_type_sheet' => 'Hojas de cálculo',
    'files_type_text' => 'Texto',
    'files_type_audio' => 'Audio',
    'files_type_video' => 'Vídeo',
    'files_type_archive' => 'Archivos comprimidos',
    'files_type_other' => 'Todo lo demás',
    'files_by_all' => 'Cualquiera',
    'files_by' => 'Subido por',
    'files_sort_recent' => 'Primero los más recientes',
    'files_sort_oldest' => 'Primero los más antiguos',
    'files_sort_name' => 'Por nombre',
    'files_sort_largest' => 'Primero los más grandes',
    'files_uploader_unknown' => 'Ya no está aquí',
    'files_layout_grid' => 'Cuadrícula',
    'files_layout_list' => 'Lista',
    'files_clear' => 'Limpiar',
    'files_open_task' => 'Abrir :task',
    'files_open_note' => 'Abrir la nota :note',
    'files_download' => 'Descargar',
    'files_preview' => 'Vista previa',
    'files_total_size' => ':size en total',
    'drag_hint' => 'Arrastra para mover',
    'label_org_wide' => 'Todos los espacios',
    'linked_project' => 'Proyecto vinculado',
    'no_linked_project' => 'Ningún proyecto',
    'linked_project_hint' => 'Vincula este espacio a un proyecto, de modo que el trabajo de aquí se sume a su presupuesto y a sus plazos.',
    'linked_project_hidden' => 'Este espacio está vinculado a un proyecto que no puedes abrir. El vínculo se mantiene tal cual.',
    'part_of_activity' => 'Parte de',
    'no_activity' => 'No vinculada a una actividad',
    'filter_by_project' => 'Proyecto',
    'all_projects' => 'Todos los proyectos',
    'apply' => 'Aplicar',
    'time_logged' => 'Tiempo registrado',
    'log_time' => 'Registrar',
    'time_placeholder' => '90, 1h30, 1.5h',
    'time_amount' => 'Cuánto tiempo',
    'time_date' => 'Día en que se hizo el trabajo',
    'time_note' => 'Qué hiciste (opcional)',
    'time_must_be_positive' => 'Registra al menos un minuto.',
    'time_too_long' => 'Es más que el trabajo de un día en una sola tarea: regístralo en los días en que se hizo.',
    'time_needs_a_date' => 'Falta el día en que se hizo el trabajo.',
    'time_not_understood' => 'Introduce minutos, o algo como 1h30.',
    'no_time_logged' => 'Aún no hay tiempo registrado.',

    // ── El reloj en marcha. Propone; nunca afirma.
    'timer_start' => 'Poner en marcha',
    'timer_stop' => 'Parar',
    'timer_discard' => 'Descartar',
    'space_name' => 'Nombre',
    'name_this_space' => 'Ponle nombre a este espacio',
    'face_search_none' => 'No hay coincidencias.',
    'space_picture_postponed' => 'El espacio se creó, pero no se pudo guardar su imagen.',
    'space_name_needed' => 'Un espacio necesita un nombre.',
    'space_share_off' => 'Quitar de la lista',
    'space_description' => 'Descripción',
    'space_description_placeholder' => 'Para qué sirve este espacio.',
    'who_can_see' => 'Quién puede ver este espacio',
    // El control de la cabecera del tablero para las tres preguntas de
    // arriba: quién lo ve, quién figura en él, qué equipos tienen acceso.
    'access' => 'Acceso',
    'copy_space_link' => 'Copiar el enlace del espacio',
    'access_count' => ':count persona puede ver este espacio|:count personas pueden ver este espacio',
    'icon_and_colour' => 'Icono y color',
    // ── La cara de un tablero: icono, emoji o imagen ──
    'face_icon' => 'Icono',
    'face_emoji' => 'Emoji',
    'face_picture' => 'Imagen',
    'emoji_own' => 'O cualquier emoji que escriba tu teclado',
    'emoji_none' => 'Sin emoji',
    'emoji_not_one' => 'Eso no es un solo emoji.',
    'space_picture_choose' => 'Elige una imagen',
    'space_picture_remove' => 'Quitar la imagen',
    'space_picture_hint' => 'Cuadrada se ve mejor. Hasta :size MB; se vuelve a guardar como JPEG de :px px.',
    'space_image_not_an_image' => 'Ese archivo no es una imagen que se pueda leer.',
    'space_image_too_large' => 'Esa imagen es demasiado grande.',
    'space_image_failed' => 'No se pudo guardar la imagen.',
    'colour_custom' => 'Otro color…',
    // The palette a board is recoloured from — see SpaceColours. Named,
    // because "the green one" is how people refer to a board in the rail.
    'colour_slate' => 'Pizarra',
    'colour_indigo' => 'Índigo',
    'colour_blue' => 'Azul',
    'colour_teal' => 'Verde azulado',
    'colour_green' => 'Verde',
    'colour_lime' => 'Lima',
    'colour_amber' => 'Ámbar',
    'colour_orange' => 'Naranja',
    'colour_red' => 'Rojo',
    'colour_pink' => 'Rosa',
    'edit_space' => 'Editar este espacio',
    'create_space' => 'Crear el espacio',
    'space_create_cancel' => 'Cancelar',
    'no_one_to_add' => 'En esta área de trabajo todavía no hay nadie más.',
    'invite_people' => 'Invitar a alguien',
    'add_description' => 'Añade una descripción…',
    'icon_inbox' => 'Bandeja',
    'icon_board' => 'Board',
    'icon_list' => 'Lista',
    'icon_calendar' => 'Calendario',
    'icon_people' => 'Personas',
    'icon_heart' => 'Corazón',
    'icon_money' => 'Recaudación',
    'icon_megaphone' => 'Campaña',
    'icon_envelope' => 'Correo',
    'icon_document' => 'Documento',
    'icon_chart' => 'Gráfico',
    'icon_building' => 'Oficina',
    'icon_globe' => 'Mundo',
    'icon_leaf' => 'Medio ambiente',
    'icon_star' => 'Estrella',
    'icon_flag' => 'Bandera',
    // ── Los títulos del selector y los iconos añadidos con ellos ──
    'icon_group_work' => 'Trabajo',
    'icon_group_planning' => 'Planificación',
    'icon_group_people' => 'Personas',
    'icon_group_money' => 'Dinero',
    'icon_group_making' => 'Creación',
    'icon_group_places' => 'Lugares',
    'icon_group_symbols' => 'Símbolos',
    'icon_folder' => 'Carpeta',
    'icon_notes' => 'Notas',
    'icon_briefcase' => 'Trabajo',
    'icon_archive' => 'Archivo',
    'icon_clipboard' => 'Aprobaciones',
    'icon_clock' => 'Tiempo',
    'icon_hourglass' => 'Fecha límite',
    'icon_target' => 'Objetivo',
    'icon_route' => 'Hoja de ruta',
    'icon_repeat' => 'Rutina',
    'icon_project' => 'Proyecto',
    'icon_handshake' => 'Socios',
    'icon_comments' => 'Discusión',
    'icon_client' => 'Clientes',
    'icon_learning' => 'Formación',
    'icon_coins' => 'Presupuesto',
    'icon_receipt' => 'Facturas',
    'icon_card' => 'Pagos',
    'icon_cart' => 'Ventas',
    'icon_pie' => 'Informe',
    'icon_code' => 'Código',
    'icon_bug' => 'Errores',
    'icon_rocket' => 'Lanzamiento',
    'icon_laptop' => 'Ordenador',
    'icon_server' => 'Servidor',
    'icon_database' => 'Datos',
    'icon_palette' => 'Diseño',
    'icon_tools' => 'Herramientas',
    'icon_camera' => 'Fotos',
    'icon_music' => 'Música',
    'icon_house' => 'Casa',
    'icon_store' => 'Tienda',
    'icon_plane' => 'Viajes',
    'icon_truck' => 'Entregas',
    'icon_book' => 'Biblioteca',
    'icon_food' => 'Comida',
    'icon_coffee' => 'Café',
    'icon_seedling' => 'Crecimiento',
    'icon_sun' => 'Sol',
    'icon_paw' => 'Mascotas',
    'icon_fitness' => 'Deporte',
    'icon_bookmark' => 'Marcador',
    'icon_idea' => 'Ideas',
    'icon_shield' => 'Seguridad',
    'icon_trophy' => 'Logros',
    'icon_pin' => 'Fijado',
    'icon_tag' => 'Etiquetas',
    'icon_bell' => 'Avisos',
    'icon_key' => 'Llaves',
    'icon_puzzle' => 'Piezas',
    'icon_done' => 'Hecho',
    'icon_risk' => 'Riesgos',
    'icon_fire' => 'Urgente',
    'icon_gear' => 'Ajustes',
    'no_subtasks' => 'Aún no hay subtareas. Añade una abajo para dividir esto en pasos.',
    'no_subtasks_match' => 'Ninguna subtarea coincide con estos filtros.',
    'no_attachments' => 'Aún no hay archivos.',
    'repeat' => 'Repetir',
    'repeat_never' => 'No se repite',
    'repeat_daily' => 'Cada día',
    'repeat_weekly' => 'Cada semana',
    'repeat_monthly' => 'Cada mes',
    'repeat_yearly' => 'Cada año',
    'repeat_every' => 'Cada',
    'repeat_ends_on' => 'Hasta',
    'repeat_mode' => 'Cuándo aparece la siguiente',
    'repeat_after_completion' => 'Cuando termine esta',
    'repeat_on_schedule' => 'En su fecha, terminada o no',
    'repeat_custom' => 'Personalizado',
    'repeat_weekdays' => 'Cada día laborable',
    'repeat_on_days' => 'En estos días',
    'repeat_ends_never' => 'Nunca',
    'repeat_max_occurrences' => 'Número de veces',

    // Teams
    'teams' => 'Equipos',
    'tenant_write_refused' => 'Eso está en otra área de trabajo. Cambia a ella en tu perfil para modificarla.',
    'link_other_workspace' => 'Ese espacio está en otra área de trabajo. Una tarea se queda en el área de trabajo donde se creó.',
    'assignee_would_lose_access' => ':names ya no podrá ver esta tarea cuando salga de ese espacio.',
    'transfer_blocked_by_dependency' => 'No se puede transferir la tarea: tiene una dependencia con ":title" que no se está moviendo.',
    'transfer_only_from_personal' => 'Una tarea solo puede transferirse desde tu área de trabajo personal.',
    'transfer_target_not_personal' => 'El espacio de destino no puede estar en tu área de trabajo personal.',
    'reminder_too_many' => 'Como máximo :max recordatorios por persona por tarea.',
    'reminder_duplicate' => 'Ya existe un recordatorio para esa hora.',
    'reminder_bad_instant' => 'La hora del recordatorio no es válida.',
    'reminder_offset_retired' => 'reminder_offset_minutes ya no se acepta: los recordatorios se configuran con task.reminders (PUT /items/{task}/reminders en la web). Actualiza la aplicación.',
    'join_workspace' => 'Unir al espacio de trabajo',
    'transfer_to_workspace' => 'Mover al espacio de trabajo',
    'transfer_disclaimer' => 'Una tarea se une a un espacio de trabajo una sola vez. No se puede mover de vuelta.',
    'no_teams' => 'Todavía no hay equipos.',
    'new_team' => 'Nuevo equipo',
    'members' => 'Miembros',
    'no_members' => 'Todavía no hay nadie en este equipo.',
    'add_member' => 'Añadir a alguien…',
    'team_member_search' => 'Buscar miembros…',
    'team_member_no_matches' => 'Sin resultados.',
    'remove_member' => 'Quitar del equipo',
    'team_name' => 'Nombre del equipo',
    'rename' => 'Renombrar',
    'archive' => 'Archivar',
    'restore' => 'Restaurar',
    'delete' => 'Eliminar',
    'delete_team_hint' => 'Eliminar — sus permisos sobre los espacios se van con él',
    'member_count' => '{0} Sin miembros|{1} 1 miembro|[2,*] :count miembros',
    'team_count' => '{0} Sin equipos|{1} 1 equipo|[2,*] :count equipos',

    'no_team' => 'Sin equipo',
    // ── Asignar un tablero a un equipo, desde la lista de espacios ───────
    'add_to_team' => 'Añadir a un equipo',
    'manage_teams' => 'Gestionar equipos',
    'no_teams_here' => 'Esta área de trabajo aún no tiene equipos.',
    'every_team_already' => 'Todos los equipos de esta área de trabajo ya tienen este espacio.',
    'workspace' => 'Área de trabajo',
    'home_all_workspaces' => 'Todas las áreas de trabajo',
    'rail_workspace_label' => 'Estás viendo',
    'rail_workspace_showing' => 'Estás viendo: :name',
    'workspace_lens_narrowed' => 'Solo se muestra :name.',
    'workspace_lens_clear' => 'Mostrar todas las áreas de trabajo',
    'board' => 'Board',
    'list' => 'Lista',
    'add_task' => 'Añadir tarea',
    'add_tasks' => 'Añadir :count tareas',
    'add_to_space' => 'Añadir al espacio',
    'description' => 'Descripción',
    'markdown_hint' => 'Markdown: **negrita**, _cursiva_, - lista, [texto](url)',
    'md_bold' => 'Negrita',
    'md_italic' => 'Cursiva',
    'md_list' => 'Lista con viñetas',
    'md_link' => 'Enlace',
    'clear_date' => 'Borrar la fecha',
    // ⚠️ Solo en el panel de prioridad del añadido rápido: quita el `!1` de
    // la FRASE, no escribe un null en una tarea.
    'clear_priority' => 'Sin prioridad',
    // ⚠️ La otra cara del botón del panel de fecha: lo dice cuando la FECHA
    // no se puede borrar ahí — la que deduce la regla no tiene palabras
    // propias que quitar — y solo queda la hora.
    'clear_time' => 'Borrar la hora',
    'place_where' => 'Dónde mostrarlo',
    'place_split' => 'Vista dividida',
    'place_side' => 'Panel lateral',
    'place_centre' => 'Centrado',
    'place_page' => 'Abrir como página',
    'drawer_resize' => 'Arrastra para redimensionar el panel',
    'assignee_short' => 'Responsable',
    'md_strike' => 'Tachado',
    'md_code' => 'Código',
    'md_heading' => 'Encabezado',
    'md_quote' => 'Cita',
    'md_numbered_list' => 'Lista numerada',
    'md_checklist' => 'Lista de comprobación',
    'md_underline' => 'Subrayado',
    'md_highlight' => 'Resaltado',
    'md_code_block' => 'Bloque de código',
    'md_table' => 'Tabla',
    'md_table_row_menu' => 'Opciones de fila',
    'md_table_col_menu' => 'Opciones de columna',
    'md_table_row_above' => 'Insertar fila encima',
    'md_table_row_below' => 'Insertar fila debajo',
    'md_table_col_left' => 'Insertar columna a la izquierda',
    'md_table_col_right' => 'Insertar columna a la derecha',
    'md_table_row_up' => 'Mover fila arriba',
    'md_table_row_down' => 'Mover fila abajo',
    'md_table_col_move_left' => 'Mover columna a la izquierda',
    'md_table_col_move_right' => 'Mover columna a la derecha',
    'md_table_row_delete' => 'Eliminar fila',
    'md_table_col_delete' => 'Eliminar columna',
    'md_table_delete' => 'Eliminar tabla',
    'md_divider' => 'Separador',
    'md_paragraph' => 'Párrafo',
    'md_heading_1' => 'Encabezado 1',
    'md_heading_2' => 'Encabezado 2',
    'md_heading_3' => 'Encabezado 3',
    'md_undo' => 'Deshacer',
    'md_redo' => 'Rehacer',
    'md_insert' => 'Insertar',
    'md_move_block' => 'Mover esta línea',
    'md_format' => 'Formato',
    'md_emoji' => 'Emoji',
    'md_mention' => 'Mencionar',
    'mention_unknown' => 'alguien',
    'md_image' => 'Imagen',
    'md_embed_link' => 'Insertar enlace',
    'md_attach' => 'Adjuntar un archivo',
    'md_live_offline' => 'Sin conexión. Tus cambios se combinarán cuando vuelvas a conectarte.',
    'md_live_too_large' => 'Demasiado grande para editarlo en conjunto.',
    'md_live_reload' => 'El editor se ha actualizado. Recarga para editar en conjunto.',
    'md_live_update' => 'El editor se ha actualizado. Actualiza la app para editar en conjunto.',
    'md_live_off' => 'La edición en tiempo real está desactivada. Tu texto está guardado.',
    'md_link_a_task' => 'Enlazar una tarea',
    'md_no_matches' => 'Sin resultados',
    'md_link_task' => 'Tarea',
    'md_link_note' => 'Nota',
    'md_wiki_write' => 'Escribir',
    'md_link_text' => 'Texto',
    'md_link_url' => 'Añadir URL',
    'md_link_apply' => 'Aplicar',
    'md_link_edit' => 'Editar el enlace',
    'md_link_open' => 'Abrir en una pestaña nueva',
    'md_unlink' => 'Quitar el enlace',
    'md_subtask' => 'Subtarea',
    'description_placeholder' => 'Añade una descripción…',
    'close' => 'Cerrar',
    'open_in_page' => 'Abrir como página',
    'drawer_pick_a_task' => 'Selecciona una tarea para verla',
    'no_comments' => 'Sin comentarios.',
    'write_comment' => 'Escribe un comentario…',
    'comment_placeholder' => 'Comentario',
    'edit_comment' => 'Editar el comentario',
    'reaction_not_an_emoji' => 'Una reacción tiene que ser un solo emoji.',
    'link_title_scheme_invalid' => 'La url debe ser una dirección http o https.',
    'post' => 'Enviar',
    'add_subtask' => 'Añadir una subtarea…',
    'move_to' => 'Mover a…',
    'add_when' => 'Cuándo',
    'created' => 'Creado',
    'drop_here' => 'Suelta aquí',

    'home' => 'Inicio',
    'pinned' => 'Fijados',
    'pin_space' => 'Mantén este espacio en la barra lateral',
    'unpin_space' => 'Quita este espacio de la barra lateral',
    'pinned_none' => 'Fija un espacio desde su cabecera y aparecerá aquí.',
    'pinned_reorder_hint' => 'Arrastra, o Alt + ↑ ↓, para reordenar',
    'personal_pop_body' => 'Nadie más puede ver este espacio y no se puede compartir.',
    'personal_pop_task' => 'Una tarea suelta sí. Ábrela y usa Añadir a un espacio: se queda aquí y aparece también allí.',
    'personal_pop_person' => 'Para llegar a un compañero, pon la tarea en un espacio en el que ya esté. Las personas se añaden a los espacios, no a las tareas.',
    'my_tasks' => 'Mis tareas',
    // ⚠️ LA ÚNICA PÁGINA DEL MÓDULO QUE MUESTRA UNA SOLA TAREA. Las demás
    // responden «qué tengo pendiente» mostrándolo todo, que es la respuesta
    // correcta para quien puede elegir sin coste entre once cosas y la
    // equivocada para quien no puede.
    'focus' => 'Enfoque',
    'focus_lead' => 'Una cosa cada vez.',
    // ⚠️ EL ESTADO VACÍO BUENO: aquí no tener nada es el mejor resultado
    // posible, y tiene que leerse como una respuesta y no como un callejón.
    'focus_none' => 'No tienes nada pendiente.',
    'focus_none_hint' => 'Cuando te asignen algo, o lo añadas a tu propio espacio, aparecerá aquí.',
    // ⚠️ DICHO EN VOZ ALTA en vez de volver a empezar en silencio: quien ha
    // pasado por todas sus tareas ha aprendido algo cierto sobre su día.
    'focus_wrapped' => 'Eso es todo. Volvemos a empezar.',
    'focus_done' => 'Hecho',
    // ⚠️ NO ES «posponer»: mueve una fecha límite real, y las palabras tienen
    // que decirlo o el botón se convierte en una forma de esquivar lo mismo
    // todo el día.
    'focus_not_now' => 'Reprogramar',
    'focus_not_now_hint' => 'Elige una nueva fecha límite para esta tarea.',
    'focus_another' => 'Enséñame otra',
    'focus_defer_today' => 'Hoy',
    'focus_defer_tomorrow' => 'Mañana',
    'focus_defer_next_week' => 'La semana que viene',
    'focus_steps' => 'Pasos',
    'focus_description_more' => 'Leer el resto',
    'focus_description_less' => 'Mostrar menos',
    'description_box_stale' => 'Esa lista ha cambiado desde que se dibujó la página. No se ha marcado nada.',
    'stale_page' => 'Esta página está desactualizada. Recárgala e inténtalo de nuevo.',
    'edit_conflict' => 'Algo de eso ya había cambiado aquí, así que no se guardó. Todo lo demás sí.',
    'focus_on_space' => 'en :space',
    'focus_no_date' => 'Sin fecha límite',
    'focus_asked_done' => 'Esa ya está terminada. Aquí tienes lo siguiente.',
    // ── Dividir en pasos ──────────────────────────────────────────────
    // ⚠️ «Dividir en pasos», no «sugerencias de IA»: lo que quiere quien lee es
    // la primera acción; que venga de un modelo es el cómo, no el qué.
    'break_into_steps' => 'Dividir en pasos',
    // ── Ajustes › Asistencia IA (del área de trabajo) ──────────────────
    'ai_assist' => 'Asistencia IA',
    'ai_dateline' => 'Si esta área de trabajo ofrece dividir una tarea en pasos.',
    'ai_intro' => 'Estos ajustes son del área de trabajo, no tuyos. Se aplican a todo el mundo que forme parte de ella.',
    // ⚠️ DICE DÓNDE ESTÁ LA CLAVE: quien marque la casilla sin clave guardará
    // tan contento y no verá ningún botón, sin nada que explique por qué.
    'ai_no_key' => ':app no tiene clave de API, así que todavía no funcionará nada de esto. Configura ANTHROPIC_API_KEY en el entorno y vuelve.',
    'ai_break_heading' => 'Dividir en pasos',
    'ai_enabled_label' => 'Ofrecer los asistentes de IA: dividir una tarea en pasos, planificar el día y planificar a partir de documentos',
    'ai_enabled_hint' => 'Un solo interruptor, tres superficies: un botón en las subtareas de cada tarea que sugiere los primeros pasos, "Planifica mi día" en el planificador que propone franjas para las horas libres, y "Planificar con IA" junto a Añadir tarea, que lee notas y documentos y propone las tareas que piden. Las tres solo sugieren: no se crea nada hasta que alguien lo acepta.',
    'ai_notes_enabled_label' => 'Dejar que la IA lea las notas: resumir, reescribir y sacar tareas de una nota',
    'ai_notes_enabled_hint' => 'Desactivado por defecto, porque las notas son textos largos y a menudo personales. Activado, las acciones Resumir, Reescribir y Crear tareas del menú de la nota envían el texto de esa sola nota al proveedor de IA, solo cuando alguien elige una. Requiere que los asistentes de IA de arriba también estén activados. Nada cambia hasta que alguien lo acepta, y una reescritura se deshace desde el historial de la nota.',
    'ai_instructions_label' => 'Lo que el modelo debe saber sobre tu área de trabajo',
    'ai_instructions_placeholder' => 'p. ej. Todo lo que toque dinero pasa antes por tesorería.',
    // ⚠️ DICE QUÉ NO PONER AQUÍ: el prompt ya explica largamente qué es un
    // paso, y repetirlo cuesta dinero en cada llamada.
    'ai_instructions_hint' => 'Datos locales que no puede adivinar: quién aprueba qué, cómo llamáis a las cosas. Ya sabe cómo es un buen paso, así que no hace falta explicárselo.',
    'ai_spend' => 'Esta área de trabajo ha gastado :amount $ este mes.',
    'ai_save' => 'Guardar',
    'ai_settings_saved' => 'Guardado.',
    'ai_read_only' => 'Los configura una persona administradora.',
    'ai_plan_no_tasks' => 'No hay nada atrasado ni con vencimiento esta semana que planificar en este día.',
    'ai_plan_no_gaps' => 'No queda tiempo libre en este día para planificar.',
    'ai_plan_nothing_fit' => 'La IA revisó el tiempo libre y no encontró nada que pudiera colocar con sentido. Libera un hueco más largo, o acorta una estimación, y vuelve a intentarlo.',
    // ── «Planifica mi día por mí»: el botón y su ventana (fase B2).
    // ⚠️ EL BOTÓN DICE LA FRASE ENTERA: «planificación automática» nombra el
    // mecanismo, no lo que se ofrece, y este es un control que se pulsa cuando
    // la mañana es un muro.
    // ⚠️ EL DÍA VACÍO DEL PLANIFICADOR, y no `nothing_due`: ese habla de
    // VENCIMIENTOS, y un día sin nada que venza puede ser perfectamente el
    // día en que has decidido hacer tres cosas.
    'plan_day_empty' => 'Todavía no hay nada en este día. Usa el ⋯ de una fila para reservarle tiempo, o arrastra la fila sobre una hora.',
    'plan_day_empty_ai' => 'O deja que "Planifica mi día por mí" lo rellene.',
    'ai_plan_button' => 'Planifica mi día por mí',
    'ai_plan_title' => 'Un plan para este día',
    'ai_plan_note' => 'Todavía no se ha reservado nada. Cambia una hora o una duración, desmarca lo que no quieras, y luego planifícalas.',
    'ai_plan_accept' => 'Planificar estas',
    'ai_plan_keep' => 'Mantener esta franja',
    'ai_plan_start' => 'Inicio',
    'ai_plan_length' => 'Duración',
    // ── "Planificar con IA": el botón, su ventana y sus seis negativas ──
    'ai_extract_button' => 'Planificar con IA',
    'ai_extract_title' => 'Planificar con IA',
    'ai_extract_intro' => 'Pega lo que tengas — notas, un briefing, una cadena de correos — y suelta los documentos que lo acompañan. No se crea nada hasta que lo apruebes.',
    'ai_extract_material_label' => 'Notas e instrucciones',
    'ai_extract_material_placeholder' => 'p. ej. Acta de la reunión del martes. Marta se encarga de la carta a los patrocinadores, antes del 30. Alguien tiene que reservar la sala.',
    'ai_extract_files_label' => 'Documentos',
    'ai_extract_files_hint' => 'PDF, imágenes, Word, texto o CSV — hasta :max archivos, :size MB cada uno.',
    'ai_extract_files_drop' => 'Suelta aquí los documentos',
    'ai_extract_files_add' => 'o elígelos desde tu ordenador',
    'ai_extract_board_label' => 'Dónde van estas tareas',
    'ai_extract_go' => 'Buscar las tareas',
    'ai_extract_note' => 'Todavía no se ha creado nada. Edita lo que quieras, desmarca lo que no te sirva y añádelas.',
    'ai_extract_accept' => 'Añadir estas tareas',
    'ai_extract_back' => 'Cambiar el material',
    'ai_extract_no_material' => 'Todavía no hay nada que leer. Pega unas notas, o suelta un documento.',
    'ai_extract_nothing_found' => 'La IA leyó lo que le diste y no encontró trabajo que hacer. Añade la parte que dice qué hace falta e inténtalo otra vez.',
    'ai_extract_too_many_files' => 'Son más de :max archivos a la vez. Quédate con los que más importan.',
    'ai_extract_file_too_big' => ':name supera :size MB. Envía uno más pequeño, o pega la parte que importa.',
    'ai_extract_files_too_big' => 'Esos documentos son demasiado para leerlos de una vez. Prueba con unos pocos.',
    'ai_extract_file_empty' => 'No hay nada que leer en :name. Complétalo, o déjalo fuera.',
    'ai_extract_file_unreadable' => ':name no se puede leer aquí. Sirven PDF, imágenes, Word, texto y CSV; el resto hay que pegarlo.',
    'steps_review' => 'Pasos sugeridos',
    // ⚠️ DICE QUE TODAVÍA NO SE HA GUARDADO NADA: el panel parece una lista de
    // subtareas, y quien se vaya dando por hecho que están guardadas las
    // perdería sin ver ningún error.
    'steps_note' => 'Todavía no se ha guardado nada. Edita los que quieras, desmarca los que no, y luego añádelos.',
    'steps_add' => 'Añadir estos pasos',
    'steps_discard' => 'Descartar',
    'steps_more' => 'Sugerir más',
    // ── El temporizador de la tarjeta de enfoque ──────────────────────
    // ⚠️ LA DURACIÓN VA EN EL BOTÓN, no «iniciar temporizador»: quien haya
    // puesto diez minutos tiene que ver que acepta diez antes de pulsar.
    'focus_timer_start' => 'Empezar :minutes min',
    'focus_timer_stop' => 'Parar',
    // ── Ajustes › Enfoque ─────────────────────────────────────────────
    'focus_settings_dateline' => 'Cómo funciona tu temporizador, y si cuenta.',
    'focus_settings_open' => 'Abrir Enfoque',
    'focus_settings_intro' => 'Esto es sólo tuyo. Nadie más lo ve ni se ve afectado por ello.',
    'focus_settings_run_heading' => 'Una sesión',
    'focus_minutes_label' => 'Cuánto dura una sesión',
    // ⚠️ EL TEXTO EXPLICA POR QUÉ EL MÍNIMO ES BAJO: quien crea que la
    // respuesta «correcta» son 25 pondrá 25 y no pulsará empezar nunca.
    'focus_minutes_hint' => 'Minutos, de :min a :max. Veinticinco es lo clásico, pero una sesión corta que empiezas de verdad vale más que una larga que no.',
    'focus_break_label' => 'El descanso posterior',
    'focus_break_hint' => 'Minutos, hasta :max. Cero significa que no se ofrece descanso.',
    'focus_log_heading' => 'Tiempo trabajado',
    'focus_log_label' => 'Registrar una sesión terminada como tiempo trabajado en la tarea',
    'focus_log_hint' => 'Cuando termina una sesión, sus minutos se registran en la tarea en la que estabas.',
    // ⚠️ QUÉ ES ESA TABLA, no qué hace el interruptor: nadie puede aceptar
    // esto sin que se le diga que las horas acaban donde la organización
    // saca sus informes.
    'focus_log_warning' => 'Ese tiempo es el mismo del que tu área de trabajo saca sus informes de horas. Déjalo desactivado si quieres el temporizador sin la hoja de horas.',
    'focus_chosen_note' => 'Lo has elegido tú. Por defecto son :minutes minutos.',
    'focus_default_note' => 'Todavía no has elegido, así que una sesión dura los :minutes minutos por defecto.',
    'focus_settings_save' => 'Guardar',
    'focus_settings_reset_button' => 'Volver a los valores por defecto',
    'focus_settings_saved' => 'Guardado.',
    'focus_settings_reset' => 'De vuelta a los valores por defecto.',
    'focus_settings_failed' => 'No se ha guardado. No ha cambiado nada.',
    'focus_minutes_invalid' => 'Una sesión dura entre :min y :max minutos.',
    'focus_break_invalid' => 'Un descanso dura entre 0 y :max minutos.',
    'calendar' => 'Calendario',
    'previous_month' => 'Mes anterior',
    'next_month' => 'Mes siguiente',
    'this_month' => 'Este mes',
    'previous_year' => 'Año anterior',
    'next_year' => 'Año siguiente',
    'this_year' => 'Este año',
    'previous_week' => 'Semana anterior',
    'next_week' => 'Semana siguiente',
    'this_week' => 'Esta semana',
    'calendar_year' => 'Año',
    'calendar_month' => 'Mes',
    'calendar_week' => 'Semana',
    'calendar_day' => 'Día',
    // The Agenda list (`cal=schedule`); "Day" above is the hour grid.
    'calendar_schedule' => 'Agenda',
    'calendar_schedule_empty' => 'Nada programado este mes.',
    'calendar_schedule_end' => 'Nada más',
    'calendar_schedule_quiet' => 'Nada en tres meses',
    // The phone's continuous month: a tapped day's menu row.
    'open_in_agenda' => 'Abrir el día',
    'calendar_days' => 'Días',
    'calendar_days_of' => ':count días',
    'calendar_days_more' => 'Un día más',
    'calendar_days_fewer' => 'Un día menos',
    'year_scale' => 'Cuánto vence',
    'year_scale_none' => 'Nada',
    'year_scale_light' => '1–2',
    'year_scale_some' => '3–5',
    'year_scale_heavy' => '6 o más',
    'year_keys' => 'Las flechas mueven un día, Re Pág y Av Pág un mes, Inicio y Fin al primer y último día del mes.',
    'year_nothing' => 'No vence nada en :year.',
    'calendar_window' => 'Vista',
    'all_day' => 'Todo el día',
    'show_earlier_hours' => 'Horas anteriores',
    'hide_earlier_hours' => 'Ocultar las horas anteriores',
    'show_later_hours' => 'Horas posteriores',
    'hide_later_hours' => 'Ocultar las horas posteriores',
    'duration' => 'Duración',
    'duration_none' => 'Sin indicar',
    'duration_unit_hour' => 'h',
    'duration_unit_minute' => 'min',
    'agenda_from' => 'desde el :date',
    // Mirrors of the js block below: TaskReminder::describe() is pure and hands
    // back a KEY, so the PHP side needs these at the top level too.
    'reminder_none' => 'Sin recordatorio',
    'reminder_on_time' => 'Puntual',
    'reminder_5_min' => '5 minutos antes',
    'reminder_30_min' => '30 minutos antes',
    'reminder_1_hour' => '1 hora antes',
    'reminder_1_day' => '1 día antes',
    'reminder_2_days' => '2 días antes',
    'reminder_1_week' => '1 semana antes',
    'reminder_minutes_before' => ':count minutos antes',
    'schedule_tab_date' => 'Fecha',
    'schedule_tab_duration' => 'Duración',
    'quick_today' => 'Hoy',
    'quick_tomorrow' => 'Mañana',
    'quick_next_week' => 'Próxima semana',
    // ⚠️ THE SAME DAY `quick_next_week` NAMES, said the way the right-click
    // deadline menu says it (js.due_in_a_week). Both are seven days on; the
    // drawer's panel calls it "next week" and quick add calls it what it is,
    // because a composer's reader has no month grid open beside the words to
    // check against.
    'quick_in_a_week' => 'Dentro de 7 días',
    'quick_tonight' => 'Esta noche',
    'schedule_reminder' => 'Recordatorio',
    'schedule_end' => 'Fin',
    'schedule_ok' => 'Confirmar',
    'schedule_clear' => 'Borrar',
    'previous_day' => 'Día anterior',
    'previous_days' => 'Días anteriores',
    'next_days' => 'Días siguientes',
    'these_days' => 'Estos días',
    'next_day' => 'Día siguiente',
    'today' => 'Hoy',
    'open_day' => 'Abrir :date',
    'nothing_due' => 'Nada previsto para este día.',
    'calendar_details' => 'Detalles',
    'board_details' => 'Detalles',
    'card_details' => 'Detalles de la tarjeta',
    'detail_due' => 'Fecha de vencimiento',
    'detail_assignee' => 'Responsable',
    'detail_labels' => 'Etiquetas',
    'detail_priority' => 'Prioridad',
    'detail_fields' => 'Campos',
    'detail_none' => 'solo el título',
    'save_for_everyone' => 'Hacer que sea la opción predeterminada del espacio de trabajo',
    'everyone_gets' => 'Quien en este espacio de trabajo no haya elegido ve :what.',
    'no_due_date' => 'Sin fecha límite',
    // Para qué sirve la lista bajo el calendario: solo se lee cuando está
    // vacía y hay un arrastre en curso, el único momento en que se ve.
    'undated_drop_hint' => 'Arrastra aquí una tarea para quitarle la fecha límite',
    'due_overdue' => 'Atrasadas',
    'due_today' => 'Hoy',
    'due_soon' => 'Próximos 7 días',
    'due_later' => 'Más adelante',
    'due_undated' => 'Sin fecha',

    'digest_subject' => 'Tienes :count tarea(s) por vencer',
    'digest_greeting' => 'Hola :name,',
    'digest_intro' => 'Estas :count tarea(s) asignadas a ti vencen pronto o ya vencieron.',
    'digest_overdue' => 'vencida',
    'digest_footer' => 'Recibes este correo porque usas :app.',

    // Ajustes de recordatorios — de toda la instancia, una pantalla en Ajustes.
    'reminders' => 'Recordatorios',
    'reminder_settings_dateline' => 'Valen para toda el área de trabajo, no solo para ti',
    'reminder_settings_all_day' => 'Tareas sin hora',
    'reminder_settings_all_day_hint' => 'Una tarea con fecha pero sin hora no tiene un momento al que adelantarse, así que su recordatorio se calcula desde esta hora. No desde medianoche: «una hora antes» sería entonces las once de la noche anterior.',
    'reminder_settings_all_day_label' => 'Calcular desde',
    'reminder_settings_all_day_note' => 'Cambiarla no rearma nada. Los recordatorios ya fijados conservan la hora con la que se calcularon hasta que su tarea se edite; los nuevos y los reprogramados usan esta de inmediato.',
    'reminder_settings_default' => 'predeterminada',
    'reminder_settings_catch_up' => 'Ventana de recuperación',
    'reminder_settings_catch_up_hint' => 'Hasta dónde puede mirar atrás un escaneo que ha estado parado — un reinicio, un planificador en pausa, un despliegue — y aun así entregar. Todo lo más antiguo se descarta en vez de enviarse, para que nadie reciba de golpe los veinte recordatorios de ayer.',
    'reminder_settings_catch_up_label' => 'Minutos',
    'reminder_settings_catch_up_note' => '0 significa no entregar nada que ya llegue tarde: cada recordatorio perdido se descarta en silencio. Deja 120 salvo que sea eso lo que quieres.',
    'reminder_settings_due_soon' => 'Resumen diario',
    'reminder_settings_due_soon_hint' => 'Cuántos días mira hacia delante el resumen diario al listar los vencimientos. No afecta a los recordatorios de cada tarea.',
    'reminder_settings_due_soon_label' => 'Días por delante',
    'reminder_settings_saved' => 'Ajustes de recordatorios guardados',
    'reminder_settings_save_failed' => 'No se han podido escribir estos ajustes. No ha cambiado nada: los números de abajo siguen siendo los que se aplican.',
    'reminder_settings_hour_invalid' => 'La hora debe estar entre las 00:00 y las 23:00.',
    'reminder_settings_catch_up_invalid' => 'La ventana de recuperación debe estar entre 0 y :max minutos.',
    'reminder_settings_due_soon_invalid' => 'El horizonte del resumen debe estar entre 1 y :max días.',

    // Rechazos de la fusión — del servidor, y quien lee los ve tal cual:
    // ResolvesTaskAccess::ruleBroken() pone el mensaje de la excepción
    // directamente en el 422 que muestra el panel.
    'merge_error_itself' => 'Una tarea no puede fusionarse consigo misma.',
    'personal_note_no_files' => 'Una nota personal no puede llevar archivos: los archivos de un comentario son los de la tarea y todos los verían.',
    'personal_note_no_pin' => 'Una nota personal no se puede fijar.',
    'personal_note_token_kind' => 'Este envío ya se hizo como otro tipo de comentario. Envíalo de nuevo como uno nuevo.',
    'merge_error_binned' => 'Una tarea en la papelera no puede fusionarse. Restáurala primero.',
    'merge_error_related' => 'Una tarea no puede fusionarse con su tarea madre ni con una de sus subtareas.',
    'merge_error_subtasks_across_spaces' => 'Esta tarea tiene subtareas y ambas están en espacios distintos. Mueve una de las dos al otro espacio primero.',
    'merge_error_hidden_space' => 'Esta tarea también está archivada en un espacio que no puedes editar, así que no se puede fusionar. Pídeselo a alguien que llegue a ambos.',
    // Rechazos entre organizaciones.
    'member_other_workspace' => 'Esa persona no pertenece al área de trabajo de este espacio.',
    'team_other_workspace' => 'Ese equipo pertenece a otra área de trabajo.',
    'roster_other_workspace' => 'Esa persona no pertenece al área de trabajo de este equipo.',

    // ── El área de trabajo en sí: la página Área de trabajo ─────────────────────
    'workspace' => 'Área de trabajo',
    'plan_individual' => 'Individual',
    'plan_plus' => 'Plus',
    'plan_max' => 'Max',
    'plan_individual_desc' => 'Tu propio espacio, para tu propio trabajo. Sin equipos: no hay nadie más y no se comparte nada.',
    'plan_plus_desc' => 'Para un grupo pequeño. Hasta tres equipos, y tantas personas en ellos como quieras.',
    'plan_max_desc' => 'Para una empresa. Equipos sin tope, y tantas personas como quieras.',
    'plan_price_free' => 'Gratis',
    'plan_price' => '€:euros por persona al mes — gratis hasta :month',
    'plan_unlimited' => 'sin límite',
    'plan_teams_unlimited' => 'Equipos sin límite',
    'plan_seats_unlimited' => 'Personas sin límite',
    'plan_teams_none' => 'El plan Individual no tiene equipos. Pasa a Plus o Max desde la página Área de trabajo para crear uno.',
    'workspace_rename' => 'Cambiar el nombre',
    'teams_tier_none' => 'Estás en el plan :plan, que no tiene equipos.',
    'teams_tier_counted' => '{0} Estás en el plan :plan: aún ningún equipo, de :max permitidos.|{1} Estás en el plan :plan: has creado 1 equipo de :max.|[2,*] Estás en el plan :plan: has creado :used equipos de :max.',
    'teams_tier_unlimited' => '{0} Estás en el plan :plan: aún ningún equipo, y sin límite.|{1} Estás en el plan :plan: has creado 1 equipo, sin límite.|[2,*] Estás en el plan :plan: has creado :used equipos, sin límite.',
    'teams_tier_change' => 'Cambiar el plan',
    'teams_locked' => 'Los equipos vienen con Plus',
    'teams_locked_hint' => 'Un equipo es la forma en que varias personas llegan a los mismos espacios. El plan Individual es tu espacio y de nadie más, así que no tiene ninguno. Plus permite tres equipos y Max tantos como quieras: los dos son gratis hasta :month.',
    'teams_locked_go' => 'Ver los planes',

    'workspace_which' => 'Qué área de trabajo',
    'workspace_which_label' => 'Área de trabajo',
    'workspace_which_show' => 'Mostrar',
    'workspace_you_are_a_member' => 'eres miembro, no administrador',

    'workspace_name' => 'Nombre',
    'workspace_name_hint' => 'Cómo se llama esta área de trabajo allí donde se la nombra: en los espacios, en los selectores y en cada pantalla que indica a qué área de trabajo pertenece una fila.',
    'workspace_name_label' => 'Nombre del área de trabajo',
    'workspace_default_elsewhere' => 'No es tu área de trabajo predeterminada: elige cuál lo es',
    'workspace_is_personal' => 'Esta es tu área de trabajo personal. Se creó con tu cuenta y contiene tu propio espacio.',

    // ── La imagen del espacio de trabajo ──────────────────────────────
    'workspace_image' => 'Imagen',
    'workspace_image_hint' => 'La marca que este espacio de trabajo lleva en la barra lateral, donde eliges cuál estás viendo. Sin ella lleva un edificio.',
    'workspace_image_choose' => 'Elige una imagen',
    'workspace_image_upload' => 'Subir una imagen',
    'workspace_image_remove' => 'Quitar la imagen',
    'workspace_image_formats' => 'Cuadrada, :formats, hasta :mb MB. Se vuelve a codificar al entrar, así que solo se guardan los píxeles.',
    'workspace_image_formats_or' => 'o',
    'workspace_image_saved' => 'Imagen guardada.',
    'workspace_image_removed' => 'Imagen quitada.',
    'workspace_image_not_an_image' => 'Ese archivo no es una imagen que se pueda leer.',
    'workspace_image_too_large' => 'Esa imagen es demasiado grande.',
    'workspace_image_failed' => 'No se pudo guardar la imagen.',

    'workspace_language' => 'Idioma predeterminado',
    'workspace_language_hint' => 'El idioma en el que esta área de trabajo habla a quien no ha elegido uno propio. Quien haya fijado un idioma en su perfil lo conserva.',

    'workspace_plan' => 'Plan',
    'workspace_plan_hint' => 'Cuántos equipos puede tener esta área de trabajo y cuántas personas pueden estar en ellos. Una plaza es una persona en al menos un equipo; un administrador que no está en ninguno no ocupa plaza.',
    'workspace_plan_label' => 'Plan',
    'plan_teams_count' => '{0} ningún equipo|{1} 1 equipo|[2,*] :count equipos',
    'plan_seats_count' => '{0} ninguna plaza|{1} 1 plaza|[2,*] :count plazas',
    'workspace_plan_change' => 'Cambiar de plan',
    'workspace_personal_plan' => 'Un área de trabajo personal se queda en el plan gratuito — crea un área de trabajo para pasar a un plan superior.',
    'personal_workspace_no_teams' => 'Tu área de trabajo personal es solo para ti — crea un área de trabajo para trabajar en equipo.',
    'personal_invite_heading' => '¿Trabajas con otras personas?',
    'personal_invite_body' => 'Un área de trabajo te da personas, equipos y espacios compartidos. Tu área de trabajo personal sigue siendo tuya.',
    'personal_workspace' => 'Área de trabajo personal',
    'workspace_plan_change_for' => 'Cambiar el plan de :name',
    'workspace_payments_plan_row' => 'Esta área de trabajo está en',
    'workspace_payments_price_row' => 'Precio',
    'workspace_payments_price' => '€:euros por persona al mes',
    'workspace_payments_seats_row' => 'Plazas ocupadas',
    'workspace_payments_total_row' => 'Al mes',
    'workspace_payments_total' => '€:euros',
    'workspace_payments_total_free' => '€0 — €:euros al mes desde :month',
    'workspace_payments_change_plan' => 'Cambiar el plan',
    'workspace_plan_downgrade_note' => 'Un plan menor se rechaza mientras esta área de trabajo supere sus límites. Nunca se borra nada para que quepa.',
    'workspace_admin_only' => 'Solo un administrador de esta área de trabajo puede cambiar esto.',
    'workspace_teams_used' => 'Equipos: :used de :max',
    'workspace_seats_used' => 'Plazas: :used de :max',
    'workspace_seat_meaning' => 'Una plaza es una persona en al menos un equipo. Quien esté en cuatro equipos sigue siendo una plaza.',
    'workspace_payments' => 'Pagos',
    'workspace_payments_billing_from' => 'La facturación empieza en :month. Cada administrador de esta área de trabajo será avisado al menos :notice días antes del primer cargo.',
    'workspace_payments_none' => 'Esta área de trabajo no tiene ningún método de pago y no se le cobra nada. La facturación aún no está conectada, así que cambiar de plan aquí es gratis y surte efecto de inmediato.',
    'invite_seat_note' => 'Unirse no ocupa ninguna plaza. Una plaza se ocupa cuando se añade a alguien a un equipo.',
    'invite_copy' => 'Copiar enlace',

    'workspace_saved' => 'Área de trabajo guardada.',
    'workspace_plan_saved' => 'Plan cambiado.',
    'workspace_language_saved' => 'Idioma predeterminado cambiado.',
    'workspace_plan_too_small' => 'Ese plan es demasiado pequeño para esta área de trabajo tal como está: :teams equipos frente a :max_teams permitidos, y :seats plazas frente a :max_seats. Archiva antes lo que ya no necesites.',

    // ── Crear un área de trabajo, y quién está en ella ──────────────────────
    'workspace_unnamed' => 'Área de trabajo sin nombre',
    'workspace_settings' => 'Ajustes del área de trabajo',
    'workspace_new' => 'Crea otra área de trabajo',
    'workspace_new_hint' => 'Una empresa aparte, con sus propios espacios, equipos y plan. Pasas a ser su administrador. No se convierte en tu predeterminada — eso se elige en la lista de arriba — y nada de lo que tienes ahora se traslada a ella.',
    'workspace_new_name_label' => 'Cómo se llama',
    'workspace_new_plan_label' => 'Plan',
    'workspace_new_make' => 'Crear área de trabajo',
    'workspace_created' => 'Área de trabajo creada. Eres su administrador: invita a quien quieras desde Colaboración › Personas.',

    'workspace_people' => 'Personas',
    'workspace_people_hint' => 'Todo el mundo que está en esta área de trabajo. Estarlo le da a un administrador los ajustes y la facturación y nada en ningún espacio: lo que alguien puede hacer con el trabajo se decide espacio por espacio, en el equipo que llega a él.',
    'workspace_people_none' => 'No hay nadie en esta área de trabajo.',
    'workspace_member_you' => 'tú',
    'workspace_member_seat' => 'Ocupa una plaza',
    'workspace_member_no_seat' => 'En ningún equipo — gratis',
    'workspace_member_role_save' => 'Cambiar rol',
    'workspace_member_role_saved' => 'Rol cambiado.',
    'workspace_member_remove' => 'Quitar',
    'workspace_member_leave' => 'Salir',
    'workspace_member_remove_confirm' => '¿Sacar a :name de esta área de trabajo? Pierde todos los equipos y todos los espacios de aquí, y la plaza queda libre. No se borra nada de lo que haya escrito.',
    'workspace_member_removed' => 'Fuera del área de trabajo, junto con sus equipos y su acceso a los espacios.',
    'workspace_member_left' => 'Has salido de esa área de trabajo.',
    'workspace_member_unknown' => 'Esa persona no está en esta área de trabajo.',
    'workspace_member_last_admin' => 'Es el único administrador. Nombra antes a otra persona, o esta área de trabajo se quedaría sin nadie que pueda cambiar nada.',
    'workspace_member_only_admin' => 'Único administrador: nombra antes a otra persona',
    'workspace_member_personal' => 'Es su área de trabajo personal. Nació con su cuenta y nadie puede ser sacado de ella.',
    'workspace_personal_no_members' => 'Tu área de trabajo personal es solo para ti — crea un área de trabajo para invitar a personas.',

    'workspace_invites_pending' => 'Enlaces que nadie ha usado todavía',
    'workspace_invites_pending_none' => 'No hay ninguna invitación pendiente.',
    'workspace_invite_pending_anyone' => 'Cualquiera que tenga el enlace',
    'workspace_invite_pending_until' => 'Válido hasta el :date',
    'workspace_invite_revoke' => 'Anúlalo',

    // ── Las tres páginas de la sección Área de trabajo ───────────────────────
    'collaboration' => 'Colaboración',
    'workspace_general' => 'General',
    'workspace_danger' => 'Zona peligrosa',

    'workspace_add' => 'Invita a alguien',
    'workspace_add_hint' => 'Escribe su dirección de correo. Se le envía una invitación y entra cuando la acepta: nadie se añade sin decir que sí. Deja el campo vacío para crear un enlace que puede usar cualquiera que lo tenga.',
    'workspace_add_placeholder' => 'Dirección de correo',
    'workspace_add_link_note' => 'Deja el campo vacío para un enlace que puede usar cualquiera que lo tenga. Cada enlace vale una sola vez y durante :days días.',
    'workspace_add_link_confirm' => 'El campo está vacío, así que se creará un enlace que puede usar cualquiera que lo tenga — durante catorce días, hasta que alguien lo use. ¿Crearlo?',
    'workspace_add_do' => 'Invitar',
    // ── La invitación, en el buzón de quien la recibe ─────────────
    'invite_mail_subject' => ':person te ha invitado a :workspace',
    'invite_mail_greeting' => 'Únete a :workspace',
    'invite_mail_line_invited' => ':person te ha invitado a unirte a :workspace en :app, donde su equipo guarda su trabajo.',
    'invite_mail_line_address' => 'La invitación es para :email. Inicia sesión con esa dirección, o crea una cuenta con ella: una invitación vale para una sola dirección y rechaza todas las demás.',
    'invite_mail_action' => 'Aceptar la invitación',
    'invite_mail_line_life' => 'El enlace vale una sola vez y durante :days días.',
    'invite_mail_line_ignore' => 'Si no lo esperabas, no pasa nada hasta que alguien lo abra. Ignóralo y deja de funcionar por su cuenta.',

    // ── La dirección de la cuenta, cambiada ─────────────────────────────
    'security_mail_address_subject' => 'Alguien ha pedido mover tu cuenta de :app a otra dirección',
    'security_mail_address_greeting' => 'Se ha pedido cambiar tu dirección',
    'security_mail_address_line_changed' => 'El :when alguien pidió mover tu cuenta de :app de :old a :new. Todavía no ha cambiado nada: el cambio solo ocurre si se abre el enlace que enviamos a :new.',
    'security_mail_address_line_why' => 'Estás leyendo esto en :old porque es la dirección que se dejaría. Hasta que se confirme la nueva, :old sigue siendo la dirección con la que inicias sesión y a la que llega el restablecimiento de contraseña.',
    'security_mail_address_action' => 'Abre los ajustes de tu cuenta',
    'security_mail_address_line_expected' => 'Si lo has pedido tú, aquí no hay nada que hacer: confírmalo desde el mensaje enviado a :new.',
    'security_mail_address_line_unexpected' => 'Si no has sido tú, otra persona conoce tu contraseña. Cámbiala ahora: el cambio no puede completarse mientras el enlace siga sin abrirse, y cambiar la contraseña es lo que impide que vuelvan a pedirlo.',
    'security_mail_address_line_contact' => 'Escribe a :contact desde esta dirección cuanto antes.',
    'security_mail_datetime_format' => 'j M Y \a \l\a\s H:i',

    // ── La contraseña de la cuenta, cambiada o añadida ─────────────────────
    'security_mail_password_subject' => 'La contraseña de tu cuenta de :app ha cambiado',
    'security_mail_password_subject_set' => 'Se ha añadido una contraseña a tu cuenta de :app',
    'security_mail_password_greeting' => 'Tu contraseña ha cambiado',
    'security_mail_password_greeting_set' => 'Se ha añadido una contraseña',
    'security_mail_password_line_changed' => 'La contraseña de tu cuenta de :app se cambió el :when.',
    'security_mail_password_line_set' => 'El :when se añadió una contraseña a tu cuenta de :app. Hasta ahora entrabas solo con Google o Apple; a partir de ahora la contraseña también sirve.',
    'security_mail_password_line_devices' => 'Se ha cerrado la sesión de todos los demás teléfonos, tabletas y navegadores conectados a esta cuenta, y cada navegador de confianza volverá a pedir el segundo factor. El dispositivo desde el que se hizo sigue conectado.',
    'security_mail_password_action' => 'Revisa la seguridad de tu cuenta',
    'security_mail_password_line_expected' => 'Si el cambio lo has hecho tú, no hay nada que hacer.',
    'security_mail_password_line_unexpected' => 'Si no has sido tú, otra persona conocía tu contraseña y ha elegido una nueva. Pide un restablecimiento desde la página de inicio de sesión — llegará aquí — y revisa después las apps emparejadas y los dispositivos de confianza en Seguridad.',
    'security_mail_password_line_contact' => 'Escribe a :contact desde esta dirección si algo no cuadra.',

    'workspace_person_invited' => 'La invitación para :person está lista. Copia el enlace ahora: solo se muestra una vez.',
    'workspace_person_invited_sent' => 'Se ha enviado una invitación a :person. El enlace también está aquí abajo: cópialo si prefieres enviarlo tú, porque solo se muestra una vez.',
    'workspace_person_unknown' => 'Escribe una dirección de correo para invitar a alguien, o deja el campo vacío para crear un enlace.',

    // Entrar en un área de trabajo no da acceso a ningún espacio: estas
    // casillas lo ponen en los equipos y espacios en el mismo momento.
    'workspace_preassign_hint' => 'Opcional: ponlo en equipos y espacios al mismo tiempo. Normalmente es el equipo el que da acceso a los espacios; los espacios de la lista son los tuyos. Un equipo ocupa una plaza — entrar en el área de trabajo no.',
    'workspace_preassign_teams' => 'Equipos',
    'workspace_preassign_spaces' => 'Espacios de los que eres propietario',
    'workspace_preassign_role_label' => 'En :space podrá',
    'workspace_invite_pending_grants' => 'Entra en :what',

    'workspace_member_suspend' => 'Suspender',
    'workspace_member_unsuspend' => 'Readmitir',
    'workspace_member_suspended_chip' => 'Suspendido',
    'workspace_member_suspended' => 'Suspendido. No ve nada de esta área de trabajo hasta que lo readmitas; sus equipos y sus accesos se quedan exactamente como estaban.',
    'workspace_member_unsuspended' => 'Ya está dentro otra vez, exactamente donde estaba.',
    'workspace_member_suspend_self' => 'No puedes suspenderte a ti mismo: no podrías llegar a la página que lo levanta.',

    'workspace_delete' => 'Eliminar esta área de trabajo',
    'workspace_delete_for' => 'Eliminar :name',
    'workspace_delete_hint' => 'Se va todo: cada espacio, cada tarea, cada comentario y cada archivo. Aquí no hay nada que pueda devolverlo. Tienes :days días para cambiar de idea: hasta entonces funciona con normalidad y cualquier administrador puede pararlo.',
    'workspace_delete_takes_teams' => 'Equipos que se van: :count',
    'workspace_delete_takes_people' => 'Personas que la pierden: :count',
    'workspace_delete_takes_work' => 'Cada espacio, tarea, comentario, nota y archivo del área de trabajo.',
    'workspace_delete_confirm_label' => 'Escribe el nombre del área de trabajo para confirmar',
    'workspace_delete_do' => 'Eliminar esta área de trabajo',
    'workspace_delete_name_mismatch' => 'Ese no es el nombre de esta área de trabajo, así que no se ha hecho nada.',
    'workspace_delete_personal' => 'Esta es un área de trabajo personal y no se puede eliminar. Nació con la cuenta y contiene su propio espacio; no se puede crear otra.',
    'workspace_delete_scheduled' => 'Esta área de trabajo se eliminará el :date. Hasta entonces funciona con normalidad y cualquier administrador puede pararlo.',
    'workspace_delete_pending' => 'Esta área de trabajo se eliminará el :date, con todo lo que contiene.',
    'workspace_delete_pending_hint' => 'Todavía no se ha eliminado nada y no hay nada oculto: el área de trabajo funciona exactamente igual. Pararlo lo deja todo como estaba, sin dejar rastro.',
    'workspace_delete_cancel' => 'No la elimines',
    'workspace_delete_cancelled' => 'Cancelado. No se ha eliminado nada.',
    'workspace_delete_banner' => 'Esta área de trabajo se eliminará el :date, con todos los espacios y tareas que contiene.',
    'workspace_delete_banner_link' => 'Párralo',

    'plan_teams_exhausted' => 'El plan de esta área de trabajo permite :max equipos y están todos en uso. Cambia el plan en la página Área de trabajo, o archiva un equipo.',
    'plan_seats_exhausted' => 'El plan de esta área de trabajo permite :max plazas y están todas ocupadas. Cambia el plan en la página Área de trabajo, o saca a alguien de todos los equipos en los que esté.',
    'space_needs_a_name' => 'Un espacio necesita un nombre.',

    // Vistas guardadas — disposiciones con nombre de un tablero. Ver TaskSavedViewService.
    'saved_view_needs_a_name' => 'Una vista guardada necesita un nombre.',
    'saved_view_needs_a_screen' => 'Esa no es una pantalla en la que se pueda guardar una vista.',
    'saved_view_too_many' => 'Puedes guardar :count vistas en un espacio. Elimina una para añadir otra.',
    'saved_view_missing' => 'Esa vista guardada ya no existe.',
    'saved_views' => 'Vistas',
    'saved_view_save_this' => 'Guardar esta vista',
    'saved_view_name_hint' => 'Ponle un nombre',
    'saved_view_how' => 'Primero filtra, ordena o agrupa las tareas; después guarda aquí la disposición con un nombre.',
    'saved_view_stock_how' => 'Esta es una vista predefinida. Cambia un filtro o el orden para hacerla tuya y guárdala con un nombre.',
    'saved_view_update' => 'Actualizarla a lo que hay en pantalla',
    'saved_view_delete' => 'Eliminar esta vista',
    'saved_view_set_default' => 'Abrir aquí este espacio',
    'saved_view_unset_default' => 'Dejar de abrir aquí este espacio',
    'saved_view_name_taken' => 'Ya tienes una vista llamada ":name" aquí. Elige otro nombre, o actualiza esa.',
    'saved_view_needs_a_scope' => 'Una vista de Mis tareas necesita decir de qué tareas trata.',
    'drop_neighbour_not_here' => 'Esa tarjeta ya no está en esta lista. Recarga la página e inténtalo de nuevo.',
    'home_error_hidden_subtask' => 'Una de las subtareas de esta tarea está en un espacio que no puedes editar, así que su espacio principal no puede moverse allí. Pide ayuda a alguien que tenga acceso a ambos.',
    'drop_neighbours_out_of_order' => 'Esas dos tarjetas ya no están en ese orden. Recarga la página e inténtalo de nuevo.',
    'drop_says_two_things' => 'Ese movimiento indicó la posición dos veces. Recarga la página e inténtalo de nuevo.',
    'drop_names_no_place' => 'Ese movimiento no indicó la posición. Recarga la página e inténtalo de nuevo.',
    'saved_view_rename' => 'Renombrar esta vista',
    'saved_view_open_mine_here' => 'Abrir Mis tareas en esta vista',
    'saved_view_stop_mine_here' => 'Dejar de abrir Mis tareas en esta vista',
    'views_menu' => 'Vistas',
    'saved_view_overwrite_title' => '¿Sobrescribir ":name"?',
    'saved_view_overwrite_body' => 'Abrirá lo que hay ahora en pantalla en lugar de la disposición con la que se guardó.',
    'saved_view_overwrite_confirm' => 'Sobrescribir',
    'saved_view_delete_title' => '¿Eliminar ":name"?',
    'saved_view_delete_body' => 'El nombre y su disposición se olvidan. Ninguna tarea se toca.',
    'merge_error_dependency_gone' => 'Una tarea de la que esta depende ya no existe.',

    // Estadísticas — lo que ha completado quien lee, y lo que le ha valido.
    // ⚠️ PERSONALES, Y CADA CADENA DE AQUÍ DICE "TÚ". Esta página cuenta los
    // cierres HECHOS por quien lee, que no es lo que cuenta el contador
    // "hechos esta semana" de la portada (ese es assigned_to = yo), así que el
    // texto tiene que decir sin ambigüedad de quién es el trabajo.
    'stats' => 'Estadísticas',
    'get_apps' => 'Descarga las apps',
    'stats_dateline' => 'Lo que has completado, y con cuánta constancia',
    'stats_counts_note' => 'Cada número de aquí cuenta una tarea que cerraste tú, en cualquier espacio al que puedas llegar. Cerrar dos veces la misma tarea — reabierta y terminada de nuevo — cuenta dos veces, porque ambas fueron trabajo.',

    // Hábitos — rachas personales y un alijo de juego opcional.
    'habits' => 'Hábitos',
    'habits_dateline' => 'Lo que sigues haciendo, día tras día',
    'habits_empty' => 'Aún no hay hábitos',
    'habits_empty_hint' => 'Añade uno que quieras mantener — estiramientos, un paseo, una página de lectura. Marca los días en que lo haces.',
    'habits_new' => 'Nuevo hábito',
    'habits_edit' => 'Editar hábito',
    'habits_archive' => 'Archivar',
    'habits_title' => 'Nombre',
    'habits_schedule' => 'Días',
    'habits_reward' => 'Alijo de recompensa',
    'habits_reward_hint' => 'Ganas dinero de juego cuando mantienes el hábito; saltarte un día cuesta el doble.',
    'habits_reward_unit' => 'Por día cumplido',
    'habits_reward_aim' => 'Para qué estás ahorrando',
    'habits_reward_target' => 'Meta',
    'habits_streak' => 'Racha',
    'habits_check_in' => 'Marcar',
    'habits_uncheck' => 'Deshacer marcado',
    'habits_amount_save' => 'Guardar cantidad',
    'habits_save' => 'Guardar',
    'habits_cancel' => 'Cancelar',
    'habits_save_failed' => 'No se pudo guardar ese hábito.',
    'habits_reminder_headline' => 'Hora de un hábito',
    'habits_weekday_1' => 'Lun',
    'habits_weekday_2' => 'Mar',
    'habits_weekday_3' => 'Mié',
    'habits_weekday_4' => 'Jue',
    'habits_weekday_5' => 'Vie',
    'habits_weekday_6' => 'Sáb',
    'habits_weekday_7' => 'Dom',
    'habits_frequency' => 'Con qué frecuencia',
    'habits_frequency_daily' => 'Cada día',
    'habits_frequency_weekly' => 'Semanal',
    'habits_frequency_interval' => 'Cada N días',
    'habits_times_per_week' => 'Veces por semana',
    'habits_every_days' => 'Cada cuántos días',
    'habits_goal' => 'Meta',
    'habits_goal_binary' => 'Hecho o no',
    'habits_goal_count' => 'Cantidad',
    'habits_goal_target' => 'Objetivo',
    'habits_goal_unit' => 'Unidad',
    'habits_check_mode' => 'Cómo marcar',
    'habits_check_auto' => '+1 automático',
    'habits_check_manual' => 'Introducir cantidad',
    'habits_check_complete_all' => 'Completar meta',
    'habits_duration' => 'Durante cuánto',
    'habits_duration_forever' => 'Para siempre',
    'habits_duration_custom' => 'Hasta…',
    'habits_ends_on' => 'Termina el',
    'habits_reminders' => 'Recordatorios',
    'habits_reminders_add' => 'Añadir',
    'habits_reminders_hint' => 'Hora (HH:MM)',
    'habits_note' => 'Nota de hoy',
    'habits_note_save' => 'Guardar nota',
    'habits_amount_prompt' => '¿Cuánto hoy?',
    'habits_settings_dateline' => 'Si Hábitos aparece en la barra, y la moneda del alijo.',
    'habits_settings_open' => 'Abrir Hábitos',
    'habits_settings_tracker_heading' => 'Seguimiento',
    'habits_enabled' => 'Mostrar Hábitos',
    'habits_enabled_hint' => 'Si está apagado, el ítem Hábitos desaparece de la barra y /habits te envía a Mis tareas. Tus hábitos y el alijo se quedan.',
    'habits_settings_currency_heading' => 'Moneda de recompensa',
    'habits_currency' => 'Moneda de juego',
    'habits_currency_hint' => 'Solo para las etiquetas del alijo — no es una cartera real.',
    'habits_settings_currency_invalid' => 'Elige una de las monedas de la lista.',
    'habits_settings_save' => 'Guardar',
    'habits_settings_saved' => 'Guardado.',
    'habits_settings_failed' => 'No se guardó. No ha cambiado nada.',
    'habits_settings_quiet_hours_heading' => 'Horas de silencio',
    'habits_settings_quiet_hours_label' => 'Retener recordatorios de hábitos en horas de silencio',
    'habits_settings_quiet_hours_hint' => 'Usa la misma ventana de silencio que las notificaciones de tareas. Si está desactivado, los recordatorios llegan a la hora elegida.',
    'habits_skip' => 'Omitir hoy',
    'habits_skip_already_kept' => 'Ya has registrado hoy.',
    'habits_pause' => 'Pausar',
    'habits_pause_until' => 'Pausar hasta',
    'habits_resume' => 'Reanudar',
    'habits_paused_until' => 'Pausado hasta :date',
    'habits_restore' => 'Restaurar',
    'habits_archived' => 'Hábitos archivados',
    'habits_reorder_up' => 'Subir',
    'habits_reorder_down' => 'Bajar',
    'habits_colour' => 'Color',
    'habits_ledger' => 'Libro de recompensas',
    'habits_ledger_empty' => 'Aún no hay entradas de recompensa.',
    'habits_ledger_reason_kept' => 'Cumplido',
    'habits_ledger_reason_miss' => 'Incumplido',
    'habits_ledger_reason_streak_7' => 'Racha de 7 días',
    'habits_ledger_reason_streak_30' => 'Racha de 30 días',
    'habits_ledger_reason_streak_100' => 'Racha de 100 días',
    'habits_ledger_reason_perfect_week' => 'Semana perfecta',
    'habits_ledger_reason_comeback' => 'Recuperación',
    'habits_ledger_reason_note' => 'Bonus por nota',
    'habits_quote_persist' => 'Sigue — la constancia suma.',
    'habits_quote_small_steps' => 'Los pasos pequeños también cuentan.',
    'habits_quote_show_up' => 'Presentarse es el trabajo.',
    'habits_quote_one_day' => 'Un día a la vez.',
    'habits_quote_quiet_progress' => 'El progreso puede ser silencioso.',
    'habits_quote_keep_going' => 'Sigue adelante.',
    'habits_quote_start_small' => 'Empieza en pequeño.',
    'habits_quote_done_is_better' => 'Hecho vale más que perfecto.',
    'habits_quote_habit_compound' => 'Los hábitos se acumulan.',
    'habits_quote_be_kind' => 'Sé amable contigo.',
    'habits_quote_consistency' => 'Constancia, no intensidad.',
    'habits_quote_momentum' => 'El impulso empieza con uno.',
    'habits_quote_present' => 'Quédate en el presente.',
    'habits_quote_finish_line' => 'La meta se mueve contigo.',
    'habits_quote_drip' => 'Gotas constantes llenan el cubo.',
    'habits_quote_practice' => 'Práctica, no actuación.',
    'habits_quote_return_tomorrow' => 'Puedes volver mañana.',
    'habits_quote_soft_win' => 'Una victoria suave también cuenta.',
    'habits_quote_no_zero' => 'No dejes hoy en cero.',
    'habits_quote_breathe' => 'Pausa y respira.',
    'habits_quotes' => 'Frases',
    'habits_quotes_hint' => 'Frases listas y propias. Cada día aparece una en el hábito.',
    'habits_quotes_add_stock' => 'Añadir una frase lista',
    'habits_quotes_add_custom' => 'Añadir la tuya',
    'habits_quotes_custom_placeholder' => 'Tu frase',
    'habits_quotes_another' => 'Otra',
    'habits_diary' => 'Diario',
    'habits_diary_empty' => 'Sin notas aún. Tras el check-in puedes escribir una.',
    'habits_diary_open' => 'Diario',
    'habits_diary_back' => 'Volver',
    'habits_month' => 'Días recientes',
    'habits_today_summary' => ':done de :total hechos hoy',
    'habits_diary_kept' => 'Cumplido',
    'habits_diary_skipped' => 'Omitido',
    'habits_quote_on' => 'Activada',
    'habits_quote_off' => 'Desactivada',
    'habits_note_modal_title' => '¿Cómo fue?',
    'habits_note_modal_save' => 'Guardar nota',
    'habits_note_modal_later' => 'Más tarde',
    'habits_note_add' => 'Añadir una nota…',
    'habits_note_edit' => 'Editar la nota de hoy',
    'habits_note_needs_checkin' => 'Marca o salta hoy primero: la nota pertenece a la entrada del día.',
    'habits_diary_edit' => 'Editar esta nota',
    'habits_note_day_heading' => 'Nota para :day',
    'habits_note_day_refused' => 'Ese día no tiene registro, así que la nota no se guardó.',
    'habits_note_delete' => 'Eliminar nota',
    'habits_note_deleted' => 'Nota eliminada',
    'habits_note_undo' => 'Deshacer',
    'habits_row_menu' => 'Acciones del hábito',
    'habits_pause_until_action' => 'Pausar hasta…',

    'stats_today' => 'Hoy',
    'stats_week' => 'Esta semana',
    'stats_month' => 'Este mes',
    'stats_total' => 'Desde siempre',
    'stats_of_goal' => 'de :goal',
    'stats_goal_met' => 'Objetivo cumplido',
    'stats_goal_to_go' => 'faltan :count',

    'stats_streaks' => 'Rachas',
    'stats_streak_days' => 'Racha de días',
    'stats_streak_weeks' => 'Racha de semanas',
    // La racha del ritual de cierre - fase S3. ⚠️ "CERRADOS", no
    // "planificados": cuenta las tardes que se terminaron a propósito, que no
    // es lo mismo que los días que tenían un plan.
    'stats_streak_closes' => 'Días cerrados seguidos',
    // La racha del balance semanal - fase W3. ⚠️ LA MISMA FRASE CON UNA PALABRA
    // CAMBIADA: los dos recuadros van uno al lado del otro y son el mismo gesto
    // a dos escalas, así que el sustantivo por sí solo debe bastar para
    // distinguirlos.
    'stats_streak_week_closes' => 'Semanas cerradas seguidas',
    'stats_streak_best' => 'Récord :count',
    'stats_streak_note' => 'Hoy no corta una racha hasta que termine: un día todavía en curso se salta, no se cuenta como fallado.',
    'stats_streak_none' => 'Aún no hay racha. Cumple tu objetivo diario para empezar una.',

    'stats_rhythm' => 'Ritmo',
    'stats_last_days' => 'Últimos :count días',
    'stats_last_weeks' => 'Últimas :count semanas',
    'stats_active_days' => 'Días en que completaste algo',
    'stats_best_day' => 'Día más intenso',
    'stats_since' => 'Desde el :date',

    'stats_where' => 'Dónde estuvo el trabajo',
    'stats_where_elsewhere' => 'Espacios que ya no puedes abrir',
    'stats_where_note' => 'Solo se nombran los espacios que aún puedes abrir. El trabajo hecho en un espacio del que te han quitado se cuenta, no se nombra.',
    'stats_where_none' => 'Todavía nada completado.',

    'stats_punctuality' => 'Puntualidad',
    'stats_on_time' => 'Dentro del plazo',
    'stats_late' => 'Después del plazo',
    'stats_undated' => 'Sin plazo',
    'stats_punctuality_note' => 'Una tarea sin plazo no es ni lo uno ni lo otro, y se cuenta aparte. Este recuadro lee las tareas tal como están ahora, así que una tarea cerrada dos veces cuenta una sola vez.',

    // El plan frente a sí mismo: horas, no tareas. La palabra es "franja"; las
    // claves internas siguen siendo `stats_plan_*` en todos los idiomas.
    'stats_plan' => 'Horas que has reservado',
    'stats_plan_planned' => 'Planificadas',
    'stats_plan_done' => 'Marcadas como hechas',
    'stats_plan_logged' => 'Registradas desde una franja',
    'stats_plan_none' => 'Ninguna franja en las últimas dos semanas.',
    'stats_plan_none_hint' => 'Una franja es una hora que reservas para algo, distinta de cuándo vence. Planifica una y aparecerá aquí.',
    'stats_plan_unavailable' => 'Todavía no disponible aquí.',
    'stats_plan_note' => 'Minutos, no tareas. "Planificadas" son todas las franjas del día; "Marcadas como hechas" las que has marcado. "Registradas desde una franja" cuenta solo los registros de tiempo hechos desde una franja, así que no es todo el tiempo que has registrado.',

    // ── Calibración: tus propias estimaciones frente a tus propias horas.
    //    Nunca un veredicto: sin "tarde", sin recuento de excesos, sin ordenar
    //    por lo mal que fue una fila. Una constante por la que multiplicar.
    'stats_calibration' => 'Cómo van tus estimaciones',
    'stats_calibration_waiting' => 'Todavía no hay nada que mostrar. Una proporción sacada de un puñado de tareas es ruido, no autoconocimiento, así que esto espera a :floor: llevas :have.',
    'stats_calibration_what_counts' => 'Qué cuenta: una tarea terminada a la que le pusiste una duración y en la que solo tú registraste horas.',
    'stats_calibration_headline' => 'Estimas :estimate y en realidad lleva unos :actual.',
    'stats_calibration_ratio' => 'Unas :ratio× tu estimación. Multiplica por ahí y te quedarás cerca.',
    'stats_calibration_about_right' => 'Tus estimaciones son bastante acertadas.',
    'stats_calibration_sample' => '{1} De 1 tarea terminada.|[2,*] De :count tareas terminadas.',
    'stats_calibration_timed' => '{0} Ninguna se cronometró: las horas se escribieron de memoria.|{1} 1 de ellas se cronometró.|[2,*] :count de ellas se cronometraron.',
    'stats_calibration_by_space' => 'Por espacio',
    'stats_calibration_by_label' => 'Por etiqueta',
    'stats_calibration_label_note' => 'Una tarea cuenta en todas las etiquetas que lleva, así que estas cifras no suman el total de arriba.',
    'stats_calibration_from' => '{1} de 1 tarea|[2,*] de :count tareas',
    'stats_punctuality_none' => 'Todavía ninguna tarea con plazo completada.',

    'stats_badges' => 'Insignias',
    'stats_badges_tally' => ':earned de :total',
    'stats_badges_next' => 'La siguiente',
    'stats_badges_none' => 'Todavía ninguna — la primera es :first.',
    'stats_badges_all' => 'Todas las insignias conseguidas. No queda nada por alcanzar.',
    'stats_edit_goals' => 'Cambiar tus objetivos',

    'stats_empty' => 'Todavía nada que contar',
    'stats_empty_hint' => 'Completa una tarea y esta página empieza a llevar la cuenta. Tus objetivos están en Ajustes: son la medida de una racha.',

    // Las seis familias de insignias. `:count` es el umbral, nunca el número
    // de quien lee — "100 tareas" es el nombre de la insignia y no cambia.
    'badge_total' => ':count tareas completadas',
    'badge_streak' => 'Racha de :count días',
    'badge_weeks' => 'Racha de :count semanas',
    'badge_goal_days' => ':count días en objetivo',
    // La familia del ritual de cierre - fase S3. Lleva el nombre del ACTO, no
    // el de la racha: ":count días cerrados" es algo hecho :count veces.
    'badge_closes' => ':count días cerrados',
    // La familia del balance semanal - fase W3, con la misma regla de nombre:
    // ":count semanas cerradas" son :count viernes mirando hacia atrás.
    'badge_week_closes' => ':count semanas cerradas',
    'badge_locked' => 'faltan :count',

    // ──────────────────────── cómo empieza una tarea nueva
    //
    // ⚠️ EL VALOR POR DEFECTO SE ESCRIBE EN LA FRASE, no se aplica a
    // escondidas: la casilla se abre con "hoy !2" dentro, visible y a una
    // tecla de desaparecer.
    'new_tasks' => 'Tareas nuevas',
    'new_tasks_dateline' => 'Cómo se abre tu añadido rápido — solo tuyo',
    'new_task_due_heading' => 'Fecha de vencimiento',
    'new_task_due_none' => 'Sin fecha',
    'new_task_due_hint' => 'La palabra entra en la casilla, así que una tarea que vence otro día es una palabra que cambiar.',
    'new_task_priority_hint' => 'Se escribe !1 – !4, que también puedes teclear; p1 – p4 dicen lo mismo.',
    'new_task_due_invalid' => 'Elige hoy, mañana o sin fecha.',
    'new_task_priority_invalid' => 'Elige una de las cuatro prioridades, o ninguna.',
    'new_task_duration_heading' => 'Duración',
    'new_task_duration_none' => 'Sin duración',
    'new_task_duration_minutes' => ':count minutos',
    'new_task_duration_hint' => 'Solo se aplica cuando una tarea nueva recibe una hora: la frase pasa a decir 10:30-11:00 en vez de 10:30. Por sí sola nunca le pone hora a una tarea.',

    // La franja laboral: no es un valor por defecto de composición, y aun así
    // vive en esta pestaña — ver la nota en el partial. Una preferencia, dos
    // pantallas.
    'new_task_hours_heading' => 'Horario de trabajo',
    'new_task_hours_start' => 'Mi jornada empieza a las',
    'new_task_hours_end' => 'Mi jornada termina a las',
    'new_task_hours_none' => 'Usar el valor por defecto',
    'new_task_hours_midnight' => 'Medianoche',
    'new_task_hours_hint' => 'Dónde la vista diaria pliega las horas, y el tramo sobre el que el planificador mide tu tiempo libre. Sin tocar, va de :start a :end. Pon los dos, o ninguno: el trabajo fuera de tu horario nunca se oculta, el pliegue se abre solo.',
    'new_task_hours_invalid' => 'Elige una hora entera del día.',
    'new_task_hours_pair' => 'Pon los dos extremos de tu jornada, o ninguno.',
    'new_task_hours_order' => 'Tu jornada tiene que terminar después de empezar.',
    'new_task_duration_invalid' => 'Elige 15, 30, 45 o 60 minutos, o ninguna duración.',
    'new_tasks_saved' => 'Guardado. El añadido rápido se abrirá así a partir de ahora.',
    'new_tasks_save_failed' => 'No se pudo guardar. No se ha cambiado nada.',
    'new_tasks_reset' => 'El añadido rápido vuelve a abrirse vacío.',
    'new_tasks_reset_button' => 'Olvidar esto',

    // Objetivos — los dos números con los que se miden rachas e insignias.
    'goals' => 'Objetivos',
    'goal_dateline' => 'Lo que te propones completar — solo tuyo',
    'goal_intro' => 'Estos dos números son la medida de tus rachas y tus insignias. Nadie más los ve, y cambiarlos no cambia nada para nadie más.',
    'goal_daily_label' => 'Tareas al día',
    'goal_weekly_label' => 'Tareas a la semana',
    'goal_daily_hint' => 'Cúmplelo y el día entra en tu racha. Entre 1 y :max.',
    'goal_weekly_hint' => 'Un objetivo solo diario castiga una semana trabajada en dos días largos. Entre 1 y :max.',
    'goal_default_note' => 'Nunca los has fijado, así que rigen los valores por defecto: :daily al día, :weekly a la semana.',
    'goal_chosen_note' => 'Estos son tuyos. El valor por defecto es :daily al día, :weekly a la semana.',
    'goal_today_so_far' => 'Completadas hoy',
    'goal_week_so_far' => 'Completadas esta semana',
    'goal_save' => 'Guardar objetivos',
    'goal_reset_button' => 'Usar el valor por defecto',
    'goal_saved' => 'Objetivos guardados',
    'goal_reset' => 'De vuelta al valor por defecto',
    'goal_save_failed' => 'No se han podido guardar tus objetivos',
    'goal_daily_invalid' => 'El objetivo diario tiene que ser un número entero entre 1 y :max.',
    'goal_weekly_invalid' => 'El objetivo semanal tiene que ser un número entero entre 1 y :max.',
    'goal_see_stats' => 'Ver tus estadísticas',

    // ── Cómo quiere medirse esta persona, no contra qué.
    'goal_measure_heading' => 'Cómo se te mide',
    'goal_off_label' => 'No me midas contra un objetivo',
    'goal_off_hint' => 'Quita el objetivo, las rachas y las insignias de todas las pantallas donde aparecen. Lo que has terminado se queda: los recuentos, los dos gráficos y el desglose por espacio siguen ahí.',
    'goal_off_note' => 'Tus números se conservan mientras esto está activado, así que al desactivarlo vuelve tu propio objetivo y no el valor por defecto.',
    'goal_off_invalid' => 'Los objetivos están activados o desactivados.',
    'goal_grace_label' => 'Días a la semana que pueden quedar en blanco',
    'goal_grace_hint' => 'Una racha diaria sobrevive a este número de días sin cumplir dentro de cualquier semana. Un día en blanco mantiene viva la racha y nunca cuenta como un día cumplido.',
    'goal_grace_none' => 'Ninguno: todos los días cuentan',
    'goal_grace_choice' => '{1} 1 día a la semana|[2,*] :count días a la semana',
    'goal_grace_invalid' => 'Los días en blanco tienen que ser un número entero entre 0 y :max.',
    'stats_goals_off' => 'Tienes los objetivos desactivados, así que en esta página no hay objetivo, ni racha, ni insignias. Todo lo de abajo es el registro de lo que has terminado.',
    'stats_goals_off_link' => 'Volver a activar los objetivos',
    'home_badges_off' => 'Objetivos desactivados. Esto es lo que has terminado.',

    // La tarjeta de insignias en la portada del módulo.
    // ⚠️ `home_badges` ES PORTANTE. La barra del pie de la portada dibuja un
    // chip de restauración por cada tarjeta guardada como
    // `__('app.home_' . $card)`, así que una tarjeta sin clave `home_<nombre>`
    // aquí se restaura con la cadena literal "app.home_badges".
    'home_badges' => 'Tu racha',
    'home_badges_none' => 'Completa una tarea y tu racha empieza aquí.',
    'home_badges_today' => ':done de :goal tareas hechas hoy',
    'home_badges_week' => ':done de :goal tareas hechas esta semana',
    'home_streak_days' => '{0} Aún sin racha|{1} Racha de 1 día|[2,*] Racha de :count días',
    'home_badges_more' => 'Todas las estadísticas',

    // Uso — el uso del módulo en esta instancia, una pestaña en Ajustes.
    // ⚠️ SOLO SUPERADMIN, y es la única pantalla de aquí que cuenta también los
    // espacios que quien la lee no puede abrir. Cada cadena de abajo nombra un
    // número o una persona: ninguna puede llevar el nombre de un espacio ni el
    // título de una tarea, y ninguna debe empezar a hacerlo.
    'usage' => 'Uso',
    'usage_dateline' => 'Todos los espacios de un área de trabajo, contados — solo superadmins',

    'ai_usage' => 'Gasto en IA',
    'ai_usage_dateline' => 'Lo que cuesta el asistente de IA, área de trabajo por área de trabajo — solo superadmins',
    'ai_usage_note' => 'Las cifras de arriba son las de todo el producto; la tabla de abajo es lo que has filtrado, con gasto o sin él. Los importes son los que Anthropic factura por las llamadas hechas; no se registra ningún prompt, tarea ni persona.',
    'ai_usage_product_heading' => 'Todo el producto',
    'ai_usage_heading' => 'Por área de trabajo',
    'ai_usage_month' => 'Este mes',
    'ai_usage_all_time' => 'Desde siempre',
    'ai_usage_calls' => 'Llamadas este mes',
    'ai_usage_workspaces_active' => 'Áreas de trabajo que lo usan este mes',
    'ai_usage_col_workspace' => 'Área de trabajo',
    'ai_usage_col_plan' => 'Plan',
    'ai_usage_col_calls' => 'Llamadas',
    'ai_usage_col_tokens_in' => 'Tokens de entrada',
    'ai_usage_col_tokens_out' => 'Tokens de salida',
    'ai_usage_col_month' => 'Este mes',
    'ai_usage_col_all_time' => 'Desde siempre',
    'ai_usage_col_last_used' => 'Último uso',
    'ai_usage_never' => 'Nunca',
    'ai_usage_empty' => 'Todavía no hay áreas de trabajo.',
    'usage_privacy_note' => 'Números, más los nombres de los diez archivos más pesados. Todo lo demás de los espacios privados que no puedes abrir sigue cerrado: ningún nombre de espacio, ningún título de tarea, ninguna forma de entrar.',
    'usage_spaces_heading' => 'Espacios',
    'usage_work_heading' => 'Trabajo',
    'usage_files_heading' => 'Archivos',
    'usage_people_heading' => 'Personas',
    'system_log_purge' => 'Vaciar este registro',
    'system_log_purge_body' => 'Desaparecen todas las líneas de :file. Las nuevas siguen llegando ahí como siempre.',
    'system_log_purge_note' => 'No se puede deshacer. Normalmente se hace porque aquí ha acabado algo que no debía, y guardar una copia para deshacer es guardar esa cosa.',
    'system_log_emptied' => ':file está vacío.',
    'system_log_unknown_file' => 'No hay ningún registro con ese nombre. No se ha vaciado nada.',
    'system_log_empty_failed' => 'Ese registro no se ha podido abrir para escribir. No se ha vaciado nada.',
    'system_log_show_detail' => 'Mostrar el detalle',
    'system_log_hide_detail' => 'Ocultar el detalle',
    'system_audit_count' => '{0} todavía no hay nada|{1} una entrada|[2,*] :count entradas',
    'system_audit_intro' => 'Todo lo que un superadministrador ha hecho en esta sección, lo más reciente primero. Nada de esto se puede editar ni borrar, y ese es justamente el sentido.',
    'system_audit_filter' => 'Acción',
    'system_audit_filter_all' => 'Todo',
    'system_audit_newest' => 'Volver a lo más reciente',
    'system_audit_older' => 'Ver entradas anteriores',
    'system_audit_none' => 'No hay nada registrado.',
    'system_audit_console' => 'Desde la consola',
    'system_audit_col_when' => 'Cuándo',
    'system_audit_col_who' => 'Quién',
    'system_audit_col_act' => 'Acción',
    'system_audit_col_subject' => 'Sobre qué',
    'system_audit_col_details' => 'Detalles',
    'system_audit_subject_user' => 'Cuenta',
    'system_audit_subject_space' => 'Espacio',
    'system_audit_subject_workspace' => 'Espacio de trabajo',
    'system_audit_subject_product' => 'Producto',
    'system_audit_action_user_suspend' => 'Suspendió una cuenta',
    'system_audit_action_user_restore' => 'Volvió a dar acceso a una cuenta',
    'system_audit_action_user_erase' => 'Borró una cuenta',
    'system_audit_action_superadmin_grant' => 'Hizo superadministrador a alguien',
    'system_audit_action_superadmin_revoke' => 'Retiró el rol de superadministrador',
    'system_audit_action_space_trash' => 'Envió a la papelera un espacio huérfano',
    'system_audit_action_workspace_schedule' => 'Programó el cierre de un espacio de trabajo',
    'system_audit_action_workspace_cancel' => 'Anuló un cierre programado',
    'system_audit_action_waiver_grant' => 'Concedió una exención para entidades sin ánimo de lucro',
    'system_audit_action_waiver_refuse' => 'Denegó una exención para entidades sin ánimo de lucro',
    'system_audit_action_waiver_proof' => 'Abrió el justificante de un solicitante',
    'system_audit_action_log_purge' => 'Vació un archivo de registro',
    'system_audit_action_mailbox_save' => 'Cambió los ajustes del buzón',

    'system_bugs_intro' => 'Cada informe de fallo y sugerencia enviados por una persona autenticada, del más reciente. Los abiertos esperan ser leídos y cerrados; los archivados se ocultan salvo que los pidas.',
    'system_bugs_filter' => 'Estado',
    'system_bugs_filter_all' => 'Todo menos lo archivado',
    'system_bugs_status_open' => 'Abierto',
    'system_bugs_status_resolved' => 'Resuelto',
    'system_bugs_open_count' => '{0} ninguno abierto|{1} uno abierto|[2,*] :count abiertos',
    'system_bugs_none' => 'Ningún informe coincide.',
    'system_bugs_col_title' => 'Título',
    'system_bugs_col_severity' => 'Gravedad',
    'system_bugs_col_status' => 'Estado',
    'system_bugs_col_reporter' => 'Quién lo envió',
    'system_bugs_col_workspace' => 'Espacio de trabajo',
    'system_bugs_col_when' => 'Cuándo',
    'system_bugs_back' => 'Volver a la lista',
    'system_bugs_resolve' => 'Marcar como resuelto',
    'system_bugs_resolved' => 'Resuelto',
    'system_bugs_resolved_flash' => 'Informe marcado como resuelto.',
    'system_bugs_field_description' => 'Descripción',
    'system_bugs_field_context' => 'Contexto',
    'system_bugs_field_attachments' => 'Adjuntos',
    'system_bugs_attachments_none' => 'Sin adjuntos.',
    'system_bugs_field_page_url' => 'Página',
    'system_bugs_field_page_title' => 'Título de la página',
    'system_bugs_field_route' => 'Ruta',
    'system_bugs_field_viewport' => 'Ventana',
    'system_bugs_field_user_agent' => 'Navegador',
    'system_bugs_field_locale' => 'Idioma',
    'system_bugs_field_ip' => 'Dirección IP',
    'system_bugs_download' => 'Descargar',
    'system_bugs_field_email' => 'Correo',
    'system_bugs_status_archived' => 'Archivado',
    'system_bugs_kind_filter' => 'Tipo',
    'system_bugs_kind_all' => 'Fallos e ideas',
    'system_bugs_kind_bug' => 'Fallo',
    'system_bugs_kind_feature' => 'Propuesta',
    'system_bugs_col_kind' => 'Tipo',
    'system_bugs_archive' => 'Archivar',
    'system_bugs_archived_flash' => 'Archivado.',
    'system_bugs_delete' => 'Eliminar',
    'system_bugs_delete_body' => 'Esto elimina el informe y sus adjuntos para siempre. No se puede deshacer.',
    'system_bugs_deleted_flash' => 'Eliminado.',
    'system_bugs_cancel' => 'Cancelar',
    'system_audit_action_bug_archive' => 'Archivó un informe de fallo o una idea',
    'system_audit_action_bug_delete' => 'Eliminó un informe de fallo o una idea',

    'system_overview' => 'Resumen',
    'system_overview_hint' => 'Qué funciona, qué está atascado y qué te está esperando.',
    'system_overview_health' => 'En marcha',
    'system_overview_attention' => 'Te necesita',
    'system_overview_all_clear' => 'Ahora mismo no hace falta nada de ti.',
    'system_overview_scheduler' => 'Programador',
    'system_overview_queue' => 'Cola',
    'system_overview_push' => 'Notificaciones push',
    'system_overview_ssr' => 'Renderizado en el servidor',
    'system_overview_waiting' => 'A la espera de una decisión',
    'system_overview_ok' => 'En marcha',
    'system_overview_late' => '{1} una ejecución con retraso|[2,*] :count ejecuciones con retraso',
    'system_overview_quiet' => 'Tranquila',
    'system_overview_stale' => 'Sin worker',
    'system_overview_failed' => '{0} ninguno falló|{1} uno falló|[2,*] :count fallaron',
    'system_overview_off' => 'Sin configurar',
    'system_overview_ssr_off' => 'Apagado',
    'system_overview_ssr_unasked' => 'Sin consultar',
    'system_overview_ssr_up' => 'Responde',
    'system_overview_ssr_down' => 'No responde',
    'system_overview_none' => 'Ninguno',
    'system_overview_alert_late' => '{1} Un comando programado no se ha ejecutado cuando debía.|[2,*] :count comandos programados no se han ejecutado cuando debían.',
    'system_overview_alert_stale' => 'De la cola no sale nada desde hace :minutes minutos. Puede que el worker no esté en marcha.',
    'system_overview_alert_failed' => '{1} Un trabajo falló y espera a que lo reintenten o lo olviden.|[2,*] :count trabajos fallaron y esperan a que los reintenten o los olviden.',
    'system_overview_alert_push' => 'No hay credenciales push configuradas, así que cada notificación consta como enviada y no le llega a nadie.',
    'system_overview_alert_ssr' => 'El renderizado en el servidor está encendido y no responde.',
    'system_overview_alert_waivers' => '{1} Una exención para entidades sin ánimo de lucro espera una decisión.|[2,*] :count exenciones para entidades sin ánimo de lucro esperan una decisión.',
    'system_overview_alert_bugs' => '{1} Un informe de fallo abierto espera ser leído.|[2,*] :count informes de fallo abiertos esperan ser leídos.',
    'system_overview_alert_spaces' => '{1} Un espacio quedó huérfano tras un borrado.|[2,*] :count espacios quedaron huérfanos tras un borrado.',
    'system_overview_alert_workspaces' => '{1} Un espacio de trabajo se ha quedado sin nadie que pueda administrarlo.|[2,*] :count espacios de trabajo se han quedado sin nadie que pueda administrarlos.',
    'system_audit_action_user_2fa_reset' => 'Borró el segundo factor de una cuenta',
    'system_audit_action_user_passkeys_clear' => 'Quitó las passkeys de una cuenta',
    'system_audit_action_user_sessions_revoke' => 'Cerró las sesiones de una cuenta',
    'system_audit_action_user_password_reset' => 'Envió a una cuenta un enlace para restablecer la contraseña',
    'system_detail_capped' => 'Solo se muestran los :count primeros.',
    'system_pager_showing' => 'Mostrando :first–:last de :matched',
    'system_pager_previous' => 'Anteriores',
    'system_pager_next' => 'Siguientes',
    'system_user_back' => 'Todas las cuentas',
    'system_user_identity' => 'Quién es',
    'system_user_verified' => 'Dirección verificada',
    'system_user_username' => 'Nombre de usuario',
    'system_user_timezone' => 'Su zona horaria',
    'system_user_locale' => 'Su idioma',
    'system_user_default' => 'Sin definir',
    'system_user_workspaces' => 'Espacios de trabajo',
    'system_user_no_workspaces' => 'No está en ningún espacio de trabajo. Puede iniciar sesión igualmente y el producto le aparece vacío: así se ve una cuenta cuyo único espacio de trabajo se eliminó.',
    'system_user_role' => 'Rol',
    'system_user_joined' => 'Se unió',
    'system_user_suspended_here' => 'Suspendido aquí',
    'system_user_workspace_closing' => 'En cierre',
    'system_user_teams' => 'Equipos',
    'system_user_no_teams' => 'En ningún equipo. Pertenecer a un espacio de trabajo da ajustes y facturación; lo que alguien puede abrir en un espacio viene de un equipo o del propio espacio.',
    'system_user_team_archived' => 'archivado',
    'system_user_signin' => 'Cómo entra',
    'system_user_signin_note' => 'Con qué puede iniciar sesión, nunca la credencial en sí.',
    'system_user_password' => 'Contraseña definida',
    'system_user_totp' => 'Aplicación de autenticación',
    'system_user_email_codes' => 'Códigos por correo',
    'system_user_recovery_codes' => 'Códigos de recuperación restantes',
    'system_user_passkeys' => 'Claves de acceso',
    'system_user_sessions' => 'Sesiones iniciadas',
    'system_user_sessions_not_tracked' => 'No se registra con este driver de sesión',
    'system_user_identities' => 'Cuentas vinculadas',
    'system_user_devices' => 'Navegadores desde los que ha iniciado sesión',
    'system_user_device' => 'Navegador',
    'system_user_device_unknown' => 'Sin reconocer',
    'system_user_trusted' => 'Omite el segundo factor hasta',
    'system_user_apps' => 'Apps en las que ha iniciado sesión',
    'system_user_no_apps' => 'No ha iniciado sesión en la app de escritorio ni en la móvil.',
    'system_apps_desktop' => 'App de escritorio',
    'system_apps_mobile' => 'App móvil',
    'system_apps_intro' => 'Cada dispositivo con sesión iniciada en la app y la versión que comunicó por última vez. Cerrar sesión elimina el dispositivo; una app instalada sin sesión iniciada no se cuenta.',
    'system_apps_installs' => 'Instalaciones',
    'system_apps_count' => ':count instalación|:count instalaciones',
    'system_apps_active_week' => 'Activas en 7 días',
    'system_apps_active_month' => 'Activas en 30 días',
    'system_apps_versions' => 'Versiones',
    'system_apps_col_app' => 'App',
    'system_apps_col_version' => 'Versión',
    'system_apps_col_device' => 'Dispositivo',
    'system_apps_col_person' => 'Persona',
    'system_apps_col_signed_in' => 'Sesión iniciada',
    'system_apps_col_last_seen' => 'Último acceso',
    'system_apps_none' => 'Aún no hay dispositivos.',
    'system_apps_update' => 'actualización del :date',
    'system_apps_app_desktop' => 'Escritorio',
    'system_apps_app_ios' => 'iOS',
    'system_apps_app_android' => 'Android',
    'system_user_invitations' => 'Invitaciones que ha creado',
    'system_user_invitations_minted' => 'Creadas',
    'system_user_invitations_accepted' => 'Aceptadas',
    'system_user_invitations_unspent' => 'Todavía utilizables',
    'system_user_footprint' => 'Qué haría eliminarla',
    'system_user_footprint_none' => 'No queda nada suyo en ninguna parte. Eliminar la cuenta elimina la cuenta.',
    'system_user_footprint_goes' => 'Estas filas desaparecen, en todos los espacios de trabajo en los que está:',
    'system_user_footprint_stays' => 'Y estas se quedan, a propósito:',

    // ⚠️ Una frase por cada `table.column` sobre la que se prueba el borrado.
    // Véase lang/en/app.php para el motivo; PurgeMapGuardTest exige que estén
    // todas, en los tres idiomas.
    'system_user_footprint_col_activity_user_id' => 'Actividad que generaron',
    'system_user_footprint_col_activity_reads_user_id' => 'Hasta dónde habían leído',
    'system_user_footprint_col_alert_batches_user_id' => 'Avisos en cola para ellos',
    'system_user_footprint_col_alerts_user_id' => 'Avisos que se les enviaron',
    'system_user_footprint_col_attachments_uploaded_by' => 'Archivos que subieron',
    'system_user_footprint_col_board_preferences_user_id' => 'Sus preferencias de board',
    'system_user_footprint_col_calendar_feeds_user_id' => 'Feeds de calendario que crearon',
    'system_user_footprint_col_calendar_preferences_user_id' => 'Sus preferencias de calendario',
    'system_user_footprint_col_calendar_subscriptions_user_id' => 'Calendarios a los que se suscribieron',
    'system_user_footprint_col_column_preferences_user_id' => 'Columnas de board que configuraron',
    'system_user_footprint_col_comment_reactions_user_id' => 'Reacciones que dejaron',
    'system_user_footprint_col_comments_user_id' => 'Comentarios que escribieron',
    'system_user_footprint_col_comments_pinned_by' => 'Comentarios que fijaron',
    'system_user_footprint_col_compose_preferences_user_id' => 'Sus preferencias de tareas nuevas',
    'system_user_footprint_col_day_closes_user_id' => 'Días que cerraron',
    'system_user_footprint_col_day_priorities_user_id' => 'Su prioridad principal de un día',
    'system_user_footprint_col_dependencies_created_by' => 'Dependencias que crearon',
    'system_user_footprint_col_digest_log_user_id' => 'Resúmenes diarios que se les enviaron',
    'system_user_footprint_col_field_definitions_created_by' => 'Campos que crearon',
    'system_user_footprint_col_field_values_updated_by' => 'Valores de campo que pusieron',
    'system_user_footprint_col_focus_preferences_user_id' => 'Sus preferencias de enfoque',
    'system_user_footprint_col_followers_user_id' => 'Tareas que siguen',
    'system_user_footprint_col_goal_preferences_user_id' => 'Sus preferencias de objetivos',
    'system_user_footprint_col_habit_checkins_user_id' => 'Días de hábito que cumplieron',
    'system_user_footprint_col_habit_preferences_user_id' => 'Su configuración del rastreador de hábitos',
    'system_user_footprint_col_habit_quotes_user_id' => 'Frases en sus hábitos',
    'system_user_footprint_col_habit_reminder_sends_user_id' => 'Recordatorios de hábitos enviados a ellos',
    'system_user_footprint_col_habit_reward_entries_user_id' => 'Su libro de recompensas de hábitos',
    'system_user_footprint_col_habits_user_id' => 'Hábitos que siguen',
    'system_user_footprint_col_google_accounts_user_id' => 'Cuentas de Google que vincularon',
    'system_user_footprint_col_apple_grants_user_id' => 'Tokens de Iniciar sesión con Apple',
    'system_user_footprint_col_home_preferences_user_id' => 'Sus preferencias de inicio',
    'system_user_footprint_col_home_space_cards_user_id' => 'Espacios en su inicio',
    'system_user_footprint_col_labels_created_by' => 'Etiquetas que crearon',
    'system_user_footprint_col_mail_messages_user_id' => 'Correos que enviaron al buzón',
    'system_user_footprint_col_mail_tokens_user_id' => 'Su dirección para crear tareas por correo',
    'system_user_footprint_col_mine_label_task_user_id' => 'Sus etiquetas en Mis tareas',
    'system_user_footprint_col_mine_links_user_id' => 'Su orden en Mis tareas',
    'system_user_footprint_col_mine_flags_user_id' => 'Sus tareas fijadas y pospuestas',
    'system_user_footprint_col_note_folders_created_by' => 'Carpetas de notas que crearon',
    'system_user_footprint_col_notes_created_by' => 'Notas que escribieron',
    'system_user_footprint_col_notes_updated_by' => 'Notas que editaron por última vez',
    'system_user_footprint_col_preferences_user_id' => 'Sus preferencias',
    'system_user_footprint_col_published_notes_user_id' => 'Notas que publicaron',
    'system_user_footprint_col_published_spaces_user_id' => 'Espacios que publicaron',
    'system_user_footprint_col_push_devices_user_id' => 'Dispositivos donde reciben avisos',
    'system_user_footprint_col_recurrences_created_by' => 'Repeticiones que configuraron',
    'system_user_footprint_col_saved_views_user_id' => 'Sus vistas guardadas',
    'system_user_footprint_col_saved_views_created_by' => 'Vistas que crearon',
    'system_user_footprint_col_sections_created_by' => 'Secciones que crearon',
    'system_user_footprint_col_sections_updated_by' => 'Secciones que editaron por última vez',
    'system_user_footprint_col_sessions_user_id' => 'Sus sesiones abiertas',
    'system_user_footprint_col_space_links_linked_by' => 'Tareas que pusieron en un espacio',
    'system_user_footprint_col_space_members_user_id' => 'Espacios en los que están',
    'system_user_footprint_col_space_members_created_by' => 'Personas que añadieron a un espacio',
    'system_user_footprint_col_space_pins_user_id' => 'Espacios que fijaron',
    'system_user_footprint_col_space_tabs_updated_by' => 'Pestañas de espacio que ordenaron',
    'system_user_footprint_col_space_teams_created_by' => 'Equipos que pusieron en un espacio',
    'system_user_footprint_col_space_templates_created_by' => 'Plantillas de espacio que guardaron',
    'system_user_footprint_col_space_templates_updated_by' => 'Plantillas de espacio que editaron por última vez',
    'system_user_footprint_col_spaces_created_by' => 'Espacios que crearon',
    'system_user_footprint_col_spaces_deleted_by' => 'Espacios que enviaron a la papelera',
    'system_user_footprint_col_spaces_demo_user_id' => 'Su espacio de demostración',
    'system_user_footprint_col_spaces_owner_user_id' => 'Espacios de los que son dueños',
    'system_user_footprint_col_spaces_personal_user_id' => 'Su espacio personal',
    'system_user_footprint_col_spaces_updated_by' => 'Espacios que editaron por última vez',
    'system_user_footprint_col_subscription_events_user_id' => 'Eventos de calendarios a los que se suscribieron',
    'system_user_footprint_col_tasks_assigned_to' => 'Tareas asignadas a ellos',
    'system_user_footprint_col_tasks_completed_by' => 'Tareas que completaron',
    'system_user_footprint_col_tasks_created_by' => 'Tareas que crearon',
    'system_user_footprint_col_tasks_deleted_by' => 'Tareas que enviaron a la papelera',
    'system_user_footprint_col_notes_deleted_by' => 'Notas que enviaron a la papelera',
    'system_user_footprint_col_note_versions_written_by' => 'Versiones de notas que escribieron',
    'system_user_footprint_col_note_templates_created_by' => 'Plantillas de nota que guardaron',
    'system_user_footprint_col_note_templates_updated_by' => 'Plantillas de nota que editaron por última vez',
    'template_cannot_manage' => 'Solo quien creó la plantilla o un administrador del espacio de trabajo puede cambiarla.',
    'note_templates_too_many' => 'Un espacio de trabajo puede guardar :count plantillas de nota.',
    'system_user_footprint_col_tasks_updated_by' => 'Tareas que editaron por última vez',
    'system_user_footprint_col_teams_created_by' => 'Equipos que crearon',
    'system_user_footprint_col_tenants_personal_for_user_id' => 'Su área de trabajo personal',
    'system_user_footprint_col_time_block_recurrences_user_id' => 'Sus franjas que se repiten',
    'system_user_footprint_col_time_blocks_user_id' => 'Sus franjas',
    'system_user_footprint_col_time_entries_created_by' => 'Registros de tiempo que anotaron',
    'system_user_footprint_col_time_entries_deleted_by' => 'Registros de tiempo que enviaron a la papelera',
    'system_user_footprint_col_time_entries_updated_by' => 'Registros de tiempo que editaron por última vez',
    'system_user_footprint_col_time_runs_user_id' => 'Sus sesiones de enfoque',
    'system_user_footprint_col_view_preferences_user_id' => 'Sus preferencias de vista',
    'system_user_footprint_col_view_states_user_id' => 'Cómo tenían configurada una vista',
    'system_user_footprint_col_week_closes_user_id' => 'Semanas que cerraron',
    'system_user_footprint_col_week_intentions_user_id' => 'Sus intenciones de la semana',
    'system_user_footprint_col_tenant_users_user_id' => 'Las áreas de trabajo a las que pertenecen',
    'system_user_footprint_col_invitations_created_by' => 'Invitaciones que enviaron',
    'system_user_footprint_col_invitations_accepted_by' => 'Invitaciones que aceptaron',
    'system_user_footprint_col_users_id' => 'La cuenta en sí',
    'system_user_footprint_col_ai_usage_user_id' => 'Gasto de IA que generaron',
    'system_user_footprint_col_time_entries_user_id' => 'Horas que registraron',
    'system_user_footprint_col_system_audit_actor_user_id' => 'Entradas de auditoría de lo que hicieron',
    'system_user_footprint_col_system_audit_subject_user_id' => 'Entradas de auditoría sobre ellos',
    'system_user_footprint_col_bug_reports_reporter_user_id' => 'Informes de fallo que enviaron',
    'system_user_footprint_col_bug_reports_resolved_by_user_id' => 'Informes de fallo que resolvieron',
    'system_user_footprint_col_tenant_users_suspended_by' => 'Personas que suspendieron',
    'system_user_verbs' => 'Qué se puede hacer aquí',
    'system_workspace_back' => 'Todos los espacios de trabajo',
    'system_workspace_see_usage' => 'Ver qué contiene',
    'system_workspace_facts' => 'El espacio de trabajo',
    'system_workspace_owner' => 'Espacio personal de',
    'system_workspace_max_teams' => 'Equipos permitidos',
    'system_workspace_max_admins' => 'Administradores permitidos',
    'system_workspace_due' => 'Se cierra el',
    'system_workspace_due_chip' => 'En cierre',
    'system_workspace_people' => 'Quién está dentro',
    'system_workspace_nobody' => 'No hay nadie dentro. Tampoco nadie puede cerrarlo: todas las rutas que lo harían piden ser su administrador.',
    'system_workspace_teams' => 'Equipos',
    'system_workspace_no_teams' => 'Sin equipos. Nadie de dentro puede llegar a un espacio por esa vía.',
    'system_workspace_work' => 'Qué contiene',
    'system_workspace_ai_month' => 'IA este mes',
    'system_workspace_ai_all_time' => 'IA desde siempre',
    'system_workspace_ai_calls' => 'Llamadas de IA este mes',
    'system_workspace_count_spaces' => 'Espacios',
    'system_workspace_count_spaces_binned' => 'Espacios en la papelera',
    'system_workspace_count_tasks' => 'Tareas',
    'system_workspace_count_tasks_binned' => 'Tareas en la papelera',
    'system_workspace_count_tasks_open' => 'Tareas aún abiertas',
    'system_workspace_count_notes' => 'Notas',
    'system_workspace_count_notes_binned' => 'Notas en la papelera',
    'system_workspace_count_attachments' => 'Archivos',
    'system_workspace_count_files_bytes' => 'Lo que pesan los archivos',
    'system_workspace_count_time_entries' => 'Horas registradas',
    'system_workspace_count_time_entries_binned' => 'Horas en la papelera',
    'system_workspace_count_labels' => 'Etiquetas',
    'system_jobs_late_count' => '{0} nada con retraso|{1} una tarea con retraso|[2,*] :count tareas con retraso',
    'system_jobs_failed_count' => '{0} ningún trabajo fallido|{1} un trabajo fallido|[2,*] :count trabajos fallidos',
    'system_jobs_queue' => 'La cola',
    'system_jobs_pending' => 'En espera',
    'system_jobs_reserved' => 'En curso',
    'system_jobs_delayed' => 'Todavía no toca',
    'system_jobs_oldest' => 'Trabajo en espera más antiguo',
    'system_jobs_queue_empty' => 'Nada en espera',
    'system_jobs_queue_quiet' => 'La cola está vacía, lo que no dice nada sobre si hay un worker en marcha.',
    'system_jobs_stale' => 'Hay trabajo esperando desde hace más de :minutes minutos. Normalmente significa que no hay ningún worker en marcha.',
    'system_jobs_age_not_tracked' => 'No se registra con este driver',
    'system_jobs_age_not_tracked_hint' => 'Este driver de cola no registra cuándo llegó un trabajo en espera, así que una cola creciente aquí no pondría esta página en rojo hasta que algo se retrase de verdad.',
    'system_jobs_batches' => 'Lotes: :running todavía en curso, :failed con fallos dentro.',
    'system_jobs_push' => 'Transporte de notificaciones',
    'system_jobs_push_apns' => 'Apple (APNs)',
    'system_jobs_push_fcm' => 'Android (FCM)',
    'system_jobs_push_sending' => 'Enviando',
    'system_jobs_push_logging' => 'Solo registro',
    'system_jobs_push_devices' => '{0} ningún dispositivo|{1} :count dispositivo|[2,*] :count dispositivos',
    'system_jobs_push_unreachable' => '{1} :count dispositivo registrado no se puede alcanzar: su plataforma no tiene credenciales configuradas, así que las notificaciones se escriben en el registro y se informan como enviadas.|[2,*] :count dispositivos registrados no se pueden alcanzar: su plataforma no tiene credenciales configuradas, así que las notificaciones se escriben en el registro y se informan como enviadas.',
    'system_jobs_push_none' => 'No hay credenciales de notificaciones configuradas, así que cada notificación se escribe en el registro y se informa como enviada. Todavía no se ha vinculado ningún dispositivo, así que nadie está perdiendo ninguna.',
    'system_jobs_ssr' => 'Renderización en servidor',
    'system_jobs_ssr_renderer' => 'Proceso de renderización',
    'system_jobs_ssr_bundle' => 'Paquete del servidor',
    'system_jobs_ssr_answering' => 'Respondiendo',
    'system_jobs_ssr_silent' => 'Sin responder',
    'system_jobs_ssr_off' => 'Apagado',
    'system_jobs_ssr_unasked' => 'No preguntado',
    'system_jobs_ssr_bundle_built' => 'Construido',
    'system_jobs_ssr_bundle_missing' => 'Faltante',
    'system_jobs_ssr_disabled' => 'La renderización en servidor está desactivada aquí. Donde el programa inertia-ssr existe y no es una configuración: el programa no puede iniciarse, el supervisor lo marca como FATAL y las páginas de inicio de sesión se dibujan únicamente por el navegador.',
    'system_jobs_ssr_no_bundle' => 'No hay paquete del servidor en el disco, así que nada se pide ni siquiera para renderizar y no se registra ningún error. El gancho de implementación construye uno; hasta que lo haga, las páginas de inicio de sesión pintan un marco en blanco antes de que el navegador lo llene.',
    'system_jobs_ssr_down' => 'Nada responde en el puerto de renderización. El inicio de sesión sigue funcionando — el navegador dibuja las páginas — pero cada una está en blanco hasta que lo hace, y nada más en este cuadro reporta que el proceso haya desaparecido.',
    'system_jobs_ssr_unasked_hint' => 'La puerta de enlace configurada no puede ser consultada si está en buen estado, así que esta tarjeta reporta lo que hay en el disco y nada más.',
    'system_jobs_schedule' => 'Comandos programados',
    'system_jobs_schedule_note' => 'Lo que el programador tiene registrado y cuándo terminó cada uno por última vez. Una tarea cuenta como retrasada :minutes minutos después de tocarle.',
    'system_jobs_col_task' => 'Tarea',
    'system_jobs_col_when' => 'Cuándo',
    'system_jobs_col_last' => 'Última vez que terminó',
    'system_jobs_col_outcome' => 'Cómo fue',
    'system_jobs_col_took' => 'Duró',
    'system_jobs_col_runs' => 'Ejecuciones',
    'system_jobs_never' => 'Nunca ejecutada',
    'system_jobs_late' => 'Con retraso',
    'system_jobs_outcome_ok' => 'Bien',
    'system_jobs_outcome_failed' => 'Lanzó un error',
    'system_jobs_outcome_skipped' => 'Omitida: la anterior seguía en marcha',
    'system_jobs_failing_since' => '{1} falló una vez|[2,*] falló :count veces seguidas',
    'system_jobs_no_tasks' => 'No hay nada programado.',
    'system_jobs_failed' => 'Trabajos que la cola ha abandonado',
    'system_jobs_col_job' => 'Trabajo',
    'system_jobs_col_queue' => 'Cola',
    'system_jobs_col_failed_at' => 'Falló',
    'system_jobs_col_why' => 'Por qué',
    'system_jobs_retry' => 'Volver a encolarlo',
    'system_jobs_forget' => 'Olvidarlo',
    'system_jobs_forget_body' => ':job desaparece, y con él el único registro de que se intentó ese trabajo.',
    'system_jobs_forget_note' => 'No hay vuelta atrás. Si existe alguna posibilidad de que aún deba ejecutarse, vuelve a encolarlo.',
    'system_jobs_no_failures' => 'No ha fallado nada.',
    'system_jobs_gone' => 'Ese trabajo ya no está. Puede que alguien se haya ocupado de él.',
    'system_jobs_retried' => ':job vuelve a estar en la cola.',
    'system_jobs_forgotten' => ':job ha desaparecido.',
    'system_audit_action_job_retry' => 'Volvió a encolar un trabajo fallido',
    'system_audit_action_job_forget' => 'Olvidó un trabajo fallido',
    'system_users' => 'Usuarios',
    'system_users_search' => 'Nombre, dirección, usuario o id',
    'system_users_count' => '{0} todavía nadie|{1} una cuenta|[2,*] :count cuentas',
    'system_users_none' => 'Ninguna cuenta coincide.',
    'system_users_col_email' => 'Dirección',
    'system_users_col_created' => 'Creada',
    'system_users_col_last_login' => 'Último acceso',
    'system_users_col_tier' => 'Plan',
    'system_users_col_state' => 'Acceso',
    'system_user_last_login_never' => 'Nunca',
    'system_user_tier_none' => 'Ninguno',
    'system_user_state_active' => 'Permitido',
    'system_user_state_suspended' => 'Suspendida',
    'system_user_suspend' => 'Suspender',
    'system_user_restore' => 'Volver a admitir',
    'system_user_suspended' => 'Ya no puede entrar, en ninguna parte del producto.',
    'system_user_restored' => 'Ya puede volver a entrar.',

    'system_user_recovery' => 'Devolverles el acceso',
    'system_user_recovery_note' => 'Para quien se ha quedado fuera de su propia cuenta. Cada una de estas acciones facilita el acceso, así que cada una queda en el registro y se avisa al titular por correo.',
    'system_user_recovery_none' => 'En tu propia cuenta no. Usa los ajustes de tu perfil, que te piden demostrar quién eres antes.',
    'system_user_password_reset' => 'Enviar un enlace de restablecimiento',
    'system_user_password_reset_body' => 'Envía a :email un enlace para poner una contraseña nueva. Hasta que lo abran no cambia nada, y al abrirlo solo cambia la contraseña.',
    'system_user_password_reset_note' => 'El enlace dura :minutes minutos y sirve una sola vez. No cierra ninguna sesión: si puede haber otra persona dentro de esta cuenta, cierra también todas las sesiones. Envíalo solo a alguien que estés seguro de que es el titular de la cuenta.',
    'system_user_password_reset_too_many' => 'Son muchos enlaces de restablecimiento en una hora. Espera :minutes minutos o pide a otro superadmin que envíe el siguiente.',
    'system_user_password_reset_sent' => 'El enlace de restablecimiento va camino de :email.',
    'system_user_password_reset_inactive' => 'Esta cuenta está suspendida, así que una contraseña nueva no abriría nada. Deja que vuelvan a entrar primero.',
    'system_user_password_reset_throttled' => 'Hace un momento salió un enlace para esta cuenta. Espera un minuto y envía otro.',
    'system_user_password_reset_failed' => 'No se ha podido enviar el enlace, así que no ha salido nada. Revisa los ajustes del buzón e inténtalo de nuevo.',
    'system_user_2fa_clear' => 'Borrar el segundo factor',
    'system_user_2fa_clear_body' => 'Quita la aplicación de autenticación de :name, los códigos de recuperación que le queden y los navegadores que había marcado como de confianza. La próxima vez que entre se le pedirá configurar uno nuevo.',
    'system_user_2fa_clear_note' => 'Solo cuando tengas claro que son quienes dicen ser. Hasta que configuren otro, entran solo con la contraseña.',
    'system_user_2fa_cleared' => 'Su segundo factor ya no está. Entran solo con la contraseña hasta que configuren otro.',
    'system_user_2fa_nothing' => 'No tienen ningún segundo factor que borrar.',
    'system_user_passkeys_clear' => 'Quitar todas las passkeys',
    'system_user_passkeys_clear_body' => 'Quita todas las passkeys que :name haya registrado. Los dispositivos con los que entraba con huella o cara dejan de funcionar y vuelven a la contraseña.',
    'system_user_passkeys_cleared' => 'Sus passkeys ya no están.',
    'system_user_passkeys_nothing' => 'No tienen passkeys que quitar.',
    'system_user_sessions_revoke' => 'Cerrar todas las sesiones',
    'system_user_sessions_revoke_body' => 'Cierra la sesión de :name en todos los navegadores, en todas partes. Vuelven a entrar con lo que ya tienen; nada de la cuenta cambia.',
    'system_user_sessions_revoked' => 'Se han cerrado todas las sesiones.',
    'system_user_sessions_nothing' => 'No tienen sesiones que cerrar.',
    'system_user_superadmin_grant' => 'Hacer superadmin',
    'system_user_superadmin_grant_body' => ':name podrá ver todos los espacios de trabajo del producto, suspender a cualquiera y borrar cualquier cuenta. No hay una versión reducida de esto.',
    'system_user_superadmin_grant_confirm' => 'Escribe :email para confirmar',
    'system_user_superadmin_revoke' => 'Quitar el superadmin',
    'system_user_superadmin_revoke_body' => ':name pierde esta sección por completo. Todo lo demás de la cuenta sigue igual.',
    'system_user_superadmin_granted' => 'Ya es superadmin.',
    'system_user_superadmin_revoked' => 'Ya no es superadmin.',
    'system_user_superadmin_last' => 'Al último superadmin no se le puede quitar: el producto se quedaría sin nadie para nombrar a otro.',
    'system_user_recovery_unknown' => 'Esto no es algo que esta página pueda hacer.',
    'system_recovery_mail_subject' => 'Se ha cambiado el acceso a tu cuenta de :app',
    'system_recovery_mail_greeting' => 'Hola:',
    'system_recovery_mail_2fa' => 'Alguien de :app ha borrado el segundo factor de tu cuenta, a petición tuya o como respuesta a una consulta de soporte. Tu aplicación de autenticación, tus códigos de recuperación y tus navegadores de confianza ya no funcionan.',
    'system_recovery_mail_passkeys' => 'Alguien de :app ha quitado las passkeys de tu cuenta, a petición tuya o como respuesta a una consulta de soporte. Los dispositivos con los que entrabas con huella o cara ya no funcionan.',
    'system_recovery_mail_sessions' => 'Alguien de :app ha cerrado la sesión de tu cuenta en todas partes, a petición tuya o como respuesta a una consulta de soporte. Solo hace falta volver a entrar.',
    'system_recovery_mail_warn' => 'Si no has pedido este cambio, responde a este mensaje ahora mismo y cambia tu contraseña.',
    'system_user_delete' => 'Eliminar cuenta',
    'system_user_delete_body' => 'Todo lo que ha hecho :name desaparece, en todas las áreas de trabajo en las que está. No se puede deshacer y no hay plazo de gracia.',
    'system_user_delete_note' => 'El trabajo que solo firmó — una tarea que completó, un comentario que escribió — se queda, sin su nombre.',
    'system_user_delete_confirm' => 'Escribe :email para confirmar',
    'system_user_delete_mismatch' => 'Esa no es su dirección. No se ha eliminado nada.',
    'system_user_deleted' => 'Esa cuenta ha desaparecido, en todas las áreas de trabajo en las que estaba.',
    'system_user_not_yourself' => 'Tu cuenta no. Pídeselo a otro superadmin.',
    'system_user_unknown' => 'Ninguna cuenta tiene ese id.',
    'system_user_deleted_with_workspaces' => '{1} Esa cuenta ya no está, y con ella se fue un área de trabajo de la que era el único miembro.|[2,*] Esa cuenta ya no está, y con ella se fueron :count áreas de trabajo de las que era el único miembro.',
    'system_user_last_admin' => 'Es el único administrador de :names. Haz administrador a otra persona allí primero.',
    'usage_product_heading' => 'Todo el producto',
    'usage_product_workspaces' => 'Áreas de trabajo',
    'usage_product_people' => 'Personas',
    'usage_product_spaces' => 'Espacios',
    'usage_product_tasks' => 'Tareas',
    'usage_product_tasks_open' => 'Tareas abiertas',
    'usage_product_files' => 'Archivos',
    'usage_product_disk' => 'En disco',
    'usage_product_biggest' => 'Las :count áreas de trabajo con más carga',
    'usage_total_spaces' => 'Espacios',
    'usage_total_spaces_private' => 'Privados',
    'usage_total_spaces_team' => 'De equipo',
    'usage_total_spaces_module' => 'Abiertos a todos',
    'usage_total_spaces_personal' => 'Personales',
    'usage_total_spaces_archived' => 'Archivados',
    'usage_total_teams' => 'Equipos',
    'usage_total_teams_archived' => 'Equipos archivados',
    'usage_total_tasks' => 'Tareas',
    'usage_total_tasks_open' => 'Abiertas',
    'usage_total_tasks_completed' => 'Completadas',
    'usage_total_tasks_overdue' => 'Vencidas',
    'usage_total_tasks_unassigned' => 'Abiertas, sin asignar',
    'usage_total_comments' => 'Comentarios',
    'usage_total_notes' => 'Notas',
    'usage_total_files' => 'Archivos',
    'usage_total_files_size' => 'Espacio en disco',
    'usage_total_files_unattributed' => 'Archivos que ya no tienen autor',
    'usage_total_files_unattributed_size' => 'Peso del que ya no responde nadie',
    'usage_total_people_module' => 'Tienen acceso',
    'usage_total_people_active' => 'Lo han usado',
    'usage_members_note' => 'Las columnas de espacios cuentan los espacios privados y de equipo en los que la persona figura, directamente o a través de un equipo. Un espacio abierto a todos los del área de trabajo no es de nadie en particular y solo se cuenta arriba.',
    'usage_col_person' => 'Persona',
    'usage_col_spaces_created' => 'Creados',
    'usage_col_spaces_member' => 'Figura en',
    'usage_col_spaces_via_teams' => 'Por equipo',
    'usage_col_spaces_reachable' => 'Miembro de',
    'usage_col_tasks_created' => 'Tareas creadas',
    'usage_col_tasks_assigned_open' => 'Asignadas, abiertas',
    'usage_col_tasks_assigned_overdue' => 'Vencidas',
    'usage_col_tasks_completed' => 'Completadas',
    'usage_col_comments' => 'Comentarios',
    'usage_col_notes' => 'Notas',
    'usage_col_files' => 'Archivos',
    'usage_col_files_bytes' => 'Peso de los archivos',
    'usage_heaviest_heading' => 'Los diez más pesados',
    'usage_heaviest_note' => 'El nombre está solo para poder encontrarlos, y es todo lo que hay. No se dice en qué espacio o tarea están, y desde aquí no se abre nada.',
    'usage_heaviest_col_file' => 'Archivo',
    'usage_heaviest_col_size' => 'Tamaño',
    'usage_heaviest_col_uploader' => 'Subido por',
    'usage_heaviest_col_when' => 'Subido el',
    'usage_heaviest_empty' => 'Todavía no se ha adjuntado nada en ningún sitio.',
    'usage_heaviest_no_date' => 'No registrada',
    'usage_col_last_active' => 'Última actividad',
    'usage_owns' => ':count en propiedad',
    'usage_never' => 'Nunca',
    'usage_no_grant' => 'ya no tiene acceso',
    'usage_deactivated' => 'desactivado',
    'usage_superadmin' => 'superadmin',
    'usage_empty' => 'Todavía nadie tiene acceso y no se ha creado nada.',
    'usage_sort_by' => 'Ordenar por :column',

    // Ajustes de notificaciones — propios de cada administrador.
    'notifications' => 'Notificaciones',
    'notify_yours_alone' => 'Solo tuyos — nadie más los ve ni los cambia',
    'notify_events' => 'Qué te llega',
    'notify_events_hint' => 'Solo se te avisa de lo que ocurre en espacios que ya puedes leer. Estos interruptores deciden cómo te enteras, no si tienes derecho a ello. El correo empieza activado para cada evento: desactiva lo que no quieras.',
    'notify_event' => 'Evento',
    'notify_channel_internal' => 'En la aplicación',
    'notify_channel_email' => 'Correo',
    'notify_channel_push' => 'En el teléfono',
    'notify_event_assigned' => 'Se te asigna una tarea',
    'notify_event_mentioned' => 'Alguien te menciona en un comentario',
    'notify_event_note_mentioned' => 'Alguien te menciona en una nota',
    'notify_event_commented' => 'Alguien comenta una tarea que sigues',
    'notify_event_completed' => 'Se completa una tarea que sigues',
    'notify_event_unblocked' => 'Una tarea tuya ya no espera nada',
    'notify_event_added_to_task' => 'Alguien te añade a una tarea',
    'notify_event_added_to_space' => 'Te añaden a un espacio',
    'notify_event_reminder' => 'Salta un recordatorio de una tarea tuya',
    // ── Agrupación: tampoco SI, sino JUNTAS.
    'notify_batched' => 'Juntas',
    'notify_batched_hint' => 'Marcado, ese evento espera y llega con los demás en un solo correo, a en punto. Solo afecta al ritmo de tu bandeja: la campana se escribe al momento igualmente.',
    'notify_batched_never' => 'Los recordatorios llegan siempre solos, a la hora que pusiste.',
    'notify_batch_subject' => ':count novedades en tus tareas',
    'notify_batch_intro' => '{1} Ha pasado una cosa mientras no estabas.|[2,*] Han pasado :count cosas mientras no estabas.',
    'notify_batch_more' => 'Y quedan :count más esperando. Llegan en la próxima hora.',

    // ── Horas de silencio: no SI se te avisa, solo CUÁNDO.
    'notify_quiet' => 'Horas de silencio',
    'notify_quiet_hint' => 'La tabla de arriba dice si se te avisa. Esto dice cuándo: una franja al día en la que no sale nada hacia tu correo.',
    'notify_quiet_label' => 'Retener el correo durante estas horas',
    'notify_quiet_from' => 'Desde',
    'notify_quiet_to' => 'Hasta',
    'notify_quiet_held' => 'No se descarta nada. Todo lo que habría llegado dentro de la franja se envía en cuanto termina, así que una tarde libre no te cuesta ninguna novedad.',
    'notify_quiet_reminder' => 'Los recordatorios son la excepción y siempre llegan a su hora. Un recordatorio lo pusiste tú, para una hora que elegiste.',
    'notify_quiet_refused' => 'Todo lo demás se guardó. Las horas de silencio no: las dos horas tienen que ser distintas.',

    // ── Actualizaciones en vivo retenidas: el trabajo de otros, en espera.
    'notify_live' => 'Actualizaciones en pantalla',
    'notify_live_hint' => 'Cuando alguien cambia algo en un espacio que estás mirando, la página se redibuja sola en ese momento.',
    'notify_live_label' => 'Que decida yo cuándo se redibuja la pantalla',
    'notify_live_held' => 'No se pierde nada. Los cambios se acumulan y aparece un aviso discreto al pie de la página; el espacio se redibuja cuando lo pulsas.',
    'notify_live_drawer' => 'Una tarea que tengas abierta sigue actualizándose sola: esa la elegiste tú.',

    // ── Apariencia: tres quejas separables — demasiado apretado, demasiado
    //    brillante, demasiado movimiento.
    'appearance' => 'Apariencia',
    'appearance_dateline' => 'Cómo se ven tus pantallas: solo tuyo',
    'appearance_accent' => 'Color principal',
    'appearance_accent_hint' => 'El color de los botones, los enlaces y el elemento en el que estás. Nada más cambia de color. Elegir el predeterminado lo restaura.',
    'appearance_accent_default' => 'Predeterminado',
    'appearance_accent_indigo' => 'Índigo',
    'appearance_accent_blue' => 'Azul',
    'appearance_accent_teal' => 'Verde azulado',
    'appearance_accent_green' => 'Verde',
    'appearance_accent_amber' => 'Ámbar',
    'appearance_accent_red' => 'Rojo',
    'appearance_accent_pink' => 'Rosa',
    'appearance_accent_slate' => 'Pizarra',
    'appearance_accent_invalid' => 'Elige uno de los colores propuestos.',
    'appearance_theme' => 'Tema',
    'appearance_theme_hint' => 'La paleta con la que se dibuja :app. «Sistema» sigue a tu dispositivo, así que se oscurece cuando lo hace él.',
    'appearance_theme_system' => 'Sistema',
    'appearance_theme_light' => 'Claro',
    'appearance_theme_dark' => 'Oscuro',
    'appearance_theme_invalid' => 'Elige el tema del sistema, el claro o el oscuro.',
    'appearance_black_label' => 'Negro puro en el tema oscuro',
    'appearance_black_hint' => 'Para pantallas OLED: los fondos se vuelven completamente negros cuando el tema oscuro está activo. No tiene efecto con el tema claro.',
    'appearance_density' => 'Densidad',
    'appearance_density_hint' => 'Cuánto espacio ocupa una fila. El texto mantiene su tamaño en ambos casos.',
    'appearance_density_comfortable' => 'Cómoda',
    'appearance_density_compact' => 'Compacta',
    'appearance_colour' => 'Color',
    'appearance_mute_label' => 'Dibujar en gris los colores de espacios y etiquetas',
    'appearance_mute_hint' => 'Un muro de fichas de colores es una pantalla brillante por diseño. Esto les quita la saturación.',
    'appearance_mute_kept' => 'Los iconos se quedan, así que sigues distinguiendo un espacio de otro. Los selectores de color también: una fila de círculos grises no serviría de nada.',
    'appearance_contrast_label' => 'Aumentar el contraste',
    'appearance_contrast_hint' => 'El texto secundario y los bordes se dibujan más marcados, para leerse mejor de un vistazo. Si tu ordenador ya está configurado para aumentar el contraste, eso sigue funcionando de todas formas.',
    'appearance_contrast_hint_device' => 'El texto secundario y los bordes se dibujan más marcados, para leerse mejor de un vistazo. Si tu teléfono ya está configurado para aumentar el contraste, eso sigue funcionando de todas formas.',
    'appearance_text_size' => 'Tamaño del texto',
    'appearance_text_size_hint' => 'Cuán grandes son las palabras. La densidad (arriba) cambia el espacio entre filas; esto cambia las letras mismas.',
    'appearance_text_size_small' => 'Pequeño',
    'appearance_text_size_default' => 'Predeterminado',
    'appearance_text_size_large' => 'Grande',
    'appearance_text_size_larger' => 'Más grande',
    'appearance_text_size_invalid' => 'Elige uno de los tamaños de texto disponibles.',
    'appearance_postit' => 'Notas adhesivas',
    'appearance_postit_hint' => 'Se aplica a cada nota que no tiene su propio color, incluidas las ya existentes. Es solo para ti: nadie más que lea la misma nota la ve en este color.',
    'appearance_postit_invalid' => 'Elige uno de los colores de nota disponibles.',
    'appearance_motion' => 'Movimiento',
    'appearance_motion_label' => 'Que nada se deslice ni se desvanezca',
    'appearance_motion_hint' => 'Todo sigue ocurriendo; ocurre de golpe en vez de a lo largo de un instante. Los indicadores de carga siguen girando, porque uno congelado parece una página colgada.',
    'appearance_motion_os' => 'Si tu ordenador ya está configurado para reducir el movimiento, eso sigue funcionando esté esto activado o no.',
    'appearance_motion_os_device' => 'Si tu teléfono ya está configurado para reducir el movimiento, eso sigue funcionando de todas formas.',
    'appearance_app_icon' => 'Icono de la app',
    'appearance_app_icon_hint' => 'Qué icono aparece en tu pantalla de inicio. El iPhone confirma el cambio por su cuenta; en Android, el nuevo icono aparece en cuanto sales de la app.',
    'appearance_app_icon_default' => 'Predeterminado',
    'appearance_app_icon_mono' => 'Monocromo',
    'appearance_chosen_note' => 'Estos ajustes son tuyos. Aquí no hay nada predefinido por nadie más.',
    'appearance_default_note' => 'Nunca has cambiado esto, así que :app se dibuja como siempre.',
    'appearance_save' => 'Guardar apariencia',
    'appearance_reset_button' => 'Dejarlo como estaba',
    'appearance_saved' => 'Apariencia guardada',
    'appearance_reset' => 'De vuelta al aspecto de siempre',
    'appearance_failed' => 'No se pudieron guardar tus ajustes de apariencia',
    'appearance_density_invalid' => 'Elige la disposición cómoda o la compacta.',
    'appearance_switch_invalid' => 'Ese interruptor está activado o desactivado.',

    // ── Límites de trabajo en curso: una nota que la columna guarda sobre sí misma.
    'wip_within' => ':count de :limit que esta columna quiere tener a la vez.',
    'wip_over' => 'Aquí hay :count, frente a los :limit que esta columna quiere tener a la vez. No se impide nada; terminar una suele costar menos que empezar otra.',
    'wip_invalid' => 'Un límite tiene que ser un número entero entre 1 y :max, o ninguno.',
    'notify_digest' => 'Resumen diario',
    'notify_digest_hint' => 'Un correo cada mañana con las tareas asignadas a ti vencidas o por vencer.',
    'notify_digest_label' => 'Enviarme el resumen diario',
    'notify_saved' => 'Se han guardado tus ajustes de notificaciones.',
    'notify_subject' => ':event: :title',
    'notify_email_by' => 'Por :name',
    'notify_email_open' => 'Abrir la tarea',
    'notify_email_footer' => 'Recibes este correo porque :app te avisa de tu trabajo de forma predeterminada.',
    'notify_email_manage' => 'Elige qué notificaciones recibes de :app en Ajustes › Notificaciones.',
    'email_link_fallback' => 'Si el botón no funciona, copia esta dirección en tu navegador:',

    'mark_complete' => 'Marcar completada',
    'mark_incomplete' => 'Marcar pendiente',

    // Acciones masivas: una acción, muchas tareas.
    'bulk_actions' => 'Acciones sobre las tareas seleccionadas',
    'bulk_selected' => 'seleccionadas',
    'bulk_clear' => 'Quitar la selección',
    'select_task' => 'Seleccionar esta tarea',
    'bulk_select' => 'Selección múltiple',
    'bulk_select_all' => 'Seleccionar todas',
    'reopen' => 'Reabrir',

    'filter' => 'Filtro',
    'any_assignee' => 'Cualquiera',
    'assigned_to_me' => 'Asignadas a mí',
    'any_priority' => 'Cualquier prioridad',
    'any_label' => 'Cualquier etiqueta',
    'unlabelled' => 'Sin etiqueta',
    'add_label' => 'Añadir una etiqueta…',
    'add_label_short' => 'Añadir etiqueta',
    'search' => 'Buscar',
    'search_placeholder' => 'Buscar espacios, tareas, notas y archivos…',
    'search_prompt' => 'Buscar espacios, tareas, notas y archivos…',
    'search_advanced' => 'Búsqueda avanzada',
    'search_advanced_hint' => 'Filtra por espacio, responsable, prioridad, fechas y más',
    'search_clear' => 'Vaciar la búsqueda',
    // ── Los filtros en forma de píldora de la búsqueda rápida.
    'search_filters' => 'Acota la búsqueda',
    'search_kind_tasks' => 'Tareas',
    'search_kind_notes' => 'Notas',
    'search_kind_files' => 'Archivos',
    'search_kind_off_person' => 'Una nota y un archivo no tienen responsable: quita la persona para buscarlos',
    'search_pick_me' => 'Yo',
    'search_pick_unassigned' => 'Nadie',
    'search_pick_filter' => 'Escribe para acotar esta lista…',
    'search_pick_no_people' => 'Ningún colega entre quien elegir: los espacios que ves no tienen otros miembros.',
    'no_colleagues_in_space' => 'No hay compañeros disponibles en este espacio',
    'collaborators_need_space' => 'Agrega a un espacio primero para permitir agregar colaboradores',
    'search_pick_no_spaces' => 'Ningún espacio entre los que elegir.',
    'no_results' => 'Nada coincide con «:term».',
    'no_results_narrowed' => 'Nada coincide con «:term» con estos filtros.',
    // El último sitio donde mirar, cuando una búsqueda no encuentra nada.
    'no_results_trash' => 'Puede que se haya eliminado: busca en la papelera',
    'results_capped' => 'mostrando los primeros :limit',
    'result_count' => '{0} Ninguna tarea|{1} 1 tarea|[2,*] :count tareas',
    // Ordenación. ⚠️ 'sort_manual' no es una ordenación: es la disposición que
    // el equipo colocó arrastrando, por eso encabeza la lista y por eso
    // cualquier otra opción desactiva el arrastre.
    'sort' => 'Ordenar',
    'sort_manual' => 'Orden manual',
    'sort_due' => 'Fecha límite',
    'sort_priority' => 'Prioridad',
    'sort_assignee' => 'Asignado a',
    // ⚠️ La dirección se nombra POR ORDENACIÓN en vez de «ascendente» y
    // «descendente»: prioridad ascendente significa primero las urgentes,
    // porque para eso sirve, mientras que fecha ascendente significa primero
    // las próximas — la misma palabra con dos aritméticas opuestas. En la URL
    // sigue siendo asc/desc.
    'sort_dir_due_asc' => 'Primero las más próximas',
    'sort_dir_due_desc' => 'Primero las más lejanas',
    'sort_dir_priority_asc' => 'Primero las urgentes',
    'sort_dir_priority_desc' => 'Primero las bajas',
    'sort_dir_assignee_asc' => 'De la A a la Z',
    'sort_dir_assignee_desc' => 'De la Z a la A',
    // ── Los nueve filtros que llegaron con la caja de búsqueda promovida, y
    // los seis ordenamientos a su lado. El panel agrupa sus controles en
    // cuatro preguntas en vez de enumerar once: quién, qué, cuándo, dónde.
    'created_by' => 'Creado por',
    'any_creator' => 'Cualquiera',
    'created_by_me' => 'Creado por mí',
    'creator_unknown' => 'Nadie',
    'created_on' => 'Creado el',
    'modified_on' => 'Última modificación',
    'completed_on' => 'Completado el',
    'filter_due' => 'Fecha límite',
    'any_due' => 'Cualquier fecha límite',
    'any_time' => 'Siempre',
    'any_workspace' => 'Cualquier área de trabajo',
    'any_space' => 'Cualquier espacio',
    'custom_field' => 'Campo',
    'any_field' => 'Cualquier campo',
    'field_value' => 'Valor',
    'field_value_placeholder' => 'Su respuesta…',
    // ⚠️ LA CONDICIÓN ES UN CONTROL PROPIO porque dos de sus tres respuestas no
    // son valores que un campo pueda contener — preguntan si contiene alguno.
    // Estaban en la caja del valor como las palabras reservadas "set" y "none":
    // una respuesta que nadie podía encontrar, y un campo de texto en el que
    // nunca se habría podido buscar ninguna de las dos palabras.
    'field_condition' => 'Condición',
    'field_matches' => 'Coincide con',
    'field_any_answer' => 'Tiene respuesta',
    'field_no_answer' => 'Sin respuesta',
    'clear_search' => 'Borrar la búsqueda',
    // ⚠️ DÍAS MÓVILES, DICHOS EN VOZ ALTA. "Esta semana" tendría que decidir
    // en qué día empieza una semana — un ajuste que este módulo no lee, y que
    // haría que el mismo enlace significara dos pantallas distintas para dos
    // lectores. "Próximos 7 días" no decide nada.
    'window_overdue' => 'Atrasadas',
    'window_today' => 'Hoy',
    'window_next_week' => 'Próximos 7 días',
    'window_next_month' => 'Próximos 30 días',
    'window_last_week' => 'Últimos 7 días',
    'window_last_month' => 'Últimos 30 días',
    'window_dated' => 'Con fecha límite',
    'window_undated' => 'Sin fecha límite',
    'window_finished' => 'Completadas',
    'window_unfinished' => 'Sin completar',
    'sort_creator' => 'Creado por',
    'sort_label' => 'Etiqueta',
    'sort_created' => 'Creación',
    'sort_modified' => 'Última modificación',
    'sort_completed' => 'Finalización',
    'sort_space' => 'Espacio',
    'sort_workspace' => 'Área de trabajo',
    'sort_dir_creator_asc' => 'De la A a la Z',
    'sort_dir_creator_desc' => 'De la Z a la A',
    'sort_dir_label_asc' => 'De la A a la Z',
    'sort_dir_label_desc' => 'De la Z a la A',
    // ⚠️ PRIMERO LAS RECIENTES es la dirección natural de las tres marcas de
    // tiempo, la misma inversión que lleva la prioridad: "modificado hace
    // poco" es para lo que sirve este orden, y un orden cuyo valor por defecto
    // es el sentido inútil es uno que todos invierten antes de leerlo.
    'sort_dir_created_asc' => 'Primero las recientes',
    'sort_dir_created_desc' => 'Primero las antiguas',
    'sort_dir_modified_asc' => 'Primero las recientes',
    'sort_dir_modified_desc' => 'Primero las antiguas',
    'sort_dir_completed_asc' => 'Primero las recientes',
    'sort_dir_completed_desc' => 'Primero las antiguas',
    'sort_dir_space_asc' => 'De la A a la Z',
    'sort_dir_space_desc' => 'De la Z a la A',
    'sort_dir_workspace_asc' => 'De la A a la Z',
    'sort_dir_workspace_desc' => 'De la Z a la A',
    // ⚠️ UN CAMPO PROPIO DICE SU DIRECCIÓN SEGÚN EL TIPO, porque no hay una
    // sola frase que sea cierta sobre un número, una fecha y una casilla. El
    // selector lee el tipo de la definición — véase app.partials.sort-menu.
    'sort_dir_field_text_asc' => 'De la A a la Z',
    'sort_dir_field_text_desc' => 'De la Z a la A',
    'sort_dir_field_select_asc' => 'De la A a la Z',
    'sort_dir_field_select_desc' => 'De la Z a la A',
    'sort_dir_field_number_asc' => 'De menor a mayor',
    'sort_dir_field_number_desc' => 'De mayor a menor',
    'sort_dir_field_date_asc' => 'Primero las próximas',
    'sort_dir_field_date_desc' => 'Primero las lejanas',
    'sort_dir_field_checkbox_asc' => 'Primero las marcadas',
    'sort_dir_field_checkbox_desc' => 'Primero las no marcadas',
    // Lo que dice el botón cerrado: un control que no declara lo que guarda es
    // un control que miente.
    'sorts_count' => '{1} 1 orden|[2,*] :count órdenes',
    'filters_count' => '{1} 1 filtro|[2,*] :count filtros',
    'add_sort' => 'Añadir ordenación',
    'clear_sorts' => 'Quitar la ordenación',
    'remove_sort' => 'Quitar esta ordenación',
    'move_sort_up' => 'Subir',
    'move_sort_down' => 'Bajar',
    // ⚠️ El asa declara AMBAS formas, porque hace las dos: el puntero la
    // arrastra y las flechas la mueven un puesto.
    'reorder_sort' => 'Arrastra para reordenar, o usa las flechas',
    'sorted_no_drag' => 'Ordenado por :order, así que no se puede arrastrar nada. Quita la ordenación para reorganizar.',

    // Agrupación: bajo qué ENCABEZADO va cada fila, que es una pregunta
    // distinta del orden en que van las filas dentro de él.
    //
    // ⚠️ 'group_section' NO ES UNA AGRUPACIÓN. Es la organización del propio
    // espacio — filas de `task_sections`, que se renombran, se reordenan y
    // reciben tareas soltadas — y el resto de claves de aquí son grupos
    // derivados de las filas en pantalla. Por eso encabeza la lista y por eso
    // elegir cualquier otra desactiva el arrastre; 'grouped_no_drag' lo dice.
    'group' => 'Agrupar',
    'group_section' => 'Sección',
    'group_due' => 'Fecha límite',
    'group_assignee' => 'Responsable',
    'group_priority' => 'Prioridad',
    'group_creator' => 'Creado por',
    'group_created' => 'Fecha de creación',
    'group_modified' => 'Última modificación',
    'group_completed' => 'Fecha de finalización',
    'group_label' => 'Etiqueta',
    'group_space' => 'Espacio',
    'grouped_by' => 'Agrupado por :name',
    'clear_grouping' => 'Volver a las secciones',
    'grouped_no_drag' => 'Agrupado por :name, así que no se puede arrastrar nada. Agrupa por sección para reorganizar.',
    'group_yesterday' => 'Ayer',
    'group_older' => 'Anterior',
    'group_later' => 'Más adelante',
    'group_no_space' => 'Sin espacio',
    'priority_none' => 'Sin prioridad',

    'hide_completed' => 'Ocultar completadas',
    'completed_last' => 'Completadas al final',

    // ---- Los chips rápidos del panel de filtros: las cinco preguntas con
    // las que se llega, una pulsación cada una en vez de un select y Aplicar.
    'completion_status' => 'Estado de finalización',
    'quick_filters' => 'Filtros rápidos',
    'quick_incomplete' => 'Tareas pendientes',
    'quick_completed' => 'Tareas completadas',
    'quick_mine' => 'Solo las mías',
    'quick_on' => 'activo',
    'add_filter' => 'Añadir filtro',
    'remove_filter' => 'Quitar este filtro',
    'no_more_filters' => 'Todos los filtros ya están en el panel.',

    'sort_a_z' => 'De la A a la Z',

    'sort_z_a' => 'De la Z a la A',

    'sort_oldest' => 'De la más antigua a la más reciente',

    'sort_newest' => 'De la más reciente a la más antigua',
    'clear_filters' => 'Limpiar',
    'apply' => 'Aplicar',

    // Ajustes del espacio
    'add' => 'Añadir',
    'role' => 'Rol',
    'colour' => 'Color',
    'move_up' => 'Subir',
    'move_down' => 'Bajar',
    'sections_hint' => 'Las secciones son las columnas del board y los títulos de la lista: las mismas filas, dos vistas.',
    'no_sections' => 'Aún no hay secciones. Todo queda en Sin sección hasta que añadas una.',
    'toggle_done_section' => 'Completa las tareas que se sueltan aquí',
    'delete_section_hint' => 'Eliminar — sus tareas pasan a Sin sección',
    'dependencies' => 'Dependencias',
    'blocked_by' => 'Bloqueado por',
    'blocked_by_hint' => 'Esta tarea espera a estas: complétalas primero.',
    'blocked_by_none' => 'No hay nada que lo bloquee.',
    'blocked_by_add' => 'Añade algo a lo que deba esperar…',
    'blocked_by_capped' => 'Solo se listan las primeras 200 tareas de este espacio. Escribe para buscar entre ellas.',
    'blocking' => 'Bloquea',
    'blocking_hint' => 'Estas tareas esperan a esta: complétala y podrán empezar.',
    'blocked_flag' => 'Bloqueado por :count tarea sin terminar|Bloqueado por :count tareas sin terminar',
    'labels' => 'Etiquetas',
    'label' => 'Etiqueta',
    'labels_hint' => 'Las etiquetas pertenecen a este espacio. Elige un nombre o un color para cambiarlo: se actualiza en cada tarea que la lleva.',
    'no_labels' => 'Aún no hay etiquetas.',
    'new_label' => 'Nueva etiqueta',
    'no_space_members' => 'Nadie tiene un rol directo aquí.',
    'no_team_grants' => 'Ningún equipo tiene acceso aquí.',
    'add_team' => 'Añadir un equipo…',
    'revoke_team' => 'Revocar el acceso de este equipo',
    'last_owner_locked' => 'Un espacio conserva su propietario. Nombra antes a otro propietario.',

    'personal_space_already_in_rail' => 'Tu espacio ya está en la barra lateral, encima de los fijados.',

    'scope_all' => 'Todas las tareas',
    'scope_assigned' => 'Asignadas a mí',
    'scope_personal' => 'Tareas personales',

    // Calendar feeds — las direcciones a las que se suscribe un calendario externo.
    'calendar_feeds' => 'Feeds de calendario',
    // ⚠️ La pestana se llama "Calendarios" y la ruta sigue siendo
    // /account/calendar-feeds: la pagina era una cosa y ahora contiene
    // tres, pero la ruta esta en marcadores y en tres nombres de ruta.
    'calendars' => 'Calendarios',
    'calendars_dateline' => 'Tu trabajo y tu semana, en las dos direcciones',
    'feed_dateline' => 'Tu trabajo, en el calendario que ya usas',
    'feed_intro' => 'Suscríbete a tus tareas en Google Calendar, Apple Calendar, Outlook o cualquier aplicación que lea iCalendar. Solo aparecen las tareas con fecha: un calendario no tiene dónde dibujar las demás.',
    'feed_security_note' => 'Cualquiera que tenga una de estas direcciones puede leer las tareas que contiene sin iniciar sesión. Trátala como una contraseña: no la pegues en un documento compartido y, si lo haces, vuelve a emitirla.',
    'feed_new' => 'Nuevo feed',
    'feed_create' => 'Crear feed',
    'feed_name_label' => 'Nombre',
    'feed_name_hint' => 'Cómo lo llamará tu aplicación de calendario.',
    'feed_kind_label' => 'Qué contiene',
    'feed_kind_mine' => 'Mis tareas',
    'feed_kind_space' => 'Un espacio',
    'feed_scope_label' => 'Cuáles de tus tareas',
    'feed_scope_all' => 'Todo lo que tienes encima',
    'feed_scope_assigned' => 'Asignadas a ti',
    'feed_scope_personal' => 'En tu propio espacio',
    'feed_space_label' => 'Espacio',
    'feed_include_completed' => 'Incluir tareas terminadas',
    'feed_include_completed_hint' => 'Desactivado por defecto: un calendario es lo que tienes por delante. Activado, llega :days días atrás.',
    'feed_include_time_blocks' => 'Incluir mis franjas',
    'feed_include_time_blocks_hint' => 'Las horas que has reservado, solo las tuyas, dibujadas con su hora y duración reales. A diferencia de las tareas salen como tiempo ocupado, así que quien consulte tu disponibilidad verá que esas horas están tomadas.',
    'feed_address' => 'Dirección',
    'feed_copy' => 'Copiar dirección',
    'feed_copied' => 'Dirección copiada',
    'feed_subscribe' => 'Suscribirse',
    'feed_subscribe_hint' => 'Abre tu aplicación de calendario con esta dirección.',
    'feed_google' => 'Añadir a Google Calendar',
    'feed_regenerate' => 'Volver a emitir',
    'feed_regenerate_hint' => 'Crea una dirección nueva. Todo calendario suscrito a la anterior deja de actualizarse.',
    'feed_revoke' => 'Revocar',
    'feed_revoke_confirm' => '¿Revocar este feed? Todo calendario suscrito deja de actualizarse y la dirección no se puede recuperar.',
    'feed_last_used' => 'Última descarga :when',
    'feed_never_used' => 'Nunca descargado',
    'feed_of_space' => 'Espacio: :name',
    'feed_completed_on' => 'tareas terminadas incluidas',
    'feed_blocks_on' => 'franjas incluidas',
    'feed_empty' => 'Todavía no hay feeds. Crea uno y tus tareas aparecen en el calendario que ya tienes abierto.',
    'feed_limit_reached' => 'Tienes el máximo de feeds por cuenta (:max). Revoca uno para crear otro.',
    'feed_created' => 'Feed creado. Copia la dirección en tu aplicación de calendario.',
    'feed_create_failed' => 'No se ha podido crear el feed.',
    'feed_saved' => 'Feed guardado',
    'feed_regenerated' => 'Dirección nueva emitida. La anterior ya no funciona.',
    'feed_revoked' => 'Feed revocado',
    'feed_not_found' => 'Ese feed ya no existe.',
    'feed_invalid' => 'Algo no se ha podido leer. No se ha creado nada.',
    'feed_name_invalid' => 'El nombre de un feed puede tener como máximo :max caracteres.',
    'feed_default_mine_name' => 'Mis tareas',
    'feed_default_space_name' => 'Tareas',
    'ics_due_at' => 'Vence a las :time',
    'ics_space' => 'Espacio: :name',

    // Google Calendar - los eventos que este módulo LEE, al contrario de los
    // feeds de arriba, que son lo que escribe. Las dos direcciones viven en
    // una sola pestaña, porque quien busca "calendario" quiere las dos.
    // ⚠️ CADA CADENA DE AQUÍ TIENE QUE DEJAR CLARO QUE NO SE ESCRIBE NADA DE
    // VUELTA. El permiso concedido es de solo lectura, y quien creyera lo
    // contrario editaría una reunión aquí esperando que Google se entere.
    'google_calendar' => 'Google Calendar',
    'google_dateline' => 'Tus reuniones, junto a tus fechas límite',
    'google_intro' => 'Conecta una cuenta de Google y sus eventos se dibujan en Mis tareas, junto al trabajo que vence ese día. Puedes conectar hasta :count —la del trabajo, la personal, la de un cliente— y se dibuja cada calendario que marques. Solo lectura: nada de lo que hagas aquí cambia nada en Google.',
    'google_not_configured' => ':app todavía no tiene un cliente de Google configurado, así que no se puede conectar ninguna cuenta. Configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en el entorno.',
    'google_connect' => 'Conectar Google Calendar',
    'google_add_account' => 'Conectar otra cuenta de Google',
    'google_accounts_full' => 'Ya están conectadas las :count cuentas de Google. Desconecta una antes de añadir otra.',
    'google_reconnect' => 'Reconectar',
    'google_disconnect' => 'Desconectar',
    'google_disconnect_confirm' => '¿Desconectar esta cuenta de Google? Sus eventos desaparecen del calendario de aquí; tus demás cuentas se quedan exactamente como están. En Google no se toca nada.',
    'google_connected_as' => 'Conectado como :email',
    'google_connected' => 'Google Calendar conectado.',
    'google_connected_named' => ':email está conectada.',
    'google_disconnected' => 'Google Calendar desconectado.',
    'google_disconnected_named' => ':email está desconectada. Sus eventos ya no están en el calendario de aquí.',
    'google_connect_failed' => 'No se pudo conectar esa cuenta de Google.',
    'google_state_mismatch' => 'No se pudo verificar ese inicio de sesión, así que no se conectó nada. Empieza de nuevo desde esta página.',
    // The phone's own calendars, read on the device (dev-docs/2026-09-25-phone-device-calendars.md).
    'phone_calendars_title' => 'Calendarios del teléfono',
    'phone_calendars_dateline' => 'Los eventos de este teléfono, junto a tus tareas',
    'phone_calendars_offer' => 'Muestra aquí los calendarios del teléfono',
    'phone_calendars_show' => 'Mostrar',
    'phone_calendars_dismiss' => 'No mostrar',
    'phone_calendars_error' => 'No se pudieron leer los calendarios',
    'phone_calendars_off' => 'El acceso al calendario está desactivado',
    'phone_calendars_allow' => 'Permitir',
    'phone_calendars_open_settings' => 'Abrir Ajustes',
    'phone_calendars_switch' => 'Mostrar los calendarios del teléfono',
    'phone_calendars_home' => 'Mostrar en Inicio',
    'phone_calendars_privacy' => 'Los eventos se quedan en este teléfono. :app nunca los envía ni los modifica.',
    'phone_calendars_all_hidden' => 'Todos los calendarios están ocultos, así que no se muestra ningún evento.',
    'calendar_day_items' => '{0} Sin elementos|{1} 1 elemento|[2,*] :count elementos',
    'google_refresh' => 'Actualizar ahora',
    'google_refreshed' => 'Actualizado. :count eventos en caché.',
    'google_refreshed_named' => ':email actualizada. :count eventos en caché.',
    'google_refresh_failed' => 'No se pudieron actualizar esos eventos.',
    'google_refresh_throttled' => 'Recién actualizado. Inténtalo dentro de un minuto.',
    'google_last_synced' => 'Última actualización :when',
    'google_never_synced' => 'Aún sin actualizar',
    'google_auto_note' => 'Los eventos se actualizan solos cada quince minutos.',
    'google_reconnect_needed' => 'Hay que reconectar esta cuenta antes de poder actualizar sus eventos.',
    'google_calendars_label' => 'Calendarios a dibujar',
    'google_calendars_hint' => 'En Mis tareas solo aparecen los marcados, de todas las cuentas que hayas conectado. Al desmarcar uno sus eventos desaparecen de inmediato.',
    'google_calendars_save' => 'Guardar calendarios',
    'google_calendars_saved' => 'Calendarios guardados.',
    'google_calendar_primary' => 'calendario principal',
    'google_revoke_note' => 'Desconectar borra la copia del acceso que guarda esta aplicación. Para retirar el permiso en sí, quita :app de los ajustes de tu cuenta de Google.',
    'google_event' => 'Evento de Google Calendar',
    'google_event_untitled' => '(Ocupado)',
    'google_event_gone' => 'Esa reunión no está en tu calendario.',

    // Franjas horarias - el plan personal contra el reloj, dibujado en la
    // agenda del día junto a plazos y reuniones. Ver
    // dev-docs/proposals/2026-08-27-tasks-time-blocks-design.md, "The word
    // (decided)": la colisión decidió la palabra en cada idioma, y la clave
    // interna sigue siendo time_block_* en todas partes.
    'time_block' => 'Franja',
    // Una tarea enlazada a una franja que quien la creó ya no puede ver. No
    // hay nada que borrar - el título nunca se guardó en la franja - así que
    // esta línea se dibuja en su lugar, sin enlace.
    'time_block_task_unavailable' => 'Una tarea que ya no puedes abrir',
    // El aria-label de la marca de una franja completada - el estado
    // completado de una franja no tiene nada más en el marcado que un lector
    // de pantalla pueda leer como "completada".
    'time_block_done' => 'Completada',
    // ---- lo que TaskTimeBlockService rechaza, en palabras.
    //
    // ⚠️ LAS FRASES DEL SERVICIO, y llegan al lector TAL CUAL: el controlador
    // pone `$e->getMessage()` en el campo `error` del 422 y un aviso dibuja
    // esa cadena — tarea de agenda.js hasta que fue borrado (round 3,
    // `697834c1`), de `ClockHost.tsx` ahora (`flash(result.error ?? …)`).
    // Estaban en inglés hasta que la fase 4 les dio
    // una interfaz; el módulo funciona en italiano en dos de las tres
    // instancias, y un rechazo que nadie lee es un rechazo sobre el que nadie
    // puede actuar.
    //
    // ⚠️ LOS NOMBRES DE CAMPO SIGUEN EN INGLÉS. `"block_date"` es la clave que
    // envió quien llamó, no una palabra que el módulo eligió: traducirla
    // nombraría un campo que ningún payload tiene.
    'time_block_err_required' => '":field" es obligatorio.',
    'time_block_err_whole' => '":field" debe ser un número entero.',
    'time_block_err_title' => '"title" debe ser texto.',
    'time_block_err_one_of' => 'Una franja necesita o una tarea o un título, no ambos y no ninguno.',
    'time_block_err_date' => '"block_date" debe ser una fecha real, en forma Y-m-d.',
    'time_block_err_start' => '"start_time" debe ser H:i, en pasos de :step minutos.',
    'time_block_err_duration' => '"duration_minutes" debe ser de :min a :max, en pasos de :step minutos.',
    'time_block_err_midnight' => 'Una franja no puede cruzar la medianoche. Acórtala, o empiézala más tarde.',

    // Repetir una franja - "Trabajo profundo, de lunes a viernes 9-11". Fase A1
    // de dev-docs/proposals/2026-08-28-tasks-recurring-blocks-design.md.
    //
    // ⚠️ EL MISMO TRATO QUE LOS RECHAZOS DE ARRIBA. El controlador pone
    // getMessage() directamente en el campo `error` de un 422 y el navegador lo
    // dibuja en un toast: son frases que ve un lector, no líneas de registro - y
    // los nombres de campo siguen en inglés por la razón de la franja misma.
    'time_block_recur_err_frequency' => 'Una repetición necesita una frecuencia: :list.',
    'time_block_recur_err_interval' => '"interval" debe ser un número entero.',
    'time_block_recur_err_weekdays' => '"weekdays" debe ser números de día ISO separados por comas, como "1,4".',
    'time_block_recur_err_weekdays_weekly' => 'Los días de la semana solo se pueden elegir para una repetición semanal.',
    'time_block_recur_err_ends_on' => '"ends_on" debe ser una fecha real, en forma Y-m-d.',
    'time_block_recur_err_ends_past' => 'Una fecha de fin debe ser posterior a hoy, o no queda nada que repetir.',
    'time_block_recur_err_already' => 'Esta franja ya se repite. Edita su repetición en vez de añadir una segunda.',
    'time_block_recur_err_detached_live' => 'Has movido o redimensionado esta franja sacándola de una repetición que sigue activa. Detén antes esa repetición, o crea una franja nueva para repetir.',

    // Los dos extremos de la semana - fase W1 de
    // dev-docs/proposals/2026-08-28-tasks-weekly-bookend-design.md. La PRIMERA
    // de las dos cosas que TaskWeekCloseService rechaza, y cubre las dos formas
    // de equivocar la clave porque son el mismo error: una semana se nombra por
    // el lunes en que empieza, o no es una clave. Casi todo lo demás el servicio
    // se lo arregla solo - una nota o un propósito largos se recortan, una línea
    // vacía se descarta, un sexto propósito se queda fuera - porque perder el
    // lunes que alguien pasó escribiendo tres frases sería el peor trato de la
    // función.
    'week_close_err_monday' => 'Una semana se nombra por el lunes en que empieza: una fecha real, en forma Y-m-d, y lunes.',
    // Y la segunda: un lunes que sí lo es, pero de una semana de la que este
    // planificador no habla. Una sola frase para las dos direcciones, con el
    // trato de la clave de arriba - demasiado atrás y demasiado adelante son el
    // mismo error. Ver TaskWeekCloseService::assertWeekInReach(): es una
    // cuestión de coste antes que de regla, porque un cierre escrito muy atrás
    // en el tiempo le cuesta a cada lectura posterior de la racha un salto de
    // fecha por cada semana desde allí hasta hoy.
    'week_close_err_window' => 'Esa semana está demasiado lejos de esta para planificarla o cerrarla.',
    // ⚠️ LA ÚNICA COMPROBACIÓN DE FORMA QUE HACE EL CONTROLADOR, fase W2, y
    // existe porque una lista VACÍA significa algo: así es como se retiran los
    // propósitos. Leer un `titles` mal formado como "ninguna línea" borraría la
    // semana de alguien en una petición que el panel ni siquiera sabe producir.
    'week_open_err_titles' => 'Los propósitos de la semana llegan como una lista de líneas.',
    // ⚠️ HABLA DE LA INSTANCIA, NO DE LO QUE HA ESCRITO QUIEN LEE, y eso es lo
    // que la separa del resto de estos rechazos. Un despliegue pone el código
    // antes que las migraciones, así que durante uno hay un planificador
    // dibujado sobre tablas que aún no existen; las lecturas no dibujan nada, y
    // una ESCRITURA tiene que decirlo en vez de llegar como un 500 del framework
    // sin ninguna frase dentro. Las tres escrituras responden así.
    'week_close_err_ledger' => 'El registro de la semana todavía no está listo: no se ha guardado nada. Suele resolverse en un minuto o dos.',

    // Los dos paneles - fase W2. El lunes escribes para qué es la semana; el
    // viernes la miras con esas líneas delante y la cierras como se cierra un
    // día.
    //
    // ⚠️ LA PALABRA "PROPÓSITO" NO APARECE EN PANTALLA. Las tablas y el código
    // los llaman propósitos; a quien lee se le pregunta PARA QUÉ es la semana,
    // que es la pregunta que una persona responde de verdad un lunes por la
    // mañana.
    'week_open_button' => 'Para qué es esta semana',
    'week_open_title' => 'Para qué es esta semana',
    'week_open_lead' => 'Hasta cinco líneas, con tus palabras. Se pueden cambiar toda la semana: es un marcador, no un candado.',
    // ⚠️ CADA CASILLA LLEVA SU NÚMERO PARA QUIEN LEE CON UN LECTOR DE PANTALLA
    // Y PARA NADIE MÁS. Cinco casillas idénticas bajo una sola etiqueta son
    // cinco campos sin nombre para quien escucha la página; el número es la
    // única forma honesta de distinguirlas, y va en `uk-hidden-visually`.
    'week_open_label' => 'Línea :n',
    'week_open_move_up' => 'Subir la línea :n',
    'week_open_move_down' => 'Bajar la línea :n',
    'week_open_placeholder' => '¿Para qué es esta semana?',
    // ⚠️ LAS PALABRAS DEL PUNTO, QUE NADIE VE NUNCA - la regla de
    // `day_close_nudge`: un punto dibujado por un pseudo-elemento CSS no dice
    // nada a un lector de pantalla, así que el motivo de que esté ahí viaja
    // dentro del botón.
    'week_open_nudge' => 'Para esta semana todavía no hay nada escrito.',
    // La línea discreta encima del plato. ⚠️ UNA CLAVE Y UN RECUENTO, no una
    // lista: la línea es la PRIMERA frase y cuántas más hay, porque el plato
    // sigue siendo el protagonista y el panel es la vista completa.
    'week_line_more' => ':title · y :count más',
    'week_line_label' => 'Para qué es esta semana',
    'home_priority_label' => 'Prioridad principal de hoy',
    'home_priority_empty' => 'Fija la prioridad principal de hoy',
    'home_priority_placeholder' => 'Una frase: lo que hace que hoy cuente',
    'home_priority_unlink' => 'Desvincular la tarea',
    'home_priority_err_title' => 'Escribe la prioridad como texto.',

    'week_close_button' => 'Cerrar la semana',
    'week_close_title' => 'Cerrar la semana',
    'week_close_lead' => 'Para qué era la semana, y qué ha sido de ella. Aquí no pasa nada solo.',
    'week_close_intentions_title' => 'Para qué era la semana',
    'week_close_days_title' => 'Los días',
    // El objetivo numérico, para quien se deja medir. ⚠️ EL ESTADO DE TaskGoals,
    // nunca un segundo recuento: la frase se construye sobre la cifra que la
    // tarjeta de logros de la portada ya dibuja. Para quien apagó los objetivos
    // no aparece en absoluto - pidió no ser medido, y el balance de la semana
    // es el último sitio donde hacer una excepción.
    'week_close_goal' => ':done de :goal, tu objetivo semanal',
    'week_close_note_label' => 'Una línea sobre la semana',
    'week_close_note_placeholder' => 'Algo que valga la pena recordar.',
    'week_close_confirm' => 'Cerrar la semana',
    'week_close_empty' => 'Para esta semana no hay nada escrito. Aun así puedes cerrarla.',
    // ⚠️ LA ESCRIBE EL SERVIDOR, donde la gemela del día es del navegador.
    // `day_close_closed_at` recibe una hora, y `HH:MM` se recorta de una marca
    // de tiempo con una expresión regular en cualquier idioma; una SEMANA se
    // cierra en un DÍA, y una fecha escrita en el navegador es una fecha escrita
    // en el idioma que el navegador haya decidido. Así que la fecha llega ya
    // compuesta, con `translatedFormat()`, y esta clave vive en el primer nivel
    // y no en el bloque `js`.
    'week_close_closed_at' => 'Cerrada el :when.',
    'week_close_nudge' => 'La semana laboral ha terminado y todavía no está cerrada.',
    // La segunda manera de abrir el panel de cierre - la que apunta a la semana
    // PASADA, ofrecida durante toda esta semana mientras aquella siga abierta.
    //
    // ⚠️ DICE QUÉ SEMANA CERRARÍA, y ese es todo el motivo de que sea una clave
    // propia y no `week_close_button` dibujado dos veces: dos botones que dijeran
    // "Cerrar la semana" uno al lado del otro serían una elección imposible.
    'week_close_last_button' => 'Cerrar la semana pasada',
    // ⚠️ LAS PALABRAS DEL PUNTO, que nadie ve nunca - la regla de
    // `week_close_nudge`.
    'week_close_last_nudge' => 'La semana pasada nunca se cerró.',
    // ⚠️ CONSTATA, NO ORDENA - la regla de `home_today_unclosed`, y una semana
    // de memoria. No "cierra la semana pasada": ese es el botón del planificador
    // al que esta línea lleva, y una tarjeta no es un control.
    'home_week_unclosed' => 'La semana pasada nunca se cerró',

    // Cerrar el día - el ritual de cierre, fase S1 de
    // dev-docs/proposals/2026-08-28-tasks-shutdown-ritual-design.md. De momento
    // un solo rechazo, con el mismo pacto que los rechazos de las franjas de
    // arriba: el controlador pone getMessage() directamente en el campo `error`
    // de un 422 y el navegador lo dibuja en un aviso.
    'day_close_err_day' => 'El día que se va a cerrar debe ser una fecha real, en forma Y-m-d.',
    // ⚠️ NO ES UN ERROR, Y LAS PALABRAS LO DICEN. Que mañana esté lleno es un
    // hecho sobre la semana de quien lee; el panel lo escribe en la fila y no
    // en un aviso rojo, y la tarea se queda exactamente donde estaba.
    'day_close_err_no_gap' => 'Mañana ya no le queda tiempo libre para esto. No se ha cambiado nada.',
    'day_close_err_planned_already' => 'Esta ya tiene todo su tiempo reservado. Las respuestas honestas ahora son Hecho o Dejar ir.',

    // El panel de cierre - fase S2. Un solo gesto al final del día: mirar lo
    // que estaba planificado, decidir qué ha sido de cada pieza, cerrar.
    //
    // ⚠️ "CERRAR" Y NO "TERMINAR". Cerrar un día es algo que hace una persona;
    // terminar es lo que hace el reloj, esté o no. Toda la función está en esa
    // diferencia.
    'day_close_button' => 'Cerrar el día',
    'day_close_title' => 'Cerrar el día',
    'day_close_lead' => 'Para qué era hoy, y qué ha sido de ello. Aquí no pasa nada solo.',
    'day_close_done_title' => 'Terminado hoy',
    'day_close_unfinished_title' => 'Planificado, aún abierto',
    // ⚠️ LO QUE LA CONSULTA MIDE DE VERDAD, y hasta T3 decía otra cosa. Esta
    // lista es "vencía hoy, sin bloque, sin terminar" — nunca ha preguntado si
    // el trabajo se había TOCADO — así que "nunca tocado" era una afirmación que
    // los hechos podían desmentir, y la desmentían en cuanto una fila decía
    // "40min de trabajo registrado".
    'day_close_unreached_title' => 'Vencía hoy, sin tiempo reservado',
    'day_close_note_label' => 'Una línea sobre hoy',
    'day_close_note_placeholder' => 'Algo que merezca la pena recordar.',
    'day_close_confirm' => 'Cerrar el día',
    // Los dos subtítulos bajo "Terminado hoy" y la frase para un día sin nada
    // que decidir. ⚠️ DE BLADE, NO DEL NAVEGADOR, como cualquier otra pieza de
    // estructura fija del panel: existen antes de que lleguen los hechos y
    // después solo se muestran o se ocultan.
    'day_close_group_planned' => 'Con tiempo reservado',
    'day_close_group_offplan' => 'Fuera de plan',
    'day_close_empty' => 'Nada que decidir. El día es tuyo para cerrarlo.',
    // La frase que cada tipo de fila dice de sí misma, compuesta en el servidor
    // para que el navegador dibuje palabras en vez de componerlas.
    // ⚠️ SIN CONCORDANCIA QUE ROMPER: ":planned" puede ser "30m" u "1h30",
    // y un participio concordado ("reservadas") acierta con las horas y
    // falla con los minutos. "en la agenda" no concuerda con nada.
    'day_close_row_today' => ':planned previsto hoy',
    'day_close_row_left' => ':planned reservadas hoy · faltan :left',
    'day_close_row_estimate' => 'Estimado en :estimate',
    // Lo que el día costó de verdad - fase T1 del diseño del cronómetro. Una
    // SEGUNDA frase junto a la del plan, no en su lugar: las horas reservadas
    // son una decisión y las registradas un hecho, y juntarlas sería declarar
    // un tercer número que nadie ha medido.
    //
    // ⚠️ TAMPOCO AQUÍ HAY CONCORDANCIA QUE ROMPER: el participio concuerda con
    // "trabajo", no con ":logged", que puede ser "30m" u "1h30".
    //
    // ⚠️ Y SOLO SE DIBUJA SI HAY ALGO QUE DECIR: una fila sin tiempo registrado
    // recibe una cadena vacía, nunca "0m".
    'day_close_row_logged' => ':logged de trabajo registrado',
    // El total del día. ⚠️ NO UNA TERCERA CLAVE `plan_capacity_*`: esas dos
    // están en la banda sobre el reloj y dicen para qué sirve un día mientras
    // se planifica. Este es el único sitio donde el módulo dice lo que costó
    // una hora.
    'day_close_total_logged' => 'Registrado :amount',
    // ⚠️ CONSTATA, NO ORDENA - la regla de `home_today_unclosed`. Cerrar el día
    // NO para el cronómetro (escribir minutos que nadie ha confirmado es lo
    // único que un registro nunca debe hacer), así que la línea dice cómo están
    // las cosas y los mandos para pararlo o descartarlo están al lado.
    'day_close_run_open' => 'Un cronómetro sigue en marcha en :title',

    // ── El cronómetro donde está el día - fase T2 del diseño ──────────────
    //
    // ⚠️ ESTAS CUATRO SON DE BLADE, y las cuatro del bloque `js` son del
    // navegador. No es orden: cada mando de aquí lo dibuja el servidor (oculto,
    // y luego mostrado), así que existe también en una página cuyo JavaScript
    // nunca llegó a ejecutarse, y las únicas frases que compone el navegador son
    // las dos del cambio - que el servidor no puede escribir porque, al dibujar
    // una ficha, no sabe sobre qué OTRA tarea seguirá el cronómetro cuando
    // alguien la pulse.
    //
    // ⚠️ TODAS SON LA ETIQUETA DE UN SÍMBOLO. ▶, ■ y ✕ no dicen nada a un lector
    // de pantalla, así que cada botón lleva sus palabras en `aria-label` Y en
    // `title` - la pareja que el módulo ya usa en `row_menu`.
    'run_start' => 'Pon en marcha el cronómetro aquí',
    'run_stop' => 'Para el cronómetro',
    'run_discard' => 'Descarta el cronómetro',
    // ⚠️ EL NOMBRE DE LA ZONA donde se dibuja el cronómetro en marcha. No es un
    // título que se vea: la línea es un nombre, una esfera y dos botones, y sin
    // esto un lector de pantalla encuentra tres fragmentos sueltos.
    'run_presence_label' => 'El cronómetro que tienes en marcha',

    // ── Los tres rechazos que puede encontrar una parada, en palabras ─────
    //
    // ⚠️ LOS TRES SON DEL SERVIDOR, no del navegador: son respuestas a una
    // petición, no frases que componga un script. En el bloque `js` de más
    // abajo solo queda lo que necesita la pregunta del cambio, que el servidor
    // de verdad no puede escribir.
    //
    // ⚠️ LA PESTAÑA VIEJA. No se escribe nada y el cronómetro sigue en marcha,
    // así que la frase dice las dos cosas - un rechazo que solo dijera "no" se
    // leería como una tarde perdida.
    'run_stop_moved' => 'Ese no es el cronómetro que está en marcha ahora. No se ha escrito nada y el cronómetro sigue: recarga la página e inténtalo otra vez.',
    // ⚠️ Y ESTA NOMBRA LA SALIDA, que es el motivo de que exista. Un cronómetro
    // sobre una tarea borrada no tiene dónde aterrizar, así que pararlo nunca
    // podrá funcionar; sin la segunda frase quien lee sigue pulsando un botón
    // que jamás va a servir, sin saber que puede descartarlo.
    'run_stop_task_gone' => 'Esa tarea se ha borrado, así que estos minutos no tienen dónde aterrizar. Descarta el cronómetro.',
    // ⚠️ UNA SOLA FRASE PARA TRES CASOS - el bloque de otra persona, un bloque
    // que nunca estuvo y un bloque sobre otro trabajo. Distinguirlos le diría a
    // quien llama qué ids existen, que es la regla del propio 404.
    'run_stop_block_unknown' => 'Esa hora planificada no es tuya, o no es el trabajo en el que iba este cronómetro. No se ha escrito nada y el cronómetro sigue en marcha.',

    // ── Los dos rechazos que una pausa o una reanudación pueden encontrar ──
    'run_pause_already_paused' => 'Este cronómetro ya está en pausa.',
    'run_resume_not_paused' => 'Este cronómetro no está en pausa.',

    // Los dos avisos - fase S3.
    //
    // ⚠️ EL PRIMERO ES EL TEXTO DEL PUNTO, en `uk-hidden-visually` dentro del
    // botón: un punto dibujado por un pseudoelemento CSS no le dice nada a un
    // lector de pantalla, así que el motivo se escribe y se lee junto al nombre
    // del botón.
    'day_close_nudge' => 'La jornada de trabajo ha terminado y este día aún no está cerrado.',
    // ⚠️ Y EL SEGUNDO CONSTATA, no ordena. Ni "cierra ayer" (nada puede
    // hacerlo: el panel es el de hoy) ni "se te ha olvidado": un solo día de
    // memoria, dicho una vez.
    'home_today_unclosed' => 'Ayer no se cerró nunca',

    // El planificador - /tasks/plan, fase 5 del diseño de las franjas. Lo que
    // espera a la izquierda, el reloj de un día a la derecha, y arrastrar de
    // uno a otro RESERVA TIEMPO en vez de mover un plazo.
    //
    // ⚠️ AQUÍ NUNCA SE USA "BLOQUE" A SECAS - la regla de la palabra decidida:
    // "bloqueada" ya es vocabulario de dependencias y estados. La página habla
    // de horas, no del objeto: "reservar tiempo" es lo que diría quien está
    // planificando una mañana.
    'plan_title' => 'Planifica mi día',
    'plan_lead' => 'Reserva tiempo para lo que espera. Los plazos no se mueven.',
    'plan_backlog' => 'En espera',
    'plan_jump' => 'Ir a un día',
    'plan_jump_go' => 'Ir',
    'plan_group_all' => 'Todas las tareas',
    'plan_group_overdue' => 'Atrasadas',
    'plan_group_today' => 'Vencen hoy',
    'plan_group_week' => 'Próximos 7 días',
    'plan_group_undated' => 'Sin fecha',
    'plan_group_empty' => 'Aquí no hay nada.',
    'plan_filter_label' => 'Acota lo que está esperando',
    'plan_filter_placeholder' => 'Tarea o espacio…',
    'plan_filter_clear' => 'Volver a mostrar todo',
    'plan_filter_none' => 'Aquí no coincide nada.',
    'plan_week_nav' => 'Los días de esta semana',
    // La tira empieza en hoy: los días ya pasados quedan plegados, y esta es la
    // forma de volver a abrirlos. ⚠️ UNA SOLA ETIQUETA PARA LOS DOS ESTADOS -
    // nombra un MODO, y de decir si está activo se encargan `aria-pressed` y el
    // borde encendido. El tope de la banda de todo el día es otro caso: "+2 más"
    // y "Mostrar menos" son dos frases sobre dos estados distintos.
    'plan_week_full' => 'Semana completa',
    'plan_more' => 'Más',
    'plan_more_nudge' => 'Algo en este menú te está esperando.',
    'plan_more_week' => 'Semana',
    'plan_more_view' => 'Vista',
    // ⚠️ DICE QUE EL PLAZO NO SE MUEVE, porque es lo único que quien conoce el
    // calendario de este módulo daría por supuesto.
    'plan_drag_hint' => 'Arrastra una fila al reloj para reservarle tiempo. El plazo no se mueve.',
    // ⚠️ `plan_grip` ESTABA AQUÍ Y SE FUE CON EL ASA QUE NOMBRABA. Ahora se
    // arrastra la fila entera y el teclado entra por los ⋯, así que la frase
    // que tenía que explicar que Intro hacía algo y el clic no ya no tiene
    // nada que explicar. Los ⋯ dicen `row_menu`, como en todo el módulo, y la
    // fila de su menú es `plan_menu_next_slot`, en el bloque `js`.
    // El tope de la franja "Todo el día", solo en el planificador - fase P. Se
    // dibujan dos compromisos de jornada y el resto espera detrás de esto.
    // ⚠️ CLAVE PROPIA, no `home_today_plan_more` reutilizada: esa es el enlace
    // con el que la tarjeta "Hoy" lleva A esta página, y una palabra compartida
    // entre un enlace que se va y un interruptor que abre en el sitio sería un
    // solo nombre para dos comportamientos.
    'plan_allday_more' => '+:count más|+:count más',
    'plan_allday_less' => 'Mostrar menos',
    'plan_planned_of' => ':planned de :estimate planificados',
    'plan_planned_only' => ':planned planificados',
    'plan_planned_elsewhere' => 'Tiempo reservado el :day',
    'plan_slot_none' => 'No queda ningún hueco libre en este día. Arrastra la fila hasta el reloj para planificar encima de algo.',
    'plan_at_go' => 'Reservar este tiempo',
    // Los tres números de la cabecera. ⚠️ EL LIBRE SE EXPRESA CONTRA EL FINAL
    // DEL MARCO DIBUJADO y solo se muestra en hoy - ver
    // App\Services\Tasks\PlannerWeek: "libre hoy" sobre un marco 08-20
    // sobreestima el día de quien trabaja a tiempo parcial, y un número
    // inflado le quita credibilidad a los otros dos.
    'plan_capacity_planned' => 'Planificado :amount',
    'plan_capacity_meetings' => 'Reuniones :amount',
    'plan_capacity_free' => 'Libre antes de las :until ~:amount',
    'plan_capacity_free_window' => 'Libre ~:amount de :from–:until',
    'plan_capacity_over' => 'Has reservado más tiempo del que cabe en este día.',

    // Calendarios suscritos - las direcciones .ics que el personal pega, al
    // contrario de las cuentas de Google que conecta. Tercera direccion en la
    // misma pestana.
    // ⚠️ LA DIRECCION ES UNA CREDENCIAL. Nada de aqui puede volver a
    // imprimirla, y los mensajes de rechazo nombran la REGLA incumplida en vez
    // de citar lo que se pego.
    'calendar_subscriptions' => 'Calendarios suscritos',
    'sub_intro' => 'Pega la direccion publicada de cualquier calendario y sus eventos se dibujan en Mis tareas. Funciona con iCloud, Outlook, Fastmail, Google y cualquier cosa que publique una direccion iCalendar. Solo lectura: no se envia nada de vuelta.',
    'sub_security_note' => 'Trata estas direcciones como una contrasena: quien la tenga lee ese calendario sin iniciar sesion. Se guarda cifrada y nunca se vuelve a mostrar entera.',
    'sub_where_to_find' => 'En iCloud: comparte el calendario publicamente y copia el enlace. En Google: Configuracion de mis calendarios, Integrar calendario, Direccion secreta en formato iCal. En Outlook: Configuracion, Calendarios compartidos, Publicar un calendario, ICS.',
    'sub_url_label' => 'Direccion del calendario',
    'sub_url_hint' => 'Empieza por https:// o webcal:// y suele acabar en .ics',
    'sub_name_label' => 'Nombre',
    'sub_name_hint' => 'Como se llama en tu calendario. Si lo dejas vacio, se lo pone la direccion.',
    'sub_colour_label' => 'Color',
    'sub_add' => 'Suscribirse',
    'sub_new' => 'Suscribirse a un calendario',
    'sub_none' => 'Todavia no hay calendarios suscritos. Pega una direccion y aparecera junto a tus fechas limite.',
    'sub_shown' => 'Dibujarlo en Mis tareas',
    'sub_shown_hint' => 'Desactivado, sus eventos desaparecen de inmediato y deja de descargarse.',
    'sub_refresh' => 'Actualizar ahora',
    'sub_delete' => 'Quitar',
    'sub_delete_confirm' => 'Quitar este calendario? Sus eventos desaparecen del calendario de aqui. Al otro lado no se toca nada.',
    'sub_last_synced' => 'Ultima descarga :when',
    'sub_never_synced' => 'Aun sin descargar',
    'sub_auto_note' => 'Los calendarios suscritos se actualizan solos cada quince minutos.',
    'sub_added' => 'Suscrito. :count eventos en cache.',
    'sub_saved' => 'Calendario guardado',
    'sub_deleted' => 'Calendario quitado',
    'sub_refreshed' => 'Actualizado. :count eventos en cache.',
    'sub_unchanged' => 'Ese calendario no ha cambiado desde la ultima descarga.',
    'sub_refresh_throttled' => 'Recien descargado. Intentalo dentro de un minuto.',
    'sub_duplicate' => 'Ya estas suscrito a esa direccion.',
    'sub_limit_reached' => 'Tienes el maximo de calendarios que una cuenta puede tener (:max). Quita uno para anadir otro.',
    'sub_unreadable' => 'Esta direccion ya no se puede leer aqui. Pegala de nuevo para restaurar el calendario.',
    'sub_add_failed' => 'No se pudo anadir ese calendario.',
    'sub_fetch_failed' => 'No se pudo descargar ese calendario. Puede ser un problema pasajero al otro lado.',
    'sub_refused_scheme' => 'Esa direccion tiene que empezar por https:// o webcal://.',
    'sub_refused_credentials' => 'Esa direccion lleva un usuario o una contrasena dentro, y aqui no se pueden usar.',
    'sub_refused_port' => 'Esa direccion indica un puerto inusual, que no se puede descargar.',
    'sub_refused_private' => 'Esa direccion apunta dentro de una red privada, asi que este servidor no la alcanza. Un calendario en tu propio equipo o NAS hay que publicarlo antes en internet.',
    'sub_refused_unresolved' => 'Esa direccion no resuelve a nada.',
    'sub_refused_generic' => 'Esa direccion no se puede usar aqui.',
    'sub_event' => 'Evento de calendario suscrito',
    'sub_event_untitled' => '(Ocupado)',


    // ── Un tablero publicado en la web ─────────────────────────────
    'publish_tab' => 'Compartir',
    'publish_hint' => 'Publica este espacio en la web, en solo lectura, en una dirección que puedes enviar a cualquiera. No necesitan cuenta y no pueden cambiar nada.',
    'publish_security_note' => 'Cualquiera con la dirección puede leer este espacio sin iniciar sesión. Trátala como una contraseña: no la pegues en lugares públicos y, si lo haces, vuelve a emitirla.',
    'publish_address' => 'Dirección pública',
    'publish_open' => 'Abrir',
    'publish_do' => 'Publicar',
    'publish_save' => 'Guardar',
    'publish_last_seen' => 'Abierto por última vez :when.',
    'publish_never_seen' => 'Todavía nadie lo ha abierto.',
    'publish_view_label' => 'Lo que ven las visitas',
    'publish_view_hint' => 'Una sola pantalla, fija. Las visitas no tienen selector: ven el espacio tal como lo publicas.',
    'publish_title_label' => 'Título de la página',
    'publish_title_hint' => 'Déjalo vacío para usar el nombre del espacio. Pon uno si el nombre interno dice algo que una visita no debería leer.',
    'publish_show_assignees' => 'Mostrar de quién es cada tarea',
    'publish_show_assignees_hint' => 'Desactivado por defecto: el nombre de un compañero en la web abierta habla de alguien a quien no se le preguntó.',
    'publish_show_completed' => 'Mostrar las tareas terminadas',
    'publish_passphrase_label' => 'Frase de acceso',
    'publish_passphrase' => 'Frase de acceso',
    'publish_passphrase_placeholder' => 'Déjalo vacío para no cambiarla',
    'publish_passphrase_clear' => 'Quitar la frase de acceso',
    'publish_passphrase_short' => 'La frase de acceso necesita al menos :min caracteres.',
    'publish_locked_on' => 'Se pide una frase de acceso antes de mostrar el espacio.',
    'publish_locked_off' => 'Sin frase de acceso: basta con la dirección.',
    'publish_locked_hint' => 'Este espacio pide una frase de acceso.',
    'publish_locked_wrong' => 'No es esa.',
    'publish_locked_open' => 'Abrir el espacio',
    'publish_regenerate_hint' => 'Volver a emitir da al espacio una dirección nueva y anula la anterior de inmediato — la respuesta a "la pegué en el canal equivocado". Retirarlo elimina la página por completo.',
    'publish_regenerate_confirm' => '¿Emitir una dirección nueva? Quien tenga la anterior pierde el acceso al instante.',
    'publish_revoke' => 'Retirar de la web',
    'publish_revoke_confirm' => '¿Retirar este espacio de la web? La dirección deja de funcionar de inmediato, y al publicar de nuevo obtendrás una nueva.',
    'share_not_published' => 'No está compartida.',
    'share_note_count' => '{0}Ninguna nota|{1}Una nota|[2,*]:count notas',
    'share_truncated' => 'Se muestran las primeras :max.',
    'share_nothing_here' => 'Aquí todavía no hay nada.',
    'share_footer' => 'Una página de solo lectura publicada con :app.',
    'share_folder_is_shared' => 'Compartida',
    'share_tab' => 'Compartir',
    'share_hint' => 'Publica esto en la web, en solo lectura, en una dirección que puedes enviar a cualquiera. No necesitan cuenta y no pueden cambiar nada.',
    'share_hint_folder' => 'Todo lo que hay en la carpeta se publica junto, y lo que muevas ahí después se añade.',
    'share_security_note' => 'Cualquiera con la dirección puede leer esto sin iniciar sesión. Trátala como una contraseña: no la pegues en sitios públicos y vuelve a emitirla si lo haces.',
    'share_do' => 'Compartir',
    'share_regenerate' => 'Nueva dirección',
    'share_show_authors' => 'Mostrar quién lo escribió y cuándo',
    'share_show_authors_hint' => 'Desactivado por defecto. El texto es lo que elegiste publicar; el nombre de un colega en la web abierta es un dato sobre alguien a quien no se le preguntó.',
    'share_follow_links' => 'Permitir los enlaces entre páginas compartidas',
    'share_follow_links_hint' => 'Solo dentro de lo que has compartido. Un enlace a otra cosa se muestra como texto, porque quien lo lee no tiene cuenta para abrirlo.',
    'share_regenerate_confirm' => '¿Emitir una dirección nueva? Quien tenga la anterior pierde el acceso de inmediato.',
    'share_revoke' => 'Dejar de compartir',
    'share_revoke_confirm' => '¿Dejar de compartir esto? La dirección deja de funcionar de inmediato, y al compartir otra vez obtendrás una nueva.',
    'share_folder_revoke_confirm' => '¿Dejar de compartir esta carpeta? Todas las notas que hay dentro salen de la web de inmediato, y al compartirla otra vez obtendrás una dirección nueva.',
    'share_folder_confirm' => 'Esta carpeta está compartida. Mover la nota aquí la hace pública. ¿Continuar?',
    'publish_not_published' => 'Este espacio no está publicado.',
    'publish_not_personal' => 'Un espacio personal no se puede publicar.',
    'publish_unknown_view' => 'Esa no es una de las pantallas de este espacio.',
    'publish_read_only' => 'Solo lectura',
    'publish_login_to_edit' => 'Inicia sesión para editar',
    'publish_open_board' => 'Abrir el espacio',
    'publish_open_note' => 'Abrir la nota',
    'publish_open_notes' => 'Abrir las notas',
    'publish_card_count' => ':count tarea|:count tareas',
    'publish_truncated' => 'se muestran las primeras :max',
    'publish_nothing' => 'Todavía no hay nada que mostrar.',
    'publish_undated' => 'Sin fecha',
    'publish_no_dates' => 'Nada en este espacio tiene fecha, así que no hay cronología que dibujar.',
    'publish_manage' => 'Publicar en la web',
    'publish_danger_zone' => 'Volver a emitir o retirar',
    'publish_write_failed' => 'No se ha podido guardar. Si el sitio se acaba de actualizar, inténtalo de nuevo en un momento.',
    'publish_footer' => 'Un espacio de solo lectura publicado con :app.',

    'mobile_sync_syncing' => 'Sincronizando…',
    'mobile_sync_all_synced' => 'Todo sincronizado · Última sincronización :when',
    'mobile_sync_not_yet' => 'Aún sin sincronizar',
    'mobile_sync_waiting_one' => '1 cambio pendiente de enviar',
    'mobile_sync_waiting' => ':count cambios pendientes de enviar',
    'mobile_sync_offline' => 'Sin conexión — los cambios se guardan en este teléfono y se enviarán cuando vuelvas a estar en línea.',
    'mobile_sync_lost' => 'Algunos cambios no se han podido enviar',
    // The phone's My tasks ⋯ menu.
    'mobile_show_completed' => 'Mostrar completadas',
    'mobile_show_subtasks' => 'Mostrar subtareas',
    'mobile_group_by' => 'Agrupar por',
    'mobile_show_on_rows' => 'Mostrar en las filas',
    'mobile_columns_save_failed' => 'No se pudo guardar. No ha cambiado nada.',
    'mobile_needs_you' => 'Hay algo que requiere tu atención',

    'spaces_recently_opened' => 'Abiertos recientemente',
    'js' => [
        'pin_task' => 'Fijar',
        'home_priority_make' => 'Convertir en prioridad principal de hoy',
        'unpin_task' => 'Desfijar',
        'pinned_heading' => 'Fijadas',
        'days_left' => '{1} queda 1 día|[2,*] quedan :count días',
        'due_today_left' => 'Vence hoy',
        'days_late_left' => '{1} 1 día de retraso|[2,*] :count días de retraso',
        'snooze' => 'Posponer',
        'snooze_tomorrow' => 'Mañana',
        'snooze_weekend' => 'Este fin de semana',
        'snooze_next_week' => 'La próxima semana',
        'snooze_pick' => 'Elegir una fecha…',
        'snoozed_until' => 'Hasta :date',
        'unsnooze' => 'Dejar de posponer',
        'someday_move' => 'Pasar a Algún día',
        'someday_chip' => 'Algún día',
        'held_back' => 'Volver a mis listas',
        'view_matrix' => 'Matriz',
        'matrix_do' => 'Hacer ya',
        'matrix_plan' => 'Planificar',
        'matrix_delegate' => 'Delegar',
        'matrix_drop' => 'Descartar',
        'matrix_move_to' => 'Mover a…',
        'matrix_showing' => 'Mostrando :shown de :total',
        'empty_mine' => 'Aquí aún no hay nada',
        'empty_filtered' => 'Nada coincide con estos filtros',
        'empty_all_done' => 'Todo aquí está hecho',
        'empty_show_completed' => 'Mostrar completadas',
        'empty_add_task' => 'Añadir una tarea',
        'empty_clear_filters' => 'Quitar filtros',
        'week_review_overdue' => 'Atrasadas',
        'week_review_returning' => 'Vuelven pronto',
        'week_review_stale' => 'Sin novedades',
        'week_review_snooze_week' => 'Posponer una semana',
        'week_review_someday_count' => '{0} Nada guardado para algún día|{1} 1 tarea guardada para algún día|[2,*] :count tareas guardadas para algún día',
        'quick_add_suggestions_heading' => 'De tus tareas terminadas',
        'quick_add_keep_text' => 'Dejar como texto',
        'quick_add_reminder_chip' => 'Recordar :when',
        'palette_go_to' => 'Ir a',
        'palette_do' => 'Hacer',
        'palette_new_task' => 'Nueva tarea',
        'palette_new_note' => 'Nueva nota',
        'palette_home' => 'Inicio',
        'palette_mine' => 'Mis tareas',
        'palette_plan' => 'Planificador',
        'palette_held' => 'Pospuestas y algún día',
        'palette_settings' => 'Ajustes',
        'palette_theme' => 'Cambiar de tema',
        'quick_no_date' => 'Sin fecha',
        'quick_pinned' => 'Fijadas',
        'quick_held' => 'Pospuestas y algún día',
        'quick_waiting' => 'Esperando a otros',
        'assigned_to_others' => 'Otra persona',
        'snooze_not_ahead' => 'Elige un día posterior a hoy.',
        'pin_limit_reached' => 'Puedes fijar hasta :count tareas. Desfija una para hacer sitio.',
        'quick_done_week' => 'Hechas en los últimos 7 días',
        'pinned' => 'Fijados',
        'pin_space' => 'Mantén este espacio en la barra lateral',
        'unpin_space' => 'Quita este espacio de la barra lateral',
        'your_spaces_all' => 'Todos los espacios',
        'spaces_none_match' => 'Ningún espacio coincide.',
        'open_count' => '{0} nada abierto|{1} 1 abierto|[2,*] :count abiertos',
        'space_switcher' => 'Cambiar espacio',
        'spaces_search_all' => 'Buscar en todos los espacios…',
        'spaces_hide_recent' => 'Ocultar de recientes',
        'spaces_clear_recent' => 'Borrar todo',
        'spaces_recent_empty' => 'Los espacios que abras aparecerán aquí.',
        'spaces_recently_visited' => 'Visitados recientemente',
        'spaces_recently_opened' => 'Abiertos recientemente',

        'mention_unknown' => 'alguien',
        'book_time' => 'Reservar una hora…',
        'due_changed_note' => 'Fecha cambiada.',
        'book_booked' => 'Reservado :from–:to.',
        'home_today_next' => 'Siguiente: :title en :time',
        'home_today_next_now' => 'Ahora: :title',
        'home_today_free' => ':free libres desde las :from',
        'home_today_planned' => ':planned planificadas',
        'invitation_banner_line' => ':workspace te invitó a unirte como :role.',
        'invitation_banner_join' => 'Unirme',
        'invitation_banner_decline' => 'Rechazar',
        'invitation_banner_dismiss' => 'Descartar',
        'invitation_role_admin' => 'administrador',
        'invitation_role_member' => 'miembro',
        'focus_next' => 'Tarea siguiente',
        'focus_run_duration' => 'Duración (min)',
        'focus_run_duration_hint' => 'Cambia la duración predeterminada en los ajustes',
        'desktop_sign_in_existing_session' => '¿Ya has iniciado sesión en el navegador? Todas las opciones te pedirán que confirmes esa cuenta.',
        'desktop_sign_in_welcome' => 'Te damos la bienvenida a tu espacio de trabajo',
        'desktop_sign_in_intro' => 'Tus tareas, aquí mismo. Inicia sesión de forma segura en el navegador para empezar.',
        'desktop_sign_in_browser' => 'Iniciar sesión en el navegador',
        'desktop_sign_in_google' => 'Continuar con Google',
        'desktop_sign_in_apple' => 'Continuar con Apple',
        'desktop_sign_in_waiting' => 'Esperando al navegador',
        'desktop_sign_in_instructions' => 'Completa el inicio de sesión y elige volver a :app. Mantén esta ventana abierta.',
        'desktop_sign_in_cancel' => 'Cancelar',
        'desktop_sign_in_error' => 'No se pudo completar el inicio de sesión. Inténtalo de nuevo.',
        'desktop_sign_in_pairing' => 'Abre un enlace de vinculación desde la aplicación web para conectar una cuenta existente.',

        // —─ El chip de sincronización de la barra de la app (`apps/desktop/src/chrome/SyncStatus.tsx`) ───
        'desktop_sync_offline' => 'Sin conexión — los cambios se sincronizarán cuando vuelvas a estar en línea',
        'desktop_sync_offline_short' => 'Sin conexión',
        'desktop_sync_syncing' => 'Sincronizando…',
        'rail_workspace_fixed' => 'Estás viendo: :name. En esta página no se puede cambiar el área de trabajo.',
        'rail_more' => 'Más',
        'rail_customise' => 'Personalizar la barra lateral…',
        'rail_customise_title' => 'Personalizar la barra lateral',
        'rail_customise_fixed' => 'Buscar, Inicio y Mis tareas se quedan arriba.',
        'rail_customise_in_more' => 'En Más',
        'rail_customise_up' => 'Subir :name',
        'rail_customise_down' => 'Bajar :name',
        'rail_customise_reset' => 'Restablecer valores predeterminados',
        'rail_customise_save' => 'Guardar',
        'rail_customise_cancel' => 'Cancelar',
        'desktop_sync_review_one' => '1 cambio necesita revisión',
        'desktop_sync_review' => ':count cambios necesitan revisión',
        'desktop_sync_review_generic' => 'La sincronización necesita revisión',
        'desktop_sync_signin_needed' => 'Es necesario iniciar sesión',

        // —─ La barra de zona, cuando el dispositivo se ha movido ──────
        'timezone_moved' => 'Tu dispositivo dice que ahora estás en :zone.',
        'timezone_moved_update' => 'Actualizar mi zona horaria',
        'timezone_moved_dismiss' => 'Ahora no',
        'link_other_workspace' => 'Ese espacio está en otra área de trabajo. Una tarea se queda en el área de trabajo donde se creó.',
        'join_workspace' => 'Unir al espacio de trabajo',
        'transfer_to_workspace' => 'Mover al espacio de trabajo',
        'transfer_disclaimer' => 'Una tarea se une a un espacio de trabajo una sola vez. No se puede mover de vuelta.',
        'agenda_span_drag_unavailable' => 'Las tareas que abarcan varios días no se pueden arrastrar desde Todo el día. Abre la tarea para cambiar sus fechas.',
        // ── El panel Compartir, tras guardar ──────────────────────
        'publish_saved' => 'Publicado.',
        'publish_regenerated' => 'Nueva dirección emitida. La anterior ha dejado de funcionar.',
        'publish_revoked' => 'Retirado de la web.',
        'publish_do' => 'Publicar',
        'publish_save' => 'Guardar',
        'publish_locked_on' => 'Se pide una frase de acceso antes de mostrar el espacio.',
        'publish_revoke' => 'Retirar de la web',
        'publish_regenerate' => 'Volver a emitir la dirección',
        'publish_locked_off' => 'Sin frase de acceso: basta con la dirección.',
        'workspace_rename_confirm' => '¿Cambiar el nombre de :was a :now? Cambia en todas partes: en los espacios, en los selectores y en cada pantalla que dice a qué área de trabajo pertenece una fila.',
        'workspace_rename_confirm_ok' => 'Cámbiala',
        'activity_load_failed' => 'No se pudo cargar más.',
        'habits' => 'Hábitos',
        'habits_dateline' => 'Lo que sigues haciendo, día tras día',
        'habits_empty' => 'Aún no hay hábitos',
        'habits_empty_hint' => 'Añade uno que quieras mantener — estiramientos, un paseo, una página de lectura. Marca los días en que lo haces.',
        'habits_new' => 'Nuevo hábito',
        'habits_edit' => 'Editar hábito',
        'habits_archive' => 'Archivar',
        'habits_title' => 'Nombre',
        'habits_schedule' => 'Días',
        'habits_reward' => 'Alijo de recompensa',
        'habits_reward_hint' => 'Ganas dinero de juego cuando mantienes el hábito; saltarte un día cuesta el doble.',
        'habits_reward_unit' => 'Por día cumplido',
        'habits_reward_aim' => 'Para qué estás ahorrando',
        'habits_reward_target' => 'Meta',
        'habits_streak' => 'Racha',
        'habits_check_in' => 'Marcar',
        'habits_uncheck' => 'Deshacer marcado',
        'habits_amount_save' => 'Guardar cantidad',
        'habits_save' => 'Guardar',
        'habits_cancel' => 'Cancelar',
        'habits_save_failed' => 'No se pudo guardar ese hábito.',
        'habits_weekday_1' => 'Lun',
        'habits_weekday_2' => 'Mar',
        'habits_weekday_3' => 'Mié',
        'habits_weekday_4' => 'Jue',
        'habits_weekday_5' => 'Vie',
        'habits_weekday_6' => 'Sáb',
        'habits_weekday_7' => 'Dom',
        'habits_frequency' => 'Con qué frecuencia',
        'habits_frequency_daily' => 'Cada día',
        'habits_frequency_weekly' => 'Semanal',
        'habits_frequency_interval' => 'Cada N días',
        'habits_times_per_week' => 'Veces por semana',
        'habits_every_days' => 'Cada cuántos días',
        'habits_goal' => 'Meta',
        'habits_goal_binary' => 'Hecho o no',
        'habits_goal_count' => 'Cantidad',
        'habits_goal_target' => 'Objetivo',
        'habits_goal_unit' => 'Unidad',
        'habits_check_mode' => 'Cómo marcar',
        'habits_check_auto' => '+1 automático',
        'habits_check_manual' => 'Introducir cantidad',
        'habits_check_complete_all' => 'Completar meta',
        'habits_duration' => 'Durante cuánto',
        'habits_duration_forever' => 'Para siempre',
        'habits_duration_custom' => 'Hasta…',
        'habits_ends_on' => 'Termina el',
        'habits_reminders' => 'Recordatorios',
        'habits_reminders_add' => 'Añadir',
        'habits_reminders_hint' => 'Hora (HH:MM)',
        'habits_note' => 'Nota de hoy',
        'habits_note_save' => 'Guardar nota',
        'habits_amount_prompt' => '¿Cuánto hoy?',
        'habits_quotes' => 'Frases',
        'habits_quotes_hint' => 'Frases listas y propias. Cada día aparece una en el hábito.',
        'habits_quotes_add_stock' => 'Añadir una frase lista',
        'habits_quotes_add_custom' => 'Añadir la tuya',
        'habits_quotes_custom_placeholder' => 'Tu frase',
        'habits_quotes_another' => 'Otra',
        'habits_diary' => 'Diario',
        'habits_diary_empty' => 'Sin notas aún. Tras el check-in puedes escribir una.',
        'habits_diary_open' => 'Diario',
        'habits_diary_back' => 'Volver',
        'habits_month' => 'Días recientes',
        'habits_diary_kept' => 'Cumplido',
        'habits_diary_skipped' => 'Omitido',
        'habits_quote_on' => 'Activada',
        'habits_quote_off' => 'Desactivada',
        'habits_note_modal_title' => '¿Cómo fue?',
        'habits_note_modal_save' => 'Guardar nota',
        'habits_note_modal_later' => 'Más tarde',
        'habits_row_menu' => 'Acciones del hábito',
        'habits_pause_until_action' => 'Pausar hasta…',
        'habits_skip_already_kept' => 'Ya has registrado hoy.',
        'habits_settings_dateline' => 'Si Hábitos aparece en la barra, y la moneda del alijo.',
        'habits_settings_open' => 'Abrir Hábitos',
        'habits_settings_tracker_heading' => 'Seguimiento',
        'habits_enabled' => 'Mostrar Hábitos',
        'habits_enabled_hint' => 'Si está apagado, el ítem Hábitos desaparece de la barra y /habits te envía a Mis tareas. Tus hábitos y el alijo se quedan.',
        'habits_settings_currency_heading' => 'Moneda de recompensa',
        'habits_currency' => 'Moneda de juego',
        'habits_currency_hint' => 'Solo para las etiquetas del alijo — no es una cartera real.',
        'habits_settings_save' => 'Guardar',
        'habits_settings_saved' => 'Guardado.',
        'habits_settings_failed' => 'No se guardó. No ha cambiado nada.',
        // ── The first-run walkthrough (web/tour/TourHost) ────────────
        'tour_start' => 'Hacer el recorrido',
        'tour_progress' => ':step de :total',
        'tour_next' => 'Siguiente',
        'tour_back' => 'Atrás',
        'tour_skip' => 'Saltar recorrido',
        'tour_finish' => 'Terminar',
        'tour_add_first' => 'Añade tu primera tarea',
        'tour_welcome_title' => 'Te damos la bienvenida a :app',
        'tour_welcome_body' => 'Mira dónde está cada cosa en aproximadamente un minuto. Puedes repetir este recorrido desde el menú de tu cuenta.',
        'tour_home_title' => 'Inicio: lo que te necesita ahora',
        'tour_home_body' => 'Lo que va con retraso, lo que vence hoy y lo que traen los próximos siete días, de todos los espacios en los que estás.',
        'tour_mine_title' => 'Mis tareas: todo lo que tienes asignado',
        'tour_mine_body' => 'Míralas como board, lista, calendario, cronograma o matriz.',
        'tour_spaces_title' => 'Espacios: donde vive el trabajo',
        'tour_spaces_body' => 'Crea un espacio para cada proyecto o equipo e invita a quienes trabajan en él. Si ves un Espacio de prueba, sus tareas son ejemplos para practicar.',
        'tour_plan_title' => 'Planifica mi día: hazle un hueco',
        'tour_plan_body' => 'Arrastra una tarea al reloj para darle una hora, junto a tus reuniones.',
        'tour_search_title' => 'Buscar: encuentra lo que sea',
        'tour_search_body' => 'Pulsa S en cualquier página para buscar entre tus tareas, notas y espacios.',
        'tour_add_title' => 'Añade una tarea desde cualquier página',
        'tour_add_body' => 'Pulsa Q, o usa Añadir tarea, y escríbela en una línea: "Llamar a Ana mañana 10:30". :app rellena la fecha y la hora.',
        'tour_desktop_title' => 'Añade tareas sin abrir :app',
        'tour_desktop_body' => ':app deja un icono en la barra de menús, o en la bandeja del sistema en Windows. Añade una tarea desde ahí mientras trabajas en otra aplicación. :app también funciona sin conexión y se sincroniza cuando vuelves a estar en línea.',
        'tour_end_title' => 'Todo listo',
        'tour_end_body' => 'Tus ajustes y este recorrido están en el menú de tu cuenta. Ahora añade tu primera tarea.',
        // ── Informe de errores (BugReportHost) ───────────────────────
        'bugreport_button' => 'Informar de un fallo o sugerir una idea',
        'bugreport_modal_title' => 'Informar de un problema',
        'bugreport_modal_intro' => 'Cuéntanos qué ha fallado. La página en la que estabas se adjunta automáticamente.',
        'bugreport_field_title' => '¿Qué ha pasado?',
        'bugreport_field_title_placeholder' => 'Una línea, por ejemplo "Mover una tarea a Hecho muestra un error"',
        'bugreport_field_description' => 'Detalles',
        'bugreport_field_description_placeholder' => 'Qué estabas haciendo, qué esperabas y qué ocurrió en su lugar.',
        'bugreport_field_severity' => '¿Hasta qué punto te bloquea?',
        'bugreport_field_attachments' => 'Capturas de pantalla (opcional)',
        'bugreport_attachments_drop' => 'Suelta aquí las capturas',
        'bugreport_attachments_choose' => 'o elige los archivos',
        'bugreport_attachments_hint' => 'Hasta :count archivos, :size MB cada uno. PNG, JPG, GIF, WebP, PDF o texto.',
        'bugreport_attachments_none' => 'Ningún archivo seleccionado',
        'bugreport_context_notice' => 'También registramos la dirección de la página, tu navegador y el tamaño de la ventana.',
        'bugreport_submit' => 'Enviar informe',
        'bugreport_submitting' => 'Enviando…',
        'bugreport_cancel' => 'Cancelar',
        'bugreport_close' => 'Cerrar',
        'bugreport_submitted_title' => 'Gracias',
        'bugreport_submitted_message' => 'Tu informe se ha enviado. Gracias por dedicarle tiempo.',
        'bugreport_severity_low' => 'Leve',
        'bugreport_severity_normal' => 'Normal',
        'bugreport_severity_high' => 'Grave',
        'bugreport_severity_critical' => 'Bloqueante',
        'bugreport_error_generic' => 'No se ha podido enviar el informe. Inténtalo de nuevo.',
        'bugreport_error_title_required' => 'Describe en una línea qué ha pasado.',
        'bugreport_error_description_required' => 'Añade algún detalle.',
        'bugreport_kind_label' => '¿Qué es?',
        'bugreport_kind_bug' => 'Un fallo',
        'bugreport_kind_feature' => 'Una idea',
        'bugreport_feature_modal_title' => 'Sugerir una función',
        'bugreport_feature_modal_intro' => 'Cuéntanos qué lo haría mejor para ti.',
        'bugreport_feature_field_title' => '¿Qué te gustaría?',
        'bugreport_feature_field_title_placeholder' => 'Una línea, p. ej. «Repetir una tarea cada dos semanas»',
        'bugreport_feature_field_description_placeholder' => 'Qué intentas hacer y en qué te ayudaría.',
        'bugreport_feature_error_description_required' => 'Describe la idea.',
        'bugreport_feature_submitted_message' => 'Gracias. Leemos todas las sugerencias.',
        'bugreport_error_too_many_files' => 'Adjunta como máximo :count archivos.',
        'bugreport_error_file_too_large' => 'Cada archivo debe ocupar menos de :size MB.',
        'activity_unseen' => 'Novedades desde la última vez: :count',
        // ── Preguntado una vez, al poner una regla en una tarea con pasos ──
        // ⚠️ ES UNA COMODIDAD sobre los interruptores de cada paso, nunca la
        // verdad: escribe las mismas marcas que se pueden poner a mano, y el
        // texto dice dónde está el control para enseñarlo, no sustituirlo.
        'steps_repeat_title' => '¿Que estos pasos vuelvan cada vez?',
        'steps_repeat_body' => 'Vuelven sin marcar en cada repetición. Puedes cambiar cualquiera después con el ↻ de su fila.',
        'steps_repeat_count' => ':count pasos',
        'steps_repeat_yes' => 'Cada vez',
        'steps_repeat_no' => 'Sólo esta vez',
        // ── Si un paso vuelve con su tarea periódica ──────────────────
        // ⚠️ DOS ESTADOS, DOS FRASES: el icono es el mismo ↻ en ambos casos y
        // sólo cambia el color, así que el título es donde vive el dato para
        // quien no distinga los dos colores.
        'subtask_repeats_on' => 'Vuelve cada vez. Pulsa para que deje de hacerlo.',
        'subtask_repeats_off' => 'Sólo esta vez. Pulsa para que vuelva cada vez.',
        'subtask_repeats_failed' => 'No se ha guardado.',
        // ── El menú de filtro/orden de las subtareas, en el navegador ──
        'subtask_view' => 'Filtrar y ordenar subtareas',
        'filter' => 'Filtro',
        'hide_completed' => 'Ocultar completadas',
        'completed_last' => 'Completadas al final',
        'assigned_to_me' => 'Asignadas a mí',
        'sort' => 'Ordenar',
        'sort_manual' => 'Orden manual',
        'sort_assignee' => 'Asignado a',
        'sort_a_z' => 'De la A a la Z',
        'sort_z_a' => 'De la Z a la A',
        'sort_due' => 'Fecha límite',
        'sort_oldest' => 'De la más antigua a la más reciente',
        'sort_newest' => 'De la más reciente a la más antigua',
        'no_subtasks_match' => 'Ninguna subtarea coincide con estos filtros.',
        // ── Dividir en pasos, dibujado en el navegador ────────────────
        'break_into_steps' => 'Dividir en pasos',
        'personal_space' => 'Personal',
        'space' => 'Espacio',
        'quick_mine' => 'Solo las mías',
        'saved_view_unavailable' => 'Este espacio ya no ofrece la pantalla que abre esta vista.',
        'saved_view_overwrite_title' => '¿Sobrescribir ":name"?',
        'saved_view_overwrite_body' => 'Abrirá lo que hay ahora en pantalla en lugar de la disposición con la que se guardó.',
        'saved_view_delete_title' => '¿Eliminar ":name"?',
        'saved_view_delete_body' => 'El nombre y su disposición se olvidan. Ninguna tarea se toca.',
        'steps_review' => 'Pasos sugeridos',
        'steps_note' => 'Todavía no se ha guardado nada. Edita los que quieras, desmarca los que no, y luego añádelos.',
        'steps_add' => 'Añadir estos pasos',
        'steps_discard' => 'Descartar',
        'steps_more' => 'Sugerir más',
        'steps_keep' => 'Mantener este paso',
        'steps_edit' => 'Editar este paso',
        'steps_failed' => 'No se han podido sugerir pasos.',
        // ⚠️ DICE QUE LA LISTA SIGUE AHÍ: puede que algunos pasos ya se hayan
        // creado, y un panel que se cerrara con el error dejaría a quien lee
        // sin saber cuáles y sin nada que volver a pulsar.
        'steps_add_failed' => 'Algunos pasos no se han añadido. La lista sigue aquí.',
        // ⚠️ LA FILA DEL MENÚ CONTEXTUAL: nombra la PANTALLA, no el acto —
        // «enfocar esto» se leería como una prioridad.
        'open_in_focus' => 'Abrir en Enfoque',
        // ── El temporizador de enfoque, dibujado en el navegador ──────
        'focus_timer_focus_phase' => 'Enfoque',
        'focus_timer_break_phase' => 'Descanso',
        'focus_timer_done' => 'Sesión terminada.',
        'focus_timer_break_over' => 'Fin del descanso.',
        'focus_timer_note' => 'Temporizador de enfoque',
        // ⚠️ DICHO EN VOZ ALTA: quien activó la casilla cree que se está
        // registrando su tiempo, y un fallo silencioso es una hoja de horas a
        // la que le falta una tarde.
        'focus_timer_log_failed' => 'Esa sesión no se ha registrado.',
        // ⚠️ EL ÚNICO MENSAJE DE ERROR DE LA PÁGINA DE ENFOQUE, y dice lo que
        // NO ha pasado: aquí sólo hay una tarea, y quien pulsa Hecho y vuelve a
        // verla sin explicación no sabe si su trabajo ha quedado registrado.
        'focus_failed' => 'No se ha guardado. No ha cambiado nada.',
        // Los labels del Focus del teléfono, con una cuenta atrás
        'mobile_focus_until' => 'Enfoque hasta :time',
        'mobile_break_until' => 'Descanso hasta :time',
        'mobile_reminder_channel' => 'Recordatorios de tareas',
        'mobile_reminder_notifications_off' => 'Las notificaciones de :app están desactivadas: este recordatorio no puede sonar en este teléfono.',
        'mobile_reminder_open_settings' => 'Abrir Ajustes',
        'mobile_reminder_push_off' => 'Las notificaciones de recordatorios están desactivadas en tus ajustes de notificaciones: este no sonará.',
        'mobile_reminder_exact_off' => 'En este teléfono, los recordatorios pueden llegar con unos minutos de retraso.',
        'mobile_reminder_exact_allow' => 'Permitir la hora exacta',
        'focus_open_task' => 'Abrir la tarea',
        // ── La barra de pestañas y la navegación inferior del teléfono ──
        'mobile_tab_bar' => 'Barra de pestañas',
        'mobile_tab_bar_edit' => 'Editar',
        'mobile_tab_bar_max' => 'Número máximo de pestañas',
        'mobile_tab_bar_hidden' => 'Fuera de la barra',
        'mobile_tab_bar_full' => 'La barra está llena. Quita una para añadir otra.',
        'mobile_tab_bar_pinned' => 'Siempre la primera',
        'mobile_more' => 'Más',
        'mobile_settings' => 'Ajustes',
        'mobile_my_tasks' => 'Mis tareas',
        'mobile_tab_desc_home' => 'Tu día de un vistazo.',
        'mobile_tab_desc_mine' => 'Todo lo que tienes pendiente, ordenado y agrupado.',
        'mobile_tab_desc_inbox' => 'Lo que te necesita, y lo que no se guardó.',
        'mobile_tab_desc_search' => 'Encuentra cualquier tarea.',
        'mobile_tab_desc_boards' => 'Todos los tableros que puedes abrir.',
        'mobile_tab_desc_focus' => 'Una cosa a la vez, con un temporizador.',
        'mobile_tab_desc_settings' => 'Tu perfil, apariencia y dispositivos.',
        'mobile_tab_desc_notes' => 'Todas las notas, de todos los espacios.',
        'mobile_tab_desc_habits' => 'Tus hábitos, una marca al día.',
        'mobile_tab_desc_stats' => 'Lo que has terminado, y tus objetivos.',
        'mobile_tab_calendar' => 'Calendario',
        'mobile_tab_plan' => 'Planificar',
        'mobile_tab_desc_calendar' => 'Tu trabajo con fecha, por mes',
        'mobile_tab_desc_plan' => 'Reserva tiempo para tus tareas',
        'mobile_plan_day' => 'Día',
        'mobile_plan_day_empty' => 'Aún no hay nada planificado para este día. Toca una tarea en Pendientes para reservarle tiempo.',
        'mobile_plan_change_time' => 'Cambiar hora…',
        'mobile_plan_past_day' => 'Ese día ya pasó. Elige hoy o un día posterior.',
        'stats' => 'Estadísticas',
        // La página Sincronizar y el aviso de una línea de la Bandeja de entrada (móvil).
        'mobile_sync_lost_notice' => '{1} 1 cambio no se pudo guardar — Ver|[2,*] :count cambios no se pudieron guardar — Ver',
        'mobile_sync_lost_generic' => 'Un cambio no se guardó',
        'desktop_sync_lost_preferences' => 'Tus ajustes de idioma y región no se guardaron',
        'mobile_sync_lost_named' => '“:title” no se guardó',
        'mobile_sync_lost_unreachable' => 'Ya no formas parte de ese espacio de trabajo.',
        'mobile_sync_lost_exhausted' => 'Se intentó hasta que se agotaron los intentos.',
        'mobile_sync_lost_orphaned' => 'Hacía referencia a algo que ya no existe.',
        'mobile_sync_lost_refused' => 'El servidor lo rechazó.',
        'mobile_sync_nothing_waiting' => 'Todo está guardado.',
        // The mobile UX pass (`packages/ui/mobile-labels.ts`).
        'mobile_remind_me' => 'Recuérdamelo',
        'mobile_search_suggested' => 'Sugerencias',
        'mobile_move_left' => 'Mover a la izquierda',
        'mobile_move_up' => 'Subir',
        'mobile_move_down' => 'Bajar',
        'mobile_swipe_move' => 'Mover',
        'mobile_swipe_pin' => 'Fijar',
        'mobile_swipe_unpin' => 'Soltar',
        'mobile_display_on' => 'Mostrar, :count activos',
        'mobile_manage_view' => 'Gestionar “:name”',
        'mobile_reset_view' => 'Restablecer la vista',
        'mobile_layout' => 'Diseño',
        'mobile_display' => 'Mostrar',
        'mobile_no_tasks_match' => 'Ninguna tarea coincide con estos filtros.',
        'mobile_move_right' => 'Mover a la derecha',
        'mobile_publish_confirm' => 'Cualquiera con el enlace podrá ver este espacio.',
        'mobile_share_public_link' => 'Compartir enlace público',
        'mobile_archive_space_confirm' => '¿Archivar este espacio? Se oculta y se conserva todo su contenido.',
        'mobile_inbox_new' => 'Bandeja de entrada, :n nuevos',
        'mobile_workspace' => 'Espacio de trabajo',
        'mobile_workspaces' => 'Áreas de trabajo',
        'mobile_all_workspaces' => 'Todas las áreas de trabajo',
        'mobile_workspace_lens' => 'Área de trabajo: :name',
        // Una palabra por cada paso cerrado, por turnos.
        'focus_cheer_nice' => 'Bien.',
        'focus_cheer_one_down' => 'Uno menos.',
        'focus_cheer_good' => 'Muy bien.',
        'focus_cheer_onwards' => 'Adelante.',
        'focus_previous' => 'Tarea anterior',
        'feed_copied' => 'Dirección copiada',
        'feed_copy_failed' => 'No se ha podido copiar. Selecciona la dirección y cópiala a mano.',
        'settings_save_failed' => 'No se ha podido guardar. Comprueba la conexión e inténtalo de nuevo.',
        'invite_copied' => 'Enlace de invitación copiado',
        'invite_copy_failed' => 'No se ha podido copiar. Selecciona el enlace y cópialo a mano.',
        // ⚠️ ALSO AT THE TOP LEVEL, where Blade draws the same glyph. The
        // browser is only given this block: `task-create.js`, `list-inline.js`
        // and `task-drawer.js` (all three deleted 2026-09-18, round 5) used
        // to each paint a row's source link after a write the server did not
        // re-render; `ListHost.tsx` and `BoardHost.tsx` read this key as the
        // link's `aria-label` now, on an ordinary React re-render.
        'source_open' => 'Abrir la página de origen',
        // ⚠️ THE TASK DETAIL PANEL'S OWN SOURCE ROW (work surfaces page 10),
        // drawn in the browser and needing its own three: the empty box's
        // placeholder, the attach button beside it, and the remove control —
        // `source_remove` matches the top-level key of the same name
        // verbatim, the `search`/`trash_*` precedent for a sentence with two
        // readers.
        'source_placeholder' => 'Pega un enlace',
        'source_attach' => 'Adjuntar',
        'source_remove' => 'Quitar el enlace de origen',
        // La ✕ que toolbar-picker.js pone en la cabecera de cada panel.
        'close_panel' => 'Cerrar',
        'md_subtask_made' => "Subtarea creada: :title",
        'md_subtask_undo' => 'Deshacer',
        'md_files_still_uploading' => "Espera a que terminen de subirse los archivos.",
        'comment_empty' => 'Un comentario no puede estar vacío.',
        'md_subtask_needs_selection' => "Resalta las palabras que darán nombre a la subtarea.",
        'md_page_cancel' => "Cancelar",
        'md_page_save' => "Guardar",
        'md_page_discard_title' => "¿Descartar los cambios?",
        'md_page_discard' => "Descartar",
        'md_page_keep' => "Seguir editando",
        'md_page_hide_keyboard' => "Ocultar el teclado",
        'md_page_shared' => "Otras personas también pueden editar esta tarea. Si alguien cambia la descripción mientras escribes, tu guardado se detendrá para que ninguna de las dos versiones se pierda.",
        'md_comment_placeholder' => "Haz una pregunta o publica una actualización…",
        'md_notified_one' => ":a recibirá una notificación",
        'md_notified_two' => ":a y :b recibirán una notificación",
        'md_notified_three' => ":a, :b y :c recibirán una notificación",
        'md_notified_many' => ":a, :b y :count personas más recibirán una notificación",
        'md_comment_photo' => "Foto o vídeo",
        'md_comment_file' => "Archivo",
        'md_comment_files_max' => "Un comentario puede llevar como máximo :count archivos.",
        // ---- the trash screen. HERE AND NOT AT THE TOP LEVEL: window.t()
        // resolves against this group alone, so a key outside it renders as
        // its own name. Blade reads the two it also draws through dot
        // notation — __('app.js.trash_select_all') — rather than a second
        // copy, and TaskRuleViolation::taskNotPurgeable() reads
        // trash_cannot_purge the same way, so one sentence serves the
        // refusal and the screen that shows it.
        'trash_restored' => "Tarea restaurada.",
        'trash_kind_note' => 'Nota',
        'trash_deleted_notes' => 'Notas eliminadas',
        'trash_filter_all' => 'Todo',
        'trash_filter_tasks' => 'Tareas',
        'trash_filter_notes' => 'Notas',
        'trash_note_count' => '{0} notas|{1} nota|[2,*] notas',
        'trash_cannot_restore' => "Esta tarea no se puede restaurar.",
        'trash_purged' => "Eliminada definitivamente.",
        'saved_view_failed' => 'No se pudo guardar la vista.',
        'trash_cannot_purge' => "No se ha podido eliminar definitivamente esta tarea.",
        'trash_select_all' => "Seleccionar todo",
        'trash_select_none' => "Deseleccionar todo",
        'trash_bulk_restored' => ":count restauradas.",
        'trash_bulk_purged' => ":count eliminadas definitivamente.",
        'trash_bulk_partial' => ":done hechas, :missed sin cambios.",
        'trash_empty_all' => 'Vaciar la papelera',

        /*
         * ⚠️ TWO CHOICE STRINGS, PROJECTED WHOLE. The bin's count changes in
         * the browser after every act, so the sentence beside it has to be
         * chosen there — and `trans_choice` is a server function. What crosses
         * is Laravel's own `{0}|{1}|[2,*]` source, picked apart by `tChoice()`
         * in resources/js/web/t.ts. That covers the explicit-count and range
         * forms these three locales use and nothing else; a plural rule needing
         * more than that has to be chosen on the server and passed as a string.
         */
        'task_count_bare' => '{0} tareas|{1} tarea|[2,*] tareas',
        'trash_item_count' => '{0} elementos|{1} elemento|[2,*] elementos',

        /*
         * ⚠️ THE MASTHEAD'S OWN COUNT — see the English file for the whole
         * decision. `task_count` where the whole set was in hand,
         * `task_count_more` where `/mine` has paged and the true total is a
         * COUNT nobody ran.
         */
        'task_count' => '{0} Sin tareas|{1} 1 tarea|[2,*] :count tareas',
        'task_count_more' => '{0} Sin tareas|{1} :count+ tarea|[2,*] :count+ tareas',
        'notes_count' => '{0} Sin notas|{1} 1 nota|[2,*] :count notas',

        /*
         * El verbo del paginador — véase la nota en `lang/en/app.php`:
         * sustituye a la frase prestada `mine_truncated`, que se quedaba con
         * el recuento de la primera página incluso tras un append.
         */
        'fetch_more' => 'Cargar más tareas',

        /*
         * La frase del límite de visualización, compuesta por el cliente —
         * véase la nota en `lang/en/app.php`. Misma redacción que
         * `mine_truncated`: solo cambia quién la compone, porque tras un
         * append solo el cliente conoce el número de filas en pantalla.
         */
        'tasks_truncated' => 'Se muestran las primeras :count tareas. Acota la lista con un filtro o una búsqueda para ver las demás.',
        'trash_match_count' => '{0} coincidencias|{1} coincidencia|[2,*] coincidencias',

        /*
         * ⚠️ THESE EIGHTEEN ARE ALSO TOP-LEVEL KEYS IN THIS FILE, and the
         * duplication is deliberate rather than an oversight. The bin's
         * page was Blade and rendered them with `__()`; it is React now
         * and reads them through `PijuT`, which is fed by the `js` group
         * alone — while its masthead is STILL Blade until Phase 3 and
         * still reads `app.trash` and `app.trash_intro` server-side. One
         * sentence, two readers, and neither can see the other's group.
         *
         * `TranslationsAgreeTest` fails the build if a key in both groups
         * ever says two different things, which is the only real risk in
         * copying a string: `search` has been in both for far longer than
         * this and nothing was watching it.
         */
        'trash' => 'Papelera',
        'trash_search' => 'Busca en la papelera',
        'search_clear' => 'Vaciar la búsqueda',
        'trash_empty' => 'No se ha eliminado nada.',
        'trash_no_results' => 'En la papelera no hay nada que coincida con «:term».',
        'trash_intro' => 'Las tareas y notas eliminadas permanecen aquí :days días y después desaparecen definitivamente.',
        'trash_no_repeat' => 'Una tarea restaurada no vuelve a repetirse: su regla de repetición se eliminó al borrarla.',
        'trash_subtasks' => 'con :count subtarea(s)',
        'trash_deleted_by_you' => 'eliminada por ti',
        'trash_deleted_by' => 'eliminada por :name',
        'trash_expired' => 'A punto de desaparecer',
        'trash_days_left_one' => 'Último día',
        'trash_days_left' => 'quedan :count días',
        'trash_restore' => 'Restaurar',
        'trash_purge' => 'Eliminar definitivamente',
        'trash_select_row' => 'Seleccionar :title',
        'trash_selected' => 'seleccionadas',
        'trash_clear_selection' => 'Salir de la selección',

        'trash_bulk_none' => "No se ha podido hacer nada.",
        'trash_still_there' => "Quedan :count en la papelera.",
        'trash_confirm_purge' => '¿Eliminar definitivamente esta tarea?',
        'trash_purge_cost' => 'Sus subtareas y sus archivos adjuntos desaparecen con ella y no se podrán recuperar.',
        'trash_purge_go' => 'Eliminar definitivamente',
        'trash_confirm_purge_many' => '¿Eliminar definitivamente los elementos seleccionados?',
        'trash_purge_many_cost' => 'Sus subtareas y sus archivos adjuntos desaparecen con ellas y no se podrán recuperar.',
        'trash_confirm_empty' => '¿Vaciar la papelera?',
        'trash_empty_cost' => 'Todo su contenido se elimina definitivamente, archivos adjuntos incluidos, y no se podrá recuperar.',
        'trash_empty_go' => 'Vaciar la papelera',
        'saved_for_everyone' => 'Guardado. Quien en este espacio de trabajo no haya elegido verá esto.',
        'confirm_for_everyone' => '¿Hacer que sea la opción predeterminada para quien en este espacio de trabajo no haya elegido?',
        'confirm_for_everyone_go' => 'Hacerla predeterminada',
        // ---- time logging
        'no_time_logged' => 'Aún no hay tiempo registrado.',
        // ⚠️ THE TASK DETAIL PANEL'S OWN HEADING AND FORM (page 10). Two of
        // these — `time_logged`, `log_time` — also name top-level keys, and
        // say the same thing verbatim; the rest are the manual entry's own
        // placeholders and prompt, which only ever draw in the browser.
        'time_logged' => 'Tiempo registrado',
        'log_time' => 'Registrar',
        'time_note_placeholder' => 'Nota (opcional)',
        'time_minutes_placeholder' => 'Minutos',
        'time_date_placeholder' => 'Fecha',
        'time_placeholder' => '90, 1h30, 1.5h',
        'time_amount' => 'Cuánto tiempo',
        'time_date' => 'Día en que se hizo el trabajo',
        'time_note' => 'Qué hiciste (opcional)',
        'time_entry_delete' => 'Eliminar esta entrada de tiempo',
        'time_former_member' => 'Antiguo miembro',
        // A note sheet's own expand button (phone).
        'note_full_screen' => 'Abrir a pantalla completa',
        'note_exit_full_screen' => 'Salir de pantalla completa',
        'blocked_by_hint' => 'Esta tarea espera a estas: complétalas primero.',
        'blocking_hint' => 'Estas tareas esperan a esta: complétala y podrán empezar.',
        'blocked_by_none' => 'No hay nada que lo bloquee.',
        'time_amount_prompt' => '¿Cuántos minutos fueron?',
        'section_wip' => 'Tarjetas a la vez',
        'wip_none' => 'Sin límite',
        'wip_within' => ':count de :limit que esta columna quiere tener a la vez.',
        'wip_over' => 'Aquí hay :count, frente a los :limit que esta columna quiere tener a la vez. No se impide nada; terminar una suele costar menos que empezar otra.',
        'wip_n' => ':count a la vez',
        'live_one_waiting' => '1 actualización en espera',
        'live_many_waiting' => ':count actualizaciones en espera',
        'live_apply' => 'Mostrarlas',
        'task_is_gone' => 'Esa tarea ya no existe: alguien la borró.',
        'timer_discard' => 'Descartar',
        'timer_discard_sure' => '¿Descartarlo?',
        'timer_elsewhere' => 'en marcha en otra tarea',
        // The task detail panel's own clock state (page 10) — the same fact
        // `timer_elsewhere` states about a DIFFERENT task, said here about
        // this one's.
        'timer_running' => 'En marcha…',
        'timer_unattended' => 'Lleva mucho tiempo en marcha, así que no se rellena nada por ti. Di lo que realmente valió el trabajo.',
        'time_not_understood' => 'Introduce minutos, o algo como 1h30.',
        // ---- el cronómetro donde está el día, fase T2
        //
        // ⚠️ EL ÚNICO SITIO DE ESTA FUNCIÓN EN QUE EL NAVEGADOR COMPONE UNA
        // FRASE, y la compone con los parámetros de `window.t()`, no pegando
        // fragmentos. El servidor no puede escribirla: al dibujar una ficha no
        // sabe sobre qué OTRA tarea seguirá el cronómetro cuando alguien la
        // pulse, y la ficha tampoco.
        //
        // ⚠️ EL COSTE SE DICE ANTES DEL ACTO. "Para X y empieza aquí" sin los
        // minutos es la misma pulsación con la consecuencia callada: el
        // cronómetro que se para está a punto de convertirse en una fila de la
        // tabla que lee quien financia, y este es el único momento en que se le
        // enseña al lector lo que esa fila va a decir.
        'run_swap_title' => '¿Paro el otro cronómetro?',
        'run_swap_body' => ':title lleva :amount en marcha, y eso es lo que se registra al pararlo.',
        // ⚠️ `Páralo`, MASCULINO: lo que se para es *el cronómetro*. El femenino
        // solo cabría si se refiriera a la tarea, que no es lo que hace el botón.
        'run_swap_confirm' => 'Páralo y empieza aquí',
        // ⚠️ SE NIEGA EN VEZ DE ADIVINAR, la regla de `proposedMinutes()` dicha
        // al lector. Pasado el umbral el servidor no propone cifra alguna, así
        // que no hay nada honesto que una sola pulsación pueda registrar - y un
        // número verosímil es justo lo que aceptaría el mismo descuido que dejó
        // el cronómetro en marcha. El cronómetro sigue abierto y se salda donde
        // hay una casilla en la que escribir.
        //
        // ⚠️ NO NOMBRA NINGÚN NÚMERO DE HORAS: el umbral es
        // `TaskTimeService::RUNAWAY_HOURS` y una frase que lo repitiera sería
        // una segunda copia que mantener al día.
        'run_stop_unattended' => 'Ese cronómetro lleva demasiado tiempo en marcha para saldarlo de una sola pulsación. Abre la tarea y di lo que valió el trabajo.',
        // ⚠️ EL SUELO BAJO CADA LLAMADA, y existe porque el silencio al que
        // sustituye escondía un control roto entero: el botón Parar del cierre
        // del día le pasaba la pulsación a un portador sin cronómetro, recibía
        // un "no" callado y no enviaba nada, mientras el Descartar de al lado sí
        // funcionaba. Ahora debería ser inalcanzable desde todas las pantallas
        // - cada una entrega antes su propio cronómetro - y si se vuelve a
        // llegar aquí, lo dirá.
        'run_stop_gone' => 'Aquí ya no hay ningún cronómetro en marcha: puede que se haya parado en otra pestaña.',
        // ⚠️ OTRAS TRES QUE TAMBIÉN EXISTEN EN EL PRIMER NIVEL, por el motivo
        // exacto de `row_menu`: el grupo de controles que dibuja Blade lee
        // `app.run_start` y sus dos vecinas, y el mismo grupo se construye
        // para un bloque recién soltado en el calendario de hoy — tarea de
        // agenda.js hasta que fue borrado (round 3, `697834c1`), de
        // `RunChip.tsx` ahora — donde si no, solo una recarga daría el ▶.
        // window.t() resuelve solo dentro de
        // este bloque, así que sin las copias ese bloque recién soltado llevaría
        // etiquetas en inglés en todos los idiomas.
        'run_start' => 'Pon en marcha el cronómetro aquí',
        'run_stop' => 'Para el cronómetro',
        'run_discard' => 'Descarta el cronómetro',
        // Pausa/reanuda — ver la nota del mismo cambio en `lang/en/app.php`.
        'run_pause' => 'Pausa el cronómetro',
        'run_resume' => 'Reanuda el cronómetro',
        'due_today' => 'Hoy',
        'due_tomorrow' => 'Mañana',
        'due_this_weekend' => 'Este fin de semana',
        'due_next_monday' => 'El lunes que viene',
        'due_in_a_week' => 'Dentro de 7 días',
        'due_remove' => 'Quitar la fecha',
        'due_date' => 'Fecha de vencimiento',
        'duplicate_task' => 'Duplicar tarea',
        'create_follow_up' => 'Crear tarea de seguimiento',
        'add_task_above' => 'Añadir tarea encima',
        'add_task_below' => 'Añadir tarea debajo',
        'add_task_here' => 'Añadir tarea aquí',
        'follow_up_created' => 'Tarea de seguimiento creada.',
        'duplicate_created' => 'Tarea duplicada.',
        'made_open' => 'Abrirla',
        'mark_complete' => 'Marcar como completada',
        'mark_incomplete' => 'Marcar como pendiente',
        'convert_to' => 'Convertir en',
        'convert_subtask' => 'Subtarea',
        'convert_subtask_title' => 'Convertir en subtarea de…',
        'convert_note' => 'Nota',
        'convert_space' => 'Espacio',
        'open_task_details' => 'Abrir los detalles',
        'open_in_new_tab' => 'Abrir en una pestaña nueva',
        'open_in_new_window' => 'Abrir en una ventana nueva',
        'open_in_web_app' => 'Abrir en la app web',
        'link_menu' => 'Qué puedes hacer con este enlace',
        'copy_task_link' => 'Copiar el enlace',
        'copy_note_link' => 'Copiar el enlace de la nota',
        'link_copied' => 'Enlace copiado',
        'delete_task' => 'Eliminar tarea',
        'key_space' => 'Espacio',
        'confirm_milestone' => '¿Convertir esto en un hito?',
        'confirm_milestone_cost' => 'Un hito es una sola fecha, así que su fecha de inicio se borrará.',
        'confirm_milestone_go' => 'Convertir en hito',
        'confirm_note' => '¿Convertir esto en una nota?',
        'confirm_note_body' => 'Se convierte en una nota de este espacio, y la tarea va a la papelera.',
        'confirm_note_keeps' => 'Solo sobreviven el título y la descripción.',
        'confirm_note_loses' => 'Responsable, fechas, etiquetas y comentarios van a la papelera con la tarea. Los archivos se van con la nota.',
        'confirm_note_go' => 'Convertir en nota',
        // ⚠️ NOMBRA UNA CONCESIÓN DE ACCESO, algo que casi nada más en este
        // módulo hace: un espacio nuevo es privado de quien lo crea, y quien
        // tenga subtareas aquí debe entrar, o su trabajo acabará donde no
        // puede abrirlo. Dicho antes, no descubierto después.
        'confirm_space' => '¿Convertir esto en un espacio?',
        'confirm_space_body' => 'Donde estaba esta tarea nace un espacio nuevo, y la tarea va a la papelera.',
        'confirm_space_subtasks' => 'Sus subtareas pasan a ser las tareas del espacio y conservan todo lo suyo.',
        'confirm_space_grants' => 'Quien las tenga asignadas se añade al nuevo espacio.',
        'confirm_space_loses' => 'Los comentarios, archivos y etiquetas de ESTA tarea van a la papelera con ella.',
        'confirm_space_go' => 'Convertir en espacio',
        'note_menu' => 'Qué puedes hacer con esta nota',
        'note_labels' => 'Etiquetas',
        'note_move_to' => 'Mover a',
        'note_duplicate' => 'Duplicar nota',
        'note_move_to_space' => 'Mover a un espacio…',
        'note_move_to_space_title' => 'Mover la nota a',
        'note_to_task' => 'Convertir en tarea',
        'note_duplicated' => 'Nota duplicada',
        'note_moved' => 'Nota movida',
        'note_converted_to_task' => 'Convertida en tarea',
        'note_no_other_spaces' => 'No hay otro espacio que puedas editar en esta área de trabajo',
        'notes_unfiled' => 'Sin archivar',
        'notes_index_title' => 'Notas',
        'notes_index_empty' => 'Aún no hay notas en ninguno de tus espacios.',
        'notes_pick_space' => '¿En qué espacio va la nota?',
        'note_labels_none' => 'Este espacio aún no tiene etiquetas',
        'note_edited_by' => 'Última edición de :name',
        'note_gone_kept' => 'Esta nota fue eliminada. Tu texto sigue aquí.',
        'desktop_note_forked' => 'Otra persona modificó esta nota. Tu versión se guardó como copia.',
        'description_kept_as_comment' => 'Otra persona modificó esta descripción. Tu versión se guardó como comentario.',
        'note_restored' => 'Nota restaurada.',
        'note_download_rtf' => 'Descargar en formato RTF',
        'note_download_pending' => 'La nota todavía se está sincronizando. Vuelve a intentar la descarga en un momento.',
        'note_download_docx' => 'Descargar como Word (.docx)',
        'note_download_odt' => 'Descargar como OpenDocument (.odt)',
        'note_download_md' => 'Descargar en Markdown',
        'note_share' => 'Compartir',
        'note_share_publicly' => 'Compartir públicamente…',
        'note_print' => 'Imprimir la nota',
        'folder_download' => 'Descargar la carpeta',
        'note_folder_actions' => 'Acciones de la carpeta',
        'note_linked_from' => 'Enlazada desde',
        'note_label' => 'Etiqueta',
        'note_label_any' => 'Cualquier etiqueta',
        'note_by' => 'Editada por',
        'note_by_anyone' => 'Cualquiera',
        'note_pin' => 'Fijar arriba',
        'note_unpin' => 'Quitar de arriba',
        'note_open' => 'Abrir la nota',
        'note_postit' => 'Abrir como post-it',
        'postit_shade' => 'Plegar a la barra del título',
        'postit_unshade' => 'Desplegar',
        'postit_close' => 'Cerrar esta nota',
        'postit_failed' => 'No se ha podido abrir esa nota.',
        'postit_float' => 'Siempre visible',
        'postit_float_hint' => 'Mantener esta nota por encima de las ventanas de otras apps',
        'postit_colour_default' => 'Predeterminado (:name)',
        // ⌃⌥N's new note (a post-it): the root key's js copy, the name it starts with.
        'note_untitled' => 'Nota sin título',
        'quick_note_nowhere' => 'Todavía no hay un tablero donde guardar una nota.',
        'shortcut_quick_task' => 'Añadido rápido de tarea',
        'shortcut_quick_note' => 'Añadido rápido de nota',
        'shortcut_quick_clipboard' => 'Añadido rápido desde el portapapeles',
        'shortcuts_hint' => 'Atajos de teclado, desde cualquier app.',
        'shortcut_none' => 'Desactivado',
        'shortcut_recording' => 'Pulsa las nuevas teclas… (Esc para cancelar)',
        'shortcut_change' => 'Cambiar',
        'shortcut_turn_off' => 'Desactivar',
        'shortcut_taken' => 'Otra app ya usa :keys.',
        'shortcut_same' => ':keys ya lo usa otro de estos atajos.',
        'shortcut_modifier' => 'Usa dos de ⌃ ⌥ ⌘ (Ctrl, Alt, Win), o uno de ellos con ⇧ Mayús.',
        'shortcut_invalid' => ':keys no se puede usar como atajo.',
        'shortcut_reserved' => ':keys pertenece al menú de :app.',
        'shortcut_unavailable' => 'Los atajos desde cualquier app no están disponibles en este equipo.',
        'shortcut_unsaved' => 'No se pudo guardar el atajo. Inténtalo de nuevo.',
        'focus_alerts' => 'Avísame cuando termine una sesión o un descanso',
        'focus_alerts_on' => 'Activado',
        'focus_alerts_turn_on' => 'Activar',
        'focus_alerts_off' => 'Desactivado',
        'focus_alerts_hint' => 'Los ajustes del sistema aún pueden bloquear las notificaciones de :app.',
        'focus_alerts_failed' => 'No se pudo cambiar. Inténtalo de nuevo.',
        'note_delete' => 'Eliminar la nota',
        'note_confirm_delete' => '¿Eliminar esta nota?',
        // ---- la pantalla /notes del escritorio, extendida — copias js de
        // las claves raíz de arriba.
        'note_title' => 'Título',
        'note_title_placeholder' => '¿De qué trata?',
        'note_body' => 'Nota',
        'note_read_only' => 'Puedes leer este espacio, así que puedes leer sus notas. Escribir una requiere permisos de edición en el espacio.',
        'note_workspace' => 'Área de trabajo',
        'note_workspace_hint' => 'Dónde se guardará esta nota. Una nota se queda en el espacio de trabajo en el que se escribió.',
        'note_board_pick_filter' => 'Escribe para acotar esta lista…',
        'note_sort' => 'Orden',
        'note_sort_manual' => 'Como las habéis puesto',
        'note_sort_name' => 'Nombre, de la A a la Z',
        'note_sort_edited' => 'Editadas hace poco',
        'note_pinned_only' => 'Solo las notas fijadas',
        'note_shared_only' => 'Compartidas públicamente',
        'notes_search' => 'Buscar en las notas',
        'notes_clear' => 'Limpiar',
        'notes_empty_search' => 'Ninguna nota coincide con lo que has pedido.',
        'note_folder' => 'Carpeta',
        'note_folder_or_new' => 'o una carpeta nueva',
        'note_contents' => 'Contenido',
        'note_pick' => 'Elige una nota para leerla.',
        'note_pick_hint' => 'O empieza una nueva.',
        'confirm_title' => '¿Seguro?',
        'confirm_go' => 'Confirmar',
        'confirm_cancel' => 'Cancelar',

        // ---- la ventana que pide escribir una línea (prompt-dialog.js).
        'prompt_go' => 'Guardar',
        'prompt_create' => 'Crear',
        'prompt_copy' => 'Copiar',
        'prompt_add' => 'Añadir',
        'prompt_name' => 'Nombre',
        'prompt_link' => 'Enlace',
        'new_space_body' => 'Nace privado. Puedes dar acceso a otras personas desde sus ajustes.',
        'new_team_body' => 'Un equipo es un grupo al que puedes dar acceso a todo un espacio de una vez.',
        'prompt_workspace' => 'Área de trabajo',
        'section_name_label' => 'Nombre de la sección',
        'copy_task_link_body' => 'Tu navegador no lo ha aceptado. Está seleccionado: cópialo desde aquí.',
        'result_kind_note' => 'Nota',
        'result_kind_file' => 'Archivo',
        'folder_confirm_delete' => '¿Eliminar esta carpeta?',
        'folder_confirm_delete_cost' => 'Sus notas y subcarpetas suben un nivel.',
        'note_attach_file' => 'Adjuntar un archivo',
        'note_history' => 'Historial',
        'note_history_empty' => 'Aún no hay versiones anteriores.',
        'note_version_restore' => 'Restaurar esta versión',
        'note_version_restored' => 'Versión restaurada.',
        'note_save_as_template' => 'Guardar como plantilla…',
        'note_template_name' => 'Nombre de la plantilla',
        'note_from_template' => 'Desde plantilla',
        'note_from_template_menu' => 'Desde plantilla…',
        'notes_new_note' => 'Nueva nota',
        'notes_blank_note' => 'Nota en blanco',
        'notes_import_file' => 'Importar un archivo…',
        'notes_more' => 'Más',
        'notes_move_to_folder' => 'Mover a carpeta…',
        'notes_clear_all' => 'Borrar todo',
        'notes_hide_list' => 'Ocultar la lista',
        'notes_show_list' => 'Mostrar la lista',
        'notes_remove_filter' => 'Quitar filtro',
        'note_template_rename' => 'Renombrar la plantilla',
        'note_template_delete' => 'Eliminar la plantilla',
        'note_template_saved' => 'Guardada como plantilla.',
        'note_templates_empty' => 'Aún no hay plantillas. Guarda una nota como plantilla desde su menú.',
        'note_template_confirm_delete' => '¿Eliminar esta plantilla? Las notas creadas con ella se quedan.',
        'note_template_visible_hint' => 'Todos en este espacio de trabajo podrán usarla.',
        'note_templates_manage' => 'Gestionar plantillas…',
        'note_templates_title' => 'Plantillas de nota',
        'note_template_edit' => 'Editar la plantilla',
        'note_template_title_label' => 'Título de la nota',
        'note_template_body_label' => 'Contenido',
        'note_template_updated' => 'Plantilla guardada.',
        'folder_new_sub' => 'Nueva subcarpeta',
        'folder_move_to' => 'Mover a…',
        'folder_depth_limit' => 'Las carpetas solo pueden anidarse en tres niveles.',
        'note_editing_now' => ':name está editando',
        'note_changed_elsewhere' => ':name guardó cambios — los tuyos se conservarán como copia.',
        'note_changed_elsewhere_anon' => 'Alguien guardó cambios — los tuyos se conservarán como copia.',
        'note_changed_idle' => 'Esta nota se cambió en otro lugar — se actualiza cuando la dejes.',
        'note_ai_summarise' => 'Resumir',
        'note_ai_rewrite' => 'Reescribir',
        'note_ai_make_tasks' => 'Crear tareas desde esta nota',
        'note_ai_insert_top' => 'Insertar arriba',
        'note_ai_replace' => 'Reemplazar',
        'note_ai_menu' => 'IA',
        'note_ai_copy' => 'Copiar',
        'note_ai_copied' => 'Copiado',
        'note_ai_working' => 'Leyendo la nota…',
        'rephrase_improve' => 'Mejorar',
        'rephrase_shorten' => 'Acortar',
        'rephrase_grammar' => 'Corregir la gramática',
        'rephrase_warmer' => 'Más cercano',
        'rephrase_urgent' => 'Más urgente',
        'rephrase_formal' => 'Más formal',
        'rephrase_simpler' => 'Más sencillo',
        'note_backlinks' => 'Enlazada desde',
        'desktop_folder_name' => 'Nombre de la carpeta',
        'desktop_folder_new' => 'Nueva carpeta',
        'desktop_folder_add' => 'Añadir carpeta',
        'desktop_note_import' => 'Importar',
        'desktop_note_import_hint' => 'Markdown, Word o texto sin formato. Una nota por archivo.',
        'desktop_note_drop_hint' => 'Suelta para importar: Markdown, Word o texto sin formato, una nota por archivo.',
        'desktop_note_import_nothing' => 'Ahí no se pudo leer nada como nota.',
        'desktop_folder_rename' => 'Renombrar la carpeta',
        'desktop_folder_rename_save' => 'Renombrar',
        'desktop_folder_delete' => 'Eliminar la carpeta',
        'desktop_folder_cancel' => 'Cancelar',
        'desktop_sort_ascending' => 'Ascendente',
        'desktop_sort_descending' => 'Descendente',
        'desktop_sort_clear' => 'Quitar orden',
        'desktop_timer_recent' => 'Temporizadores recientes',
        'desktop_timer_search' => 'Buscar temporizadores recientes',
        'desktop_timer_clear' => 'Vaciar lista',
        'desktop_timer_recent_empty' => 'Aún no hay temporizadores recientes. Inicia el reloj de una tarea para añadirla aquí.',
        'desktop_timer_restart' => 'Iniciar temporizador: :title',
        'desktop_timer_remove' => 'Quitar de recientes: :title',
        'desktop_timer_idle' => 'Ningún cronómetro en marcha.',
        'desktop_timer' => 'Cronómetro',
        'desktop_run_presence' => 'El temporizador en marcha',
        'converted_to_note' => 'Ahora es una nota.',
        'converted_to_space' => 'Ahora es un espacio.',
        'no_parent_options' => 'Aquí no hay nada que pueda contener una subtarea.',
        'settings_for' => 'Configuración de :name',
        'open_in_page' => 'Abrir como página',
        'loading' => 'Cargando…',
        'search' => 'Buscar',
        'search_placeholder' => 'Buscar espacios, tareas, notas y archivos…',
        'type_task' => 'Tarea',
        // ⚠️ THE HEADING OF THE MENU'S PRIORITY FLYOUT, and its aria-label.
        // The four ranks below are the rows in it — the same four the
        // drawer's picker and the list's cell offer, read here as
        // `priority_` + the column value.
        'priority' => 'Prioridad',
        'priority_urgent' => 'Urgente',
        // ⚠️ LAS OTRAS TRES, añadidas para las fichas del añadido rápido.
        // La tarjeta solo recurre a "Urgente"; una ficha dice la que se haya
        // escrito, y a un idioma al que le faltaran tres le tocaría mostrar el
        // valor crudo de la columna — una palabra inglesa, en todos.
        'priority_low' => 'Baja',
        'priority_medium' => 'Media',
        'priority_high' => 'Alta',
        'schedule_invalid_time' => 'Introduce una hora entre 00:00 y 23:59.',
        'schedule_invalid_duration' => 'Introduce una duración de 5 a 1440 minutos.',
        'schedule_save_failed' => 'No se pudo guardar. Tus cambios siguen aquí; inténtalo de nuevo.',
        'schedule_use_value' => 'Usar este valor',
        'schedule_month_year' => ':month de :year',
        'schedule_month_1' => 'enero',
        'schedule_month_2' => 'febrero',
        'schedule_month_3' => 'marzo',
        'schedule_month_4' => 'abril',
        'schedule_month_5' => 'mayo',
        'schedule_month_6' => 'junio',
        'schedule_month_7' => 'julio',
        'schedule_month_8' => 'agosto',
        'schedule_month_9' => 'septiembre',
        'schedule_month_10' => 'octubre',
        'schedule_month_11' => 'noviembre',
        'schedule_month_12' => 'diciembre',
        'schedule_weekday_1' => 'lun',
        'schedule_weekday_2' => 'mar',
        'schedule_weekday_3' => 'mié',
        'schedule_weekday_4' => 'jue',
        'schedule_weekday_5' => 'vie',
        'schedule_weekday_6' => 'sáb',
        'schedule_weekday_7' => 'dom',
        'shared_task_unavailable' => 'Esta tarea ya no está disponible.',
        'shared_no_subtasks' => 'Aún no hay subtareas.',
        'shared_no_attachments' => 'Aún no hay archivos adjuntos.',
        'shared_attachments_read_only' => 'Los detalles de los archivos están disponibles. Esta app aún no permite abrir archivos.',
        'shared_edited' => 'Editado',
        'shared_open_file' => 'Abrir archivo',
        'shared_file_opening' => 'Abriendo…',
        'shared_file_open_failed' => 'No se pudo abrir el archivo.',
        'shared_file_gone' => 'Ese archivo ya no está.',
        'shared_file_refused' => 'Este teléfono no tiene permiso para abrir ese archivo.',
        'shared_file_unpaired' => 'Este teléfono ya no está vinculado.',
        'shared_file_share' => 'Compartir',
        'shared_file_no_preview' => 'Este tipo de archivo no se puede mostrar aquí. Compártelo para abrirlo en otra app.',
        'shared_file_remove' => 'Eliminar este archivo',
        'shared_file_remove_confirm' => 'Eliminarlo: no se puede deshacer',
        'shared_file_remove_failed' => 'No se pudo eliminar el archivo.',
        'shared_subtasks_count' => ':done de :total completadas',
        'shared_profile_language_hint' => 'El idioma de las pantallas compatibles, las páginas web y el correo.',
        'shared_profile_use_phone' => 'Usar la de este teléfono',
        'shared_notes_empty' => 'Aún no hay notas.',
        'shared_today_heading' => 'Hoy',
        'shared_today_empty' => 'No hay tareas para hoy.',
        'shared_waiting_heading' => 'Pendiente de ti',
        'shared_group_overdue' => 'Atrasadas',
        'shared_group_week' => 'Esta semana',
        'shared_group_later' => 'Más adelante',
        'shared_open_one' => ':count abierta',
        'shared_open_count' => ':count abiertas',
        'scope_all' => 'Todas las tareas',
        'scope_assigned' => 'Asignadas a mí',
        'scope_personal' => 'Tareas personales',
        'shared_mine_personal_unknown' => 'Tu propio espacio todavía no está en esta lista: este dispositivo aún no sabe cuál es.',
        'shared_mine_assigned_unknown' => 'Las tareas asignadas a ti todavía no están en esta lista: este dispositivo aún no sabe quién eres.',
        'shared_home_files_heading' => 'Últimos archivos',
        'shared_home_files_empty' => 'No se han añadido archivos últimamente.',
        'shared_home_mentions_heading' => 'Te mencionaron',
        'shared_home_mentions_empty' => 'Ningún comentario en este dispositivo te menciona. Las menciones en notas no se buscan aquí.',
        'shared_home_approvals_heading' => 'Esperando tu aprobación',
        'shared_home_approvals_empty' => 'No hay nada esperando tu aprobación.',
        'shared_home_approvals_heading_any' => 'Esperando aprobación',
        'shared_home_approvals_empty_any' => 'No hay nada esperando aprobación.',
        'shared_home_show_more_one' => 'Mostrar :count más',
        'shared_home_show_more_count' => 'Mostrar :count más',
        'task_row_pending' => 'Pendiente de sincronización',
        'task_row_read_only' => 'Solo lectura',
        'type_milestone' => 'Hito',
        'type_approval' => 'Aprobación',
        'approve' => 'Aprobar',
        'approval_approved' => 'Aprobado',
        'approval_changes_requested' => 'Cambios solicitados',
        'approval_rejected' => 'Rechazado',
        'new_label' => 'Nueva etiqueta…',
        'unassigned' => 'Sin asignar',
        // ⚠️ THE PICKER SEARCHES ONLY WHERE THERE IS SOMETHING TO SEARCH —
        // the rule the user set on 2026-09-10: a board with more than ten
        // members gets a search box over the faces, a smaller one just shows
        // them. Blade's own assignee menu has no box at all, so these two are
        // new wording rather than a port. Kept apart from `people_search` /
        // `people_no_match`, which are the drawer's WATCHER picker and say a
        // different thing ("who can see this task").
        'assignee_search' => 'Buscar a alguien…',
        'assignee_no_match' => 'Nadie con ese nombre.',
        'board_home' => 'Espacio principal',
        'board_make_home' => 'Convertir en espacio principal',
        'board_remove' => 'Quitar de este espacio',
        'board_added' => 'Añadido a :name',
        'board_removed' => 'Quitado de :name',
        'board_home_set' => ':name es ahora el espacio principal',
        'board_none_left' => 'No hay otro espacio al que añadirlo.',
        'board_no_match' => 'Ningún espacio con ese nombre.',
        'label_no_match' => 'Ninguna etiqueta con ese nombre.',
        'no_labels_add_below' => 'No hay etiquetas. Añade una abajo',
        'no_labels_in_space' => 'No hay etiquetas disponibles en este espacio',
        'labels_board' => 'Etiquetas del espacio',
        'labels_mine' => 'Mis etiquetas',
        'no_colleagues_in_space' => 'No hay compañeros disponibles en este espacio',
        'collaborators_need_space' => 'Agrega a un espacio primero para permitir agregar colaboradores',
        'board_confirm_assignee' => ':names ya no podrá ver esta tarea.',
        'board_remove_title' => '¿Quitarla de este espacio igualmente?',
        'board_remove_go' => 'Quitarla',
        'board_confirm_yes' => 'Quitar igualmente',
        'board_confirm_no' => 'Conservarla',
        'board_others' => '+:count más',
        // Las franjas plegables de la agenda del día y la etiqueta para
        // saltar al día — antes solo en el nivel raíz (`:1270-1273`, `:1312`),
        // fuera del alcance del teléfono. Las mismas palabras, copiadas.
        'show_earlier_hours' => 'Horas anteriores',
        'hide_earlier_hours' => 'Ocultar las horas anteriores',
        'show_later_hours' => 'Horas posteriores',
        'hide_later_hours' => 'Ocultar las horas posteriores',
        'open_day' => 'Abrir :date',
        'place_where' => 'Dónde mostrarlo',
        'place_split' => 'Vista dividida',
        'place_side' => 'Panel lateral',
        'place_centre' => 'Centrado',
        'place_window' => 'Ventana',
        'place_page' => 'Abrir como página',
        'drawer_resize' => 'Arrastra para redimensionar el panel',
        // La frase que el panel muestra mientras está PREPARADO — abierto,
        // acoplado y vacío. Mismas palabras que la clave de nivel superior.
        'drawer_pick_a_task' => 'Selecciona una tarea para verla',
        'add_to_board' => 'Añadir a un espacio',
        'section' => 'Sección',
        'section_unknown' => 'Sección que no está en este espacio',
        'board_name' => 'Nombre del espacio',
        'include_subtasks' => 'Incluir subtareas',
        'personal_task' => 'Tarea personal',
        'due' => 'Vence',
        'completed' => 'Completada',
        'reopen' => 'Reabrir',
        // El botón de orden de comentarios y actividad. La palabra es el
        // ESTADO: qué extremo del historial está arriba.
        'oldest_first' => 'Más antiguos',
        'newest_first' => 'Más recientes',
        'sort_order' => 'Orden: :order primero',
        // La búsqueda de la sección de campos, que solo aparece en un
        // espacio con suficientes campos como para perderse en ellos.
        'search_fields' => 'Buscar campos…',
        'add_people' => 'Personas en esta tarea',
        'people_search' => 'Añadir a alguien…',
        'people_no_match' => 'Nadie con ese nombre puede ver esta tarea.',
        // La palabra sobre la lista corta con la que se abre el popover:
        // a quién ha puesto quien lee en una tarea últimamente, en
        // cualquier espacio. Dice QUÉ son las filas de debajo: sin ella,
        // un puñado de caras se lee como «las personas que pueden ver esta
        // tarea», que es lo que produce la búsqueda de abajo y una
        // afirmación distinta.
        'people_recent' => 'Añadidos recientemente',
        // El popover Acceso: quién puede leer esta tarea, y a través de qué
        // espacios. Ahora `TaskDetailView.tsx` dibuja todo — título,
        // advertencia, los dos botones del pie y las filas — leyendo siempre
        // `tasks.js.*`. Antes, Blade dibujaba título/advertencia/botones y
        // task-drawer.js las filas, hasta que el round 5 (18-09-2026) lo
        // borró.
        //
        // ⚠️ `access_partial` SE MUESTRA SIEMPRE, haya o no algo oculto. La
        // lista solo contiene los espacios que quien lee puede ver, y una
        // advertencia que apareciera solo cuando hay algo que ocultar sería
        // justo la revelación que quiere evitar.
        // El diálogo de fusión — ahora `MergeDialog` de `TaskDialogs.tsx`,
        // leyendo siempre `tasks.js.*`. Antes Blade dibujaba el marco y
        // task-drawer.js los números, hasta que ambos desaparecieron con el
        // round 5 (18-09-2026).
        //
        // ⚠️ `merge_bin_note` SE MUESTRA SIEMPRE, no solo cuando hay una
        // conversación que perder: restaurar la tarea absorbida devuelve el
        // título y el historial pero no los comentarios, y es lo único de una
        // fusión que no se deduce de los números de arriba.
        'merge_duplicate' => 'Fusionar un duplicado…',
        'merge_search' => 'Busca el duplicado…',
        'merge_no_match' => 'Ninguna tarea con ese nombre puede fusionarse con esta.',
        'merge_sentence' => '«:absorbed» se vaciará en «:survivor» y pasará a la papelera.',
        'merge_bin_note' => 'Restaurarla después devuelve la tarea, no la conversación.',
        'merge_swap' => 'Conservar «:title» en su lugar',
        'merge_back' => 'Elegir otra',
        'merge_confirm' => 'Fusionar',
        'merge_nothing_moves' => 'Nada que mover: está vacía.',
        'merge_done' => 'Fusionadas. Se movieron: :count.',
        'merge_failed' => 'No se pudieron fusionar estas dos.',
        'merge_comments' => ':count comentario|:count comentarios',
        'merge_attachments' => ':count archivo|:count archivos',
        'merge_subtasks' => ':count subtarea|:count subtareas',
        'merge_minutes' => ':count registradas',
        'merge_labels' => ':count etiqueta|:count etiquetas',
        'merge_fields' => ':count respuesta de campo|:count respuestas de campo',
        'merge_followers' => ':count persona siguiendo|:count personas siguiendo',
        'merge_spaces' => ':count espacio|:count espacios',
        'merge_dependencies' => ':count dependencia|:count dependencias',
        'merge_recurrence_stops' => 'Su repetición se detendrá.',
        'access' => 'Quién puede verla',
        'access_title' => 'Quién puede ver esta tarea',
        'access_partial' => 'Los espacios que no puedes ver no se listan aquí.',
        'access_readers' => ':count con acceso de lectura',
        'access_none' => 'Esta tarea no está en ningún espacio que puedas ver.',
        'access_failed' => 'No se pudo leer quién puede verla.',
        'space_access_failed' => 'No se pudo leer quién puede ver este espacio.',
        'space_settings_failed' => 'No se pudieron abrir los ajustes.',
        'space_saved' => 'Guardado',
        'space_name_needed' => 'Un espacio necesita un nombre.',
        'space_role_owner' => 'Propietario',
        'space_role_editor' => 'Editor',
        'space_role_commenter' => 'Comentarista',
        'space_role_viewer' => 'Lector',
        'space_share_off' => 'Quitar de la lista',
        'space_shared_partly' => 'El espacio se creó, pero :count de los equipos y personas indicados no se pudieron añadir.',
        'people_leave' => 'Salir de esta tarea',
        'people_remove' => 'Quitar a :name',
        'no_field_matches' => 'Ningún campo con ese nombre.',
        'no_team' => 'Sin equipo',
        'no_comments' => 'Sin comentarios.',
        'comment_pin' => 'Fijar arriba',
        'comment_unpin' => 'Dejar de fijar',
        'comment_pinned' => 'Fijado',
        'comment_pinned_by' => 'Fijado por :name',
        'personal_note' => 'Nota personal',
        'personal_note_hint' => 'Solo tú puedes verla',
        'comment_copy_link' => 'Copiar el enlace al comentario',
        'comment_link_copied' => 'Enlace copiado',
        'comment_link_copy_failed' => 'No se ha podido copiar el enlace. Abre el comentario como página y copia la dirección de la barra.',
        'comment_more' => 'Más',
        'comment_add_reaction' => 'Añadir una reacción',
        // The task detail panel's own two (page 10): the caption over a
        // comment's mention list, and the name drawn in place of one whose
        // author account no longer resolves.
        'comment_mentioned' => 'Mencionados',
        'comment_unknown_author' => 'Usuario eliminado',
        'comment_edit_save' => 'Guardar',
        'comment_edit_cancel' => 'Cancelar',
        'comment_reacted_by' => ':names ha reaccionado con :emoji',
        'comment_reacted_and_more' => ':names y :count más',
        'timeline_capped' => 'Solo se muestran las últimas :count entradas.',
        'someone_typing' => ':names está escribiendo…|:names están escribiendo…',
        'someone_editing_description' => ':names está editando la descripción…|:names están editando la descripción…',
        'delete_field_confirm' => '¿Eliminar este campo?',
        'delete_field_cost' => 'Sus respuestas se van con él, en todas las tareas.',
        'choices_gone_confirm' => '¿Guardar este cambio en las opciones?',
        'choices_gone_body' => 'Quitar o renombrar una opción la borra de todas las tareas que la habían elegido.',
        'choices_gone_go' => 'Guardar',
        'select_needs_choices' => 'Una lista necesita al menos una opción.',
        'when_today' => 'Hoy',
        'when_tomorrow' => 'Mañana',
        'when_yesterday' => 'Ayer',
        // ⚠️ La mitad del navegador de tasks.days_late — ver el archivo inglés.
        'days_late' => ':count día de retraso|:count días de retraso',
        // The foot of the front page, whose label swaps as the mode does.
        'home_customise' => 'Personalizar',
        'space_card_refused' => 'Ese espacio ya no está disponible para ti.',
        'home_arrange_done' => 'Listo',
        'home_reset_confirm' => '¿Restablecer los widgets?',
        'home_reset_body' => 'Cada widget vuelve a donde estaba, incluidos los que has quitado, y las tarjetas de espacio apuntan a los espacios que has fijado. Tus enlaces rápidos no se tocan.',
        'home_reset_go' => 'Restablecer',
        'home_reset_links_confirm' => '¿Restablecer los enlaces rápidos?',
        'home_reset_links_body' => 'La barra vuelve a los enlaces con los que se empieza, incluidos los que has quitado. Tus widgets no se tocan.',
        // ⚠️ LA REDIBUJA EL NAVEGADOR — ver el archivo inglés.
        'home_link_empty' => 'Sin enlaces rápidos. Pulsa Personalizar para volver a ponerlos.',
        // ⚠️ NO PIPE HERE. window.t() substitutes `:params` and does NOT
        // select a plural form — a `one|many` string would reach the toast
        // with the pipe in it. The colon form needs no agreement.
        'shift_done' => 'Reprogramadas: :count',
        'delete_space_confirm' => '¿Eliminar este espacio y todo lo que contiene?',
        'space_template_saved' => 'Plantilla guardada.',
        'space_template_deleted' => 'Plantilla eliminada.',
        'delete_template_confirm' => '¿Eliminar esta plantilla?',
        'use_space_template' => 'Usar plantilla',
        'delete_space_body' => 'Archivarlo lo conserva y lo oculta.',
        'follow' => 'Seguir',
        'following' => 'Lo sigues',
        'edit' => 'Editar',
        'confirm_move_space' => '¿Mover esta tarea a otro espacio?',
        'confirm_move_space_cost' => 'Pierde su sección y su posición, y sus subtareas van con ella.',
        'confirm_move_space_go' => 'Mover',
        'add_description' => 'Añadir una descripción…',
        'add_label' => 'Añade una etiqueta…',
        'label_name' => 'Nombre de la etiqueta',
        'colour' => 'Color',
        'create_label_named' => 'Crear “:name”',
        'label_already_here' => 'Ya está en esta tarea',
        'assignee_short' => 'Responsable',
        'assignee' => 'Responsable',
        'assigned_to' => 'Asignada a',
        'collaborators' => 'Colaboradores',
        'add_collaborator' => 'Añadir colaborador',
        'link_address' => 'Dirección',
        'no_description' => 'Sin descripción.',
        'remove_label' => 'Quitar la etiqueta',
        'delete' => 'Eliminar',
        'uploading' => 'Subiendo…',
        'delete_section_confirm' => '¿Eliminar esta sección?',
        'delete_section_cost' => 'Sus tareas pasan a Sin sección.',
        'delete_label_confirm' => '¿Eliminar esta etiqueta?',
        'delete_label_cost' => 'Se quita de todas las tareas que la llevan.',
        // ⚠️ LAS MISMAS DOS PALABRAS DE LA PÁGINA, repetidas en este grupo
        // porque window.t() resuelve solo aquí — los encabezados <optgroup>
        // del selector de dependencias se dibujan en el navegador.
        'unsectioned' => 'Sin sección',
        'section_pick_hint' => ':name — haz clic para cambiarla',
        'subtasks' => 'Subtareas',
        'blocked_by_add' => 'Añade algo a lo que deba esperar…',
        'depends_removed' => 'Ya no está bloqueado por eso',
        'depends_remove' => 'Quitar este bloqueo',
        'depends_cycle' => 'Eso crearía un bucle',
        // ⚠️ THE TASK DETAIL PANEL'S OWN TWO HEADINGS (page 10), matching
        // `blocked_by`/`blocking` at the top level verbatim — the same
        // sub-labels the old drawer already draws over these two lists,
        // never "Blocked by"/"Blocking". `dependency_add`/`dependency_remove`
        // are new: a generic ⊕/✕ pair shared by both sections, where the old
        // drawer's own add is one direction only and its other has none.
        'dependency_blocked_by' => 'Bloqueado por',
        'dependency_blocking' => 'Bloquea',
        'dependency_add' => 'Añadir',
        'dependency_remove' => 'Quitar',
        'depends_blocked_confirm' => 'Todavía está bloqueado por :count tarea sin terminar.|Todavía está bloqueado por :count tareas sin terminar.',
        'confirm_complete_title' => '¿Completarla igualmente?',
        'confirm_complete_go' => 'Completar',
        'depends_blocked_row' => 'Bloqueado por algo sin terminar',
        // La misma frase que `blocked_flag` arriba — ver lang/en/app.php.
        'blocked_flag' => 'Bloqueado por :count tarea sin terminar|Bloqueado por :count tareas sin terminar',
        'gantt_subtasks_deeper' => '{1} 1 más dentro|[2,*] :count más dentro',
        'gantt_summary_of' => 'Abarca sus subtareas',
        'gantt_links_undrawn' => '{1} 1 enlace que no se dibuja aquí|[2,*] :count enlaces que no se dibujan aquí',

        /*
         * ⚠️ TWO MORE ROW/HEADING WORDS THE `js` GROUP WANTED. Work surfaces
         * page 11 draws both in the browser: `done_section` is the tooltip on a
         * section heading's done flag (`list.blade.php:909`), and `sections`
         * names the static section chip a `/mine` row wears for a board the
         * reader does not arrange (`list-row.blade.php:426`'s
         * `aria-label="{{ __('app.sections') }}: {name}"`) — which that
         * partial's own comment calls "the only place the section is written
         * at all" on this page. Both were top-level keys only, and a `js` key
         * missing from all three locales renders as its own name with every
         * test still green.
         */
        'done_section' => 'Completa las tareas que se sueltan aquí',
        'sections' => 'Secciones',

        /*
         * ⚠️ THE WORKSPACE LENS'S TWO SENTENCES, so a React toolbar can say
         * them. `app.partials.workspace-lens` composes both server-side from
         * `request()->query()`; work surfaces page 11 rebuilds that strip in
         * the browser (the wire ships `workspaceLens`/`workspaces`, not a
         * finished note), so the words have to be reachable from there. Both
         * were top-level keys only, and `t()` renders a missing one as its own
         * name with every suite still green — which is what "Showing :name
         * only." was about to become on screen.
         */
        'workspace_lens_narrowed' => 'Solo se muestra :name.',
        'workspace_lens_clear' => 'Mostrar todas las áreas de trabajo',

        /*
         * ⚠️ A CHECKBOX FIELD'S TWO WORDS, so a custom column can say "Yes"
         * rather than "1". Work surfaces page 11: `field-cell.blade.php` draws
         * a templated field through `TaskFieldService::display()`, which
         * returns the raw value for text/number/select — correct, those ARE
         * their own display value — and swaps a checkbox's `'0'`/`'1'` for
         * these two. The wire ships `fieldValues` raw (one string per answer,
         * not one rendered sentence per cell), so the swap happens in the
         * browser and the words have to be reachable from there. Both were
         * top-level keys only, and a `js` key missing from all three locales
         * renders as its own name with every test still green.
         */
        'field_yes' => 'Sí',
        'field_no' => 'No',

        /*
         * ⚠️ FOUR ROW WORDS THE `js` GROUP WAS MISSING, and `on_boards` is the
         * one that shows it was an oversight rather than a decision: its exact
         * sibling `blocked_flag` — the other count-bearing chip on the same
         * list row — has been here all along. Work surfaces page 11 needs all
         * four in the browser because `/mine`'s React list draws the shared-board
         * badge, the repeat chip, the promoted-parent chip and the "only me"
         * visibility cell itself, and a `js` key missing from all three locales
         * renders as its own name with every test still green.
         *
         * The COLUMN HEADINGS this row also needs (`tasks`, `task_visibility`,
         * `workspace`) are deliberately NOT here: they arrive already translated
         * on `columns[].label` from App\Services\Mine\MineScreen, which is
         * where a sentence that cannot change before the server speaks again
         * belongs.
         */
        'repeat' => 'Repetir',
        'on_boards' => '{1} En 1 espacio|[2,*] En :count espacios',
        'subtask_of' => 'Subtarea de :name',
        'visibility_only_me' => 'Solo yo',
        'saving' => 'Guardando…',
        'saved' => 'Guardado',
        'save_failed' => 'No se pudo guardar',
        'timeline_view' => 'Cronograma',
        'gantt_view' => 'Gantt',

        // Un cambio que no salió del dispositivo. Ver web/offline/offline.ts:
        // PijuT sustituye :count pero no conoce la forma `|` de
        // Laravel, así que el script separa las dos mitades.
        'outbox_pending' => ':count cambio guardado en este dispositivo, esperando la red.|:count cambios guardados en este dispositivo, esperando la red.',
        'outbox_parked' => ':count cambio espera a que inicies sesión de nuevo.|:count cambios esperan a que inicies sesión de nuevo.',
        'outbox_refused' => ':count cambio no se pudo guardar y se descartó.|:count cambios no se pudieron guardar y se descartaron.',
        // ⚠️ LO QUE DICE EL PANEL EN LUGAR DE "Guardado" cuando el cambio solo
        // está en la cola. Las tres líneas de arriba son la píldora, que habla
        // por toda la cola; esta es la línea de estado bajo el panel que se
        // está mirando, y "Guardado" sobre un cambio que no salió del
        // dispositivo es la frase con la que alguien cierra el portátil.
        'outbox_saved_here' => 'Guardado en este dispositivo, esperando la red.',
        // ⚠️ LA PALABRA SIGUIÓ AL COMPORTAMIENTO. Antes era `outbox_dismiss`
        // — "Descartar" — en una pulsación que tiraba el trabajo de quien lee.
        // Ahora abre el panel: un control que dice "Descartar" no puede ser el
        // que tira algo que nadie ha visto todavía.
        'outbox_review' => 'Revisa lo que no se guardó',

        // El panel que abre esa pulsación: qué se rechazó, qué hay ahora en el
        // servidor y las dos respuestas posibles. Ver web/offline/offline.ts.
        'conflict_tray_title' => 'Cambios que no se guardaron',
        'conflict_tray_close' => 'Cerrar',
        // De qué escritura se trata: la acción y luego la tarea — o, para una
        // tarea que nunca se creó, el título escrito en el compositor.
        'conflict_task' => 'Tarea n.º :id',
        'conflict_act_complete' => 'Completar',
        'conflict_act_reopen' => 'Reabrir',
        'conflict_act_create' => 'Crear',
        'conflict_act_move' => 'Mover',
        'conflict_act_delete' => 'Eliminar',
        'conflict_act_edit' => 'Una edición',
        'conflict_yours' => 'Escribiste',
        'conflict_theirs' => 'Ahora en el servidor',
        // Un campo vacío se dice con palabras: como cadena vacía parecería un
        // fallo de la pantalla y no una respuesta.
        'conflict_empty' => '(vacío)',
        'conflict_keep_mine' => 'Quedarme con lo mío',
        'conflict_keep_theirs' => 'Quedarme con lo suyo',
        'conflict_kept_mine' => 'Tu valor se guardó.',
        'conflict_kept_theirs' => 'Te quedaste con el valor del servidor.',
        'conflict_sending' => 'Enviando…',
        'conflict_send_failed' => 'No se pudo enviar. Sigue aquí.',
        'conflict_moved_again' => 'Cambió otra vez mientras decidías.',
        // Las dos mitades, como en las tres de la píldora: las separa el script.
        'conflict_applied' => 'Se guardó :count campo más de este cambio.|Se guardaron :count campos más de este cambio.',
        // Los dos rechazos sin veredicto por campo: uno que el servidor negó y
        // otro que nunca llegó a responderse.
        'conflict_exhausted' => 'Esto nunca llegó al servidor y la cola dejó de intentarlo.',
        'conflict_refused' => 'El servidor no aceptó este cambio.',
        'conflict_forget' => 'Dejarlo ir',
        'conflict_discard_hint' => 'Nada de lo que queda en esta lista se guardó. Si lo descartas, se pierde para siempre.',
        'conflict_discard_all' => 'Descartar :count cambio|Descartar :count cambios',

        // Las columnas a las que el panel sabe poner nombre. Cualquier otra se
        // dibuja con el nombre de la columna: un mapa que tuviera que estar
        // completo estaría mal, en silencio, la semana en que se añada una
        // columna. Las columnas con ids quedan fuera a propósito: `assigned_to`
        // entra en conflicto como dos números, y llamarlo "Responsable"
        // plantearía una pregunta que la respuesta no puede resolver.
        'conflict_field_title' => 'Título',
        'conflict_field_description' => 'Descripción',
        'conflict_field_priority' => 'Prioridad',
        'conflict_field_due_date' => 'Fecha de vencimiento',
        'conflict_field_due_time' => 'Hora',
        'conflict_field_start_date' => 'Fecha de inicio',
        'conflict_field_duration_minutes' => 'Duración',
        'conflict_field_source_url' => 'Enlace de origen',

        // El banner en una página servida desde la caché del service worker.
        // Ver tasks/offline-view.js.
        'offline_banner' => 'Estás sin conexión. Lo que cambies aquí se guarda en este dispositivo y se envía al volver la red.',
        'offline_limit' => 'Las páginas que no has abierto no están aquí: ábrelas antes de perder la señal.',
        'offline_age_now' => 'Esta página es como el servidor la envió por última vez.',
        'offline_age_minutes' => 'Esta página es de hace unos minutos.',
        'offline_age_hours' => 'Esta página es de hace unas horas.',
        'offline_age_days' => 'Esta página es de hace más de un día.',
        // ⚠️ SOMEBODY ELSE'S EDIT, ARRIVING WHILE THE PANEL IS OPEN. The
        // panel (`TaskSurface.tsx`, the drawer's successor since round 5,
        // 2026-09-18) re-fetches the task when live.js hears that a board it
        // is on moved, so prose can change under a reader who did nothing —
        // this is the line that tells them why, and it must not read as
        // their own save.
        'live_updated' => 'Actualizada por un compañero',
        // And the same pull refused. Deliberately not save_failed: the reader
        // saved nothing, and being told a save failed sends them looking for
        // work of their own to redo.
        'live_refresh_failed' => 'No se pudo actualizar esta tarea',
        // ⚠️ LA OTRA MITAD DEL PLAZO DE UNA FILA. schedule-cell.js PIDE la
        // tarea antes de abrir el panel "cuándo" sobre una fila de la lista —
        // una celda sabe un día y el panel guarda cinco campos — así que la
        // pulsación tiene su propio fallo, antes de intentar guardar nada.
        'load_failed' => 'No se pudo cargar',
        'duration_unit_hour' => 'h',
        'duration_unit_minute' => 'min',

        // Arrastrar una barra — una tarea que dura varios días — o uno de sus
        // extremos. Lo hacía calendar-span.js, hasta que fue borrado
        // (`b2aced05`); ver `web/app/mine/spanDrag.ts` ahora, que lo
        // porta línea por línea (lo dice su propio docblock, al principio del
        // archivo).
        'span_move_failed' => 'No se pudo mover',
        // Arrastrar una barra a una hora de un día que solo atraviesa —
        // condición propia de agenda.js hasta que fue borrado (round 3,
        // `697834c1`); ver `agendaDrag.ts` ahora.
        'span_not_on_a_clock' => 'El trabajo que dura varios días se planifica desde la propia tarea.',

        // ---- franjas horarias, desde que la agenda las dibuja vivas (fase 4).
        //
        // ⚠️ `time_block` ESTA AQUI ADEMAS DE EN EL NIVEL SUPERIOR, como ya
        // hacen `row_menu` y `new_task`: el interruptor del compositor se
        // construye en JavaScript, y window.t() solo lee este bloque.
        'time_block' => 'Franja',
        'time_block_new' => 'Nueva franja',
        // El grupo de los dos botones sobre el campo del compositor, para
        // quien no puede ver cual de los dos esta encendido.
        'compose_mode' => 'Qué crea esto',
        // ---- el menú contextual sobre una franja. Tiene filas propias,
        // porque una franja no es una tarea: sin prioridad, sin responsable,
        // sin panel. Marcarla como hecha no dice nada de la tarea que
        // planifica — la única excepción es la fila de abajo, que lo dice a
        // propósito.
        'time_block_done' => 'Completada',
        'time_block_mark_done' => 'Marcar como hecha',
        'time_block_mark_undone' => 'Marcar como no hecha',
        // La unica fila de este panel que toca la tarea. Solo se dibuja donde
        // la franja lleva `data-block-task-do`: la tarea sigue existiendo, no
        // esta completada, y quien lee puede editarla.
        'time_block_mark_done_complete' => 'Marcar como hecha y completar la tarea',
        'time_block_task_complete_failed' => 'Franja marcada como hecha, pero la tarea no se pudo completar.',
        // Solo se dibuja donde la franja lleva `data-block-open` - una franja
        // libre no tiene tarea, y una tarea que quien lee ya no ve no tiene
        // enlace.
        'time_block_open_task' => 'Abrir la tarea',

        // ---- Un evento de Google Calendar, que dejó de ser un enlace.
        'event_open_details' => 'Abrir la reunión',
        'event_open_google' => 'Abrir en Google Calendar',
        'event_hide' => 'Ocultar del calendario',
        'event_show' => 'Mostrar en el calendario',
        'event_hidden_note' => 'Oculta: se sigue dibujando, atenuada, porque esa hora sigue ocupada.',
        'event_all_day' => 'Todo el día',
        'event_calendar' => 'Calendario',
        // ── El panel Organizar (plan de scroll del calendario, decisión E) ─
        'arrange_tasks' => 'Organizar tareas',
        'arrange' => 'Organizar',
        'arrange_list' => 'Lista',
        'arrange_priority' => 'Prioridad',
        'arrange_all_lists' => 'Todas las listas',
        'arrange_no_date' => 'Sin fecha',
        'arrange_filter' => 'Filtrar',
        'arrange_overdue' => 'Vencidas',
        'arrange_hide_hierarchy' => 'Ocultar jerarquía de tareas',
        'arrange_hide_completed' => 'Ocultar tareas completadas',
        'event_organiser' => 'Organizada por',
        'event_where' => 'Dónde',
        'event_call' => 'Unirse a la llamada',
        'event_notes' => 'Notas',
        'event_guests' => 'Invitados',
        'event_guests_some' => ':shown de :count mostrados',
        'event_you' => 'tú',
        'event_optional' => 'opcional',
        'event_reply_accepted' => 'Asiste',
        'event_reply_declined' => 'No asiste',
        'event_reply_tentative' => 'Quizá',
        'event_reply_needsaction' => 'Sin respuesta',
        'event_attachments' => 'Adjuntos',
        'event_load_failed' => 'No se ha podido abrir la reunión. Puede que haya salido de los seis meses que guarda este calendario.',
        'preview_file' => 'Vista previa del archivo',
        'download_file' => 'Descargar el archivo',
        'time_block_remove' => 'Quitar',
        'time_block_remove_confirm' => '¿Quitar esta franja?',
        'time_block_remove_body' => 'La tarea queda intacta: solo se va el tiempo que le habías reservado.',
        // ---- las filas de la serie y el editor de la repetición, fase A2.
        // Se dibujan solo donde el servidor puso `data-block-recurrence`, cosa
        // que hace solo donde la REGLA en sí se puede leer y la ocurrencia
        // sigue enganchada.
        'time_block_recur_repeat' => 'Repetir…',
        'time_block_recur_edit' => 'Se repite — editar…',
        // ⚠ "Dejar de repetir" ES "quitar la serie", dicho como lo quiere
        // quien lee y no como lo hace el endpoint.
        'time_block_recur_stop' => 'Dejar de repetir',
        // ⚠ "Quitar" PASA A SER ESTO JUNTO A "Dejar de repetir", y solo ahí.
        // La palabra sola se lee como si pudiera llevarse las dos.
        'time_block_recur_remove_one' => 'Quitar esta franja',
        'time_block_recur_remove_one_body' => 'La repetición sigue: solo se va esta franja.',
        'time_block_recur_stop_confirm' => '¿Detener esta repetición?',
        // ⚠ LO QUE SE LLEVA NO ESTÁ EN PANTALLA: franjas en días que esta
        // página no muestra.
        'time_block_recur_stop_body' => 'Las franjas que ya ha previsto para los días siguientes se quitan.',
        'time_block_recur_stop_kept' => 'Las que ya han pasado se quedan, y también cualquiera que hayas movido o redimensionado.',
        'time_block_recur_new_title' => 'Repetir esta franja',
        'time_block_recur_new_body' => 'Esta franja es la primera de la serie. Las próximas dos semanas aparecen en cuanto guardes.',
        'time_block_recur_edit_title' => 'Cambiar cómo se repite',
        'time_block_recur_edit_body' => 'Las franjas que aún están por venir se vuelven a dibujar a partir de la nueva repetición. Las que ya han pasado conservan la forma que tenían.',
        // ⚠ LA MISMA FRASE QUE LA CLAVE DE PRIMER NIVEL, dicha dos veces a
        // propósito: window.t() solo lee este bloque, y el editor atrapa este
        // rechazo por su cuenta para devolver el cursor al campo que lo causó.
        // `time_block_err_midnight` está aquí por el mismo motivo.
        'time_block_recur_err_ends_past' => 'Una fecha de fin debe ser posterior a hoy, o no queda nada que repetir.',
        // ---- los puentes hacia el foco y hacia el tiempo registrado (fase 7).
        //
        // ⚠️ LA FILA "Abrir en el foco" REUTILIZA `open_in_focus` MÁS ARRIBA y
        // no tiene clave propia: es el mismo gesto dicho en otro panel, y una
        // segunda cadena es como una palabra acaba traducida de dos formas.
        //
        // ⚠️ LA OFERTA TRAS EL STOP NOMBRA LA FRANJA POR SU VENTANA, no por la
        // tarea: `:label` es "09:00 · 1h", construido por
        // TaskTimeBlockService::windowLabel(). Quien lee acaba de parar un
        // cronómetro SOBRE la tarea, así que repetir su título diría dos veces
        // lo mismo; lo que necesita reconocer es QUÉ franja se está marcando.
        'time_block_stop_confirm' => '¿Marcar como hecha la franja :label?',
        'time_block_stop_body' => 'Acabas de parar un cronómetro dentro del tiempo que habías reservado para esta tarea. La tarea queda intacta en cualquier caso.',
        // ---- y la otra dirección: una franja marcada desde su propio menú,
        // que ofrece los minutos planificados a la tabla que registra las
        // horas. Solo se pregunta a quien ha encendido la casilla en
        // Ajustes › Foco - véase `data-menu-log-time`.
        'time_block_log_confirm' => '¿Registrar este tiempo?',
        // ⚠️ LA ÚLTIMA FRASE ES LA QUE HACE FALTA DE VERDAD. Esto AÑADE un
        // registro: no sustituye, no concilia ni limita nada de lo ya
        // registrado - así que quien cronometró el trabajo con el cronómetro
        // del panel y luego marca la franja va a tener los dos, lo cual es
        // correcto (son dos declaraciones suyas) y no es lo que las dos
        // primeras frases dan a entender por sí solas.
        'time_block_log_body' => 'La franja está hecha. Registra en la tarea los minutos que planificaba: cambia la cifra si el trabajo duró más o menos. Los minutos que ya has registrado en esta tarea se quedan como están.',
        'time_block_log_label' => 'Minutos',
        'time_block_log_go' => 'Registrar el tiempo',
        // Lo que el registro dice ser, como `focus_timer_note` nombra la
        // cuenta atrás que lo escribió.
        'time_block_log_note' => 'Franja horaria',
        // ---- las filas en espera del planificador (fase 5). ⚠️ AQUÍ ADEMÁS
        // DE EN EL NIVEL SUPERIOR, como `time_block`: el servidor dibuja la
        // barrita una vez y se vuelve a decir tras cada soltada — tarea de
        // planner.js hasta que fue borrado (`1bffc8a2`), de
        // `planRow.ts` (`fillTemplate()`) ahora, leído por `PlanBacklog.tsx`
        // — y window.t() resuelve solo contra este bloque. `:planned` y
        // `:estimate` llegan ya formateados por TasksAgenda.durationLabel(),
        // el gemelo en el navegador de DurationLabel::short() - así las dos
        // mitades de una misma pantalla no pueden llamar de dos formas
        // distintas a 90 minutos.
        'plan_planned_of' => ':planned de :estimate planificados',
        'plan_planned_only' => ':planned planificados',
        // Las tres cifras de la cabecera, vueltas a decir tras una soltada.
        // ⚠️ Y DESDE LA FASE 10 ESTÁN LAS TRES, donde faltaban dos con el
        // argumento de que la cifra de tiempo libre es aritmética de
        // PlannerWeek y no tiene por qué copiarse al navegador. Ese argumento
        // sigue intacto y es la razón de que los NÚMEROS sigan viniendo del
        // servidor: `GET /tasks/plan/head` los recalcula con el mismo método
        // con el que se dibuja la página. Aquí solo están sus PALABRAS, que el
        // navegador necesita en el idioma de quien lee para escribir una cifra
        // que le acaban de entregar.
        'plan_capacity_planned' => 'Planificado :amount',
        'plan_capacity_meetings' => 'Reuniones :amount',
        'plan_capacity_free' => 'Libre antes de las :until ~:amount',
        'plan_capacity_free_window' => 'Libre ~:amount de :from–:until',
        'plan_capacity_over' => 'Has reservado más tiempo del que cabe en este día.',
        // La nueva fila en el chip de una tarea, solo en la agenda del día.
        'plan_time' => 'Planificar tiempo…',
        // La fila de menú de una fila en espera del planificador (fase 9): los
        // ⋯ que sustituyeron al asa, y la vía del teclado en esta página.
        //
        // ⚠️ CLAVE PROPIA, aunque llame al mismo planFor() que `plan_time`: es
        // lo contrario de la regla de `open_in_focus` de más arriba, y a
        // propósito. Allí dos paneles dicen la misma palabra porque el acto es
        // el mismo; aquí la diferencia son los puntos suspensivos.
        // "Planificar tiempo…" promete una pregunta, y sobre una franja la hora
        // ya la eligió quien apunta; sobre una fila en espera no hay nada
        // elegido, el reloj está al lado y la fila reserva de inmediato.
        //
        // ⚠️ Y NO DICE "LIBRE". planFor() toma el siguiente intervalo de cinco
        // minutos desde ahora — el inicio de la ventana dibujada en cualquier
        // día que no sea hoy — y no mira nada más del reloj: aquí las franjas
        // solapadas son legales.
        'plan_menu_next_slot' => 'Reservar el próximo hueco libre',
        'plan_menu_at' => 'Planificar a una hora…',
        'plan_drop_ghost_block' => 'Bloque · :range',
        'plan_drop_ghost_move' => 'Mover el vencimiento a las :time',
        'plan_drop_booked' => 'Bloque añadido.',
        'plan_drop_moved' => 'Vencimiento movido.',
        // Plan §11: a free stretch on the clock, drawn quiet in the gap.
        'plan_free_time' => ':time libres',
        'plan_at_lead' => 'Elige una hora y cuánto tiempo.',
        'plan_at_looking' => 'Buscando un hueco libre…',
        'plan_at_found' => 'El primer hueco libre ya está puesto. Cámbialo si querías otro.',
        'plan_at_no_gap' => 'No hay nada libre en este día: lo que elijas se pondrá encima de otra cosa.',
        'plan_at_err_fields' => 'Indica una hora y una duración.',
        'plan_at_day' => 'El :day',
        // ---- «Planifica mi día por mí» (fase B2). ⚠️ AQUÍ ADEMÁS DEL NIVEL
        // SUPERIOR: window.t() resuelve solo dentro de este bloque.
        'ai_plan_accept' => 'Planificar estas',
        'ai_plan_waiting' => 'Leyendo tu día…',
        'ai_plan_keep' => 'Mantener esta franja',
        'ai_plan_start' => 'Inicio',
        'ai_plan_length' => 'Duración',
        'ai_plan_failed' => 'No se ha podido planificar este día.',

        // ---- "Planificar con IA": todo lo que dibuja web/planWithAi.ts.
        'ai_extract_title' => 'Planificar con IA',
        'ai_consent_title' => '¿Enviar tu texto a Claude, de Anthropic?',
        'ai_consent_body' => 'Las funciones de IA envían el texto que eliges a Anthropic, que ejecuta el modelo de IA Claude: la tarea o nota en la que usas la IA (con los títulos de las subtareas de una tarea), o las notas y los archivos que le pides convertir en tareas, junto con el nombre del espacio y los nombres de sus secciones y etiquetas para poder archivar los resultados. No se envía nada si no lo permites.',
        'ai_consent_allow' => 'Permitir',
        'ai_consent_decline' => 'Ahora no',
        'ai_extract_intro' => 'Pega lo que tengas — notas, un briefing, una cadena de correos — y suelta los documentos que lo acompañan. No se crea nada hasta que lo apruebes.',
        'ai_extract_material_label' => 'Notas e instrucciones',
        'ai_extract_material_placeholder' => 'p. ej. Acta de la reunión del martes. Marta se encarga de la carta a los patrocinadores, antes del 30. Alguien tiene que reservar la sala.',
        'ai_extract_files_label' => 'Documentos',
        'ai_extract_files_hint' => 'PDF, imágenes, Word, texto o CSV — hasta :max archivos, :size MB cada uno.',
        'ai_extract_files_drop' => 'Suelta aquí los documentos',
        'ai_extract_files_add' => 'o elígelos desde tu ordenador',
        // The phone's attach control, in place of the drop zone (`PlanWithAiScreen`).
        'ai_extract_attach' => 'Adjuntar un documento',
        // …and its camera, to photograph a page (`PlanWithAiScreen`).
        'ai_extract_scan' => 'Escanear',
        // Scan refused the camera: the sentence and the way to Settings (`PlanWithAiScreen`).
        'ai_extract_camera_denied' => 'El acceso a la cámara está desactivado. Puedes permitirlo en Ajustes.',
        'ai_extract_open_settings' => 'Abrir Ajustes',
        'ai_extract_board_label' => 'Dónde van estas tareas',
        'ai_extract_note' => 'Todavía no se ha creado nada. Edita lo que quieras, desmarca lo que no te sirva y añádelas.',
        'ai_extract_back' => 'Cambiar el material',
        'spaces_search_placeholder' => 'Buscar espacios…',
        'show_archived' => 'Mostrar archivados',
        'ai_extract_go' => 'Buscar las tareas',
        'ai_extract_accept' => 'Añadir estas tareas',
        'ai_extract_accept_count' => 'Añadir :count tareas',
        'ai_extract_accept_one' => 'Añadir 1 tarea',
        'ai_extract_waiting' => 'Leyendo lo que le diste…',
        'ai_extract_keep' => 'Conservar esta tarea',
        'ai_extract_field_title' => 'Título',
        'ai_extract_field_description' => 'Descripción',
        'ai_extract_field_due' => 'Vence',
        'ai_extract_field_priority' => 'Prioridad',
        'ai_extract_field_section' => 'Sección',
        'ai_extract_field_labels' => 'Etiquetas',
        'ai_extract_none' => 'Ninguna',
        'ai_extract_failed' => 'No se pudo leer.',
        'ai_extract_none_kept' => 'Marca al menos una tarea.',
        'ai_extract_added' => ':count tareas añadidas.',
        'ai_extract_added_one' => '1 tarea añadida.',
        'ai_extract_partly' => 'Se añadieron :added de :count tareas. El resto sigue aquí.',
        'ai_extract_remove_file' => 'Quitar :name',
        'ai_extract_no_boards' => 'Todavía no puedes añadir tareas a ningún espacio.',
        'ai_extract_board_change_title' => '¿Empezar de nuevo en otro espacio?',
        'ai_extract_board_change_body' => 'Estas tareas se propusieron para el espacio que estás dejando, y sus secciones y etiquetas pertenecen a él. Tus cambios se van con ellas, y volver a buscar las tareas es otra petición a la IA.',
        'ai_extract_board_change_go' => 'Cambiar de espacio',
        'ai_plan_err_step' => 'El inicio y la duración caen en un múltiplo de cinco minutos.',
        'ai_plan_err_short' => 'Una franja dura al menos :min minutos.',
        'ai_plan_err_frame' => 'Está fuera de las horas que dibuja este día.',
        // ⚠️ LA FRASE DEL SERVICIO, dicha sin el viaje al servidor que la
        // justificaría. "Planificar tiempo…" a las 23:58 no tiene sitio ni
        // para la franja más corta, y quien lee debe oír aquí el mismo
        // rechazo que le daría el endpoint.
        'time_block_err_midnight' => 'Una franja no puede cruzar la medianoche. Acórtala, o empiézala más tarde.',

        // ---- Cerrar el día (fase S2). La estructura fija del panel es de
        // Blade y está arriba del archivo; todo lo de aquí lo dibuja
        // plan-close.js con la respuesta del endpoint, y window.t() resuelve
        // solo dentro de este bloque.
        //
        // ⚠️ TRES FRASES PARA LA RACHA, NO UNA CON PLURAL: window.t() no
        // gestiona plurales - el diálogo de eliminación de abajo separa a mano
        // las formas con pipe justo por eso.
        //
        // ⚠️ Y CERO NO ES "0 días seguidos". A quien está a punto de cerrar su
        // primer día se le dice lo que tiene delante, no un contador a cero.
        'day_close_streak_none' => 'Aún no hay racha. Cerrar hoy la empieza.',
        'day_close_streak_one' => 'Un día cerrado seguido.',
        'day_close_streak_many' => ':count días cerrados seguidos.',
        'day_close_closed_at' => 'Cerrado a las :time.',
        // Los tres verbos. ⚠️ SON SOLO TRES, y nada se hace solo: "Dejar ir"
        // existe para que no decir nada sea una elección y no una fila que se
        // pasó de largo.
        'day_close_verb_done' => 'Hecho',
        'day_close_verb_tomorrow' => 'Mañana',
        'day_close_verb_letgo' => 'Dejar ir',
        // Lo que dice una fila después de decidirla. ⚠️ LA FILA SE QUEDA,
        // siempre: se está leyendo un balance, y una fila que desapareciera al
        // responderla quitaría la posibilidad de repasar lo decidido.
        'day_close_said_done' => 'Hecho.',
        'day_close_said_tomorrow' => 'Mañana, :when.',
        'day_close_said_letgo' => 'Dejado para otro día.',
        // ⚠️ EL ÚNICO AVISO DE ESTE PANEL. Todo rechazo sobre el día de quien
        // lee se escribe en la fila; este es para cuando el servidor no
        // responde en absoluto, lo único sobre lo que una notificación en la
        // esquina es honesta.
        'day_close_failed' => 'No se ha podido leer este día.',
        // El pie, cuando el día ya está cerrado: el botón guarda solo la línea
        // de texto, así que la etiqueta deja de prometer un gesto ya hecho.
        'day_close_save' => 'Guardar esta línea',

        // ---- Los dos extremos de la semana (fase W2). Las partes fijas de los
        // dos paneles son de Blade y viven en el primer nivel; aquí sólo está lo
        // que plan-week.js dibuja de la respuesta del endpoint, y window.t()
        // resuelve contra este bloque y nada más.
        //
        // ⚠️ TRES FRASES PARA LA RACHA Y NO UNA CON PLURAL, y el cero no es "0
        // semanas seguidas" - el razonamiento de `day_close_streak_*`, palabra
        // por palabra. window.t() no hace plurales.
        'week_close_streak_none' => 'Todavía no hay racha. Cerrar esta semana empieza una.',
        'week_close_streak_one' => 'Una semana cerrada seguida.',
        'week_close_streak_many' => ':count semanas cerradas seguidas.',
        // El pie, cuando la semana ya está cerrada: la pulsación sólo deja la
        // nota, así que la etiqueta deja de prometer un acto ya ocurrido.
        'week_close_save' => 'Guardar esta línea',
        // ⚠️ LOS ÚNICOS DOS AVISOS DE ESQUINA DE ESTOS PANELES - que la pila no
        // responda en absoluto. Todo lo demás o sale bien, o lo dice donde pasó.
        'week_close_failed' => 'No se ha podido leer esta semana.',
        'week_open_saved' => 'Guardado.',
        'week_open_moved' => 'Línea :n',
        // ⚠️ LAS DOS ETIQUETAS DE LAS FILAS, y están aquí y no en el primer
        // nivel porque es plan-week.js quien CONSTRUYE esas filas con la
        // respuesta del endpoint: Blade no escribe ninguna de las dos palabras.
        // La marca dice "cumplido" y no "hecho": marcarla no completa ninguna
        // tarea, porque un propósito nunca fue una tarea. Y la marca de un día
        // sólo CUENTA lo que decidió el ritual diario: cerrar la semana no
        // cierra ninguno de sus días.
        'week_close_held' => 'Cumplido',
        'week_close_day_closed' => 'Este día está cerrado',
        'week_close_last_button' => 'Cerrar la semana pasada',

        // El texto fijo de los paneles de cierre del día/semana (mobile
        // web-parity F) — misma nota que en lang/en/app.php.
        'day_close_words_title' => 'Cerrar el día',
        'day_close_words_lead' => 'Para qué era hoy, y qué ha sido de ello. Aquí no pasa nada solo.',
        'day_close_words_done_title' => 'Terminado hoy',
        'day_close_words_group_planned' => 'Con tiempo reservado',
        'day_close_words_group_offplan' => 'Fuera de plan',
        'day_close_words_unfinished_title' => 'Planificado, aún abierto',
        'day_close_words_unreached_title' => 'Vencía hoy, sin tiempo reservado',
        'day_close_words_note_label' => 'Una línea sobre hoy',
        'day_close_words_note_placeholder' => 'Algo que merezca la pena recordar.',
        'day_close_words_confirm' => 'Cerrar el día',
        'day_close_words_empty' => 'Nada que decidir. El día es tuyo para cerrarlo.',
        'week_open_words_title' => 'Para qué es esta semana',
        'week_open_words_lead' => 'Hasta cinco líneas, con tus palabras. Se pueden cambiar toda la semana: es un marcador, no un candado.',
        'week_open_words_label' => 'Línea :n',
        'week_open_words_move_up' => 'Subir la línea :n',
        'week_open_words_move_down' => 'Bajar la línea :n',
        'week_open_words_placeholder' => '¿Para qué es esta semana?',
        'week_open_words_save' => 'Guardar',
        'week_close_words_title' => 'Cerrar la semana',
        'week_close_words_lead' => 'Para qué era la semana, y qué ha sido de ella. Aquí no pasa nada solo.',
        'week_close_words_intentions_title' => 'Para qué era la semana',
        'week_close_words_days_title' => 'Los días',
        'week_close_words_note_label' => 'Una línea sobre la semana',
        'week_close_words_note_placeholder' => 'Algo que valga la pena recordar.',
        'week_close_words_confirm' => 'Cerrar la semana',
        'week_close_words_empty' => 'Para esta semana no hay nada escrito. Aun así puedes cerrarla.',

        'confirm_delete' => '¿Eliminar? No se puede deshacer.',
        'confirm_delete_comment' => '¿Eliminar este comentario?',
        'report' => 'Denunciar',
        'report_title' => '¿Denunciar este contenido?',
        'report_body' => 'Los administradores del área de trabajo reciben el texto, su autor, tu nombre y tu correo electrónico. Si lo escribió un administrador, o no hay ningún otro, la denuncia llega al equipo de :app.',
        'report_to_admins' => 'A los administradores',
        'report_to_team' => 'Al equipo de :app',
        'report_sent_admins' => 'Denuncia enviada a los administradores del área de trabajo.',
        'report_sent_team' => 'Denuncia enviada al equipo de :app.',
        'report_failed' => 'No se pudo enviar la denuncia. Revisa tu conexión e inténtalo de nuevo.',
        'confirm_delete_attachment' => '¿Eliminar este archivo?',
        'confirm_delete_forever' => 'No se puede deshacer.',

        // El diálogo de eliminación. Ver el archivo inglés para el porqué de
        // las dos formas separadas por pipe y para qué distingue estas claves
        // de `confirm_delete` de aquí arriba.
        'delete_title' => '¿Eliminar esta tarea?',
        'delete_bin_note' => 'Va a la papelera, y desde allí puedes recuperarla.',
        'delete_kept_note' => ':count subtarea está en un espacio propio, así que se queda ahí elijas lo que elijas.|:count subtareas están en espacios propios, así que se quedan ahí elijas lo que elijas.',
        'delete_question' => '¿Y la subtarea que tiene debajo?|¿Y las :count subtareas que tiene debajo?',
        'delete_take' => 'Eliminarla también|Eliminarlas también',
        'delete_take_note' => ':count subtarea va a la papelera con ella.|:count subtareas van a la papelera con ella.',
        'delete_keep' => 'Conservarla|Conservarlas',
        'delete_keep_note' => 'Se convierte en una tarea propia, donde estaba esta.|Se convierten en tareas propias, donde estaba esta.',
        'delete_go' => 'Eliminar',
        'delete_failed' => 'No se ha podido calcular qué implica esta eliminación.',
        'delete_unavailable' => 'El diálogo de eliminación no se ha cargado. Recarga la página e inténtalo de nuevo.',
        'delete_undo_note' => 'Movida a la papelera.',
        'delete_undo' => 'Deshacer',
        'delete_undo_failed' => 'No se ha podido restaurar. Abre la papelera y restáurala desde allí.',
        'assignee_no_access' => 'No ve este espacio. ¿Añadirlo primero?',
        'add_to_space' => 'Añadir al espacio',
        'move_failed' => 'No se pudo mover',
        'move_done' => 'Movido.',
        'move_undo' => 'Deshacer',
        'moved_up' => 'Movido hacia arriba.',
        'moved_down' => 'Movido hacia abajo.',
        'moved_to_section' => 'Movido a :name.',
        // El asa de las subtareas en el panel. Las filas de la lista leen
        // `app.drag_hint` desde Blade; esta lista se construye en
        // JavaScript y window.t() resuelve solo dentro de este grupo.
        'drag_hint' => 'Arrastra para reordenar',
        // ⚠️ THE SECTION HEADING'S GRIP SAYS SOMETHING ELSE, and the two are
        // NOT interchangeable. `list.blade.php:848-851` gives that grip
        // `title="{{ __('app.drag_hint') }}"` — the ROOT key, "Drag to move" —
        // while the `js` group's own `drag_hint` above reads "Drag to reorder"
        // and is what the browser modules already say elsewhere. A React
        // heading reaching for the `js` one would quietly reword a control
        // that has said the same thing since it shipped, so the root wording
        // arrives here under its own name.
        'section_drag_hint' => 'Arrastra para mover',
        // ---- las filas de subtareas del panel, construidas en JavaScript y por
        // eso leídas con window.t(). ⚠️ Claves que también existen en el nivel
        // superior: window.t() resuelve solo dentro de este grupo.
        'nested_subtasks' => 'Tiene subtareas propias — ábrela para verlas',
        // The completion tick's list glyph and the toast after completing a parent
        // that still has open sub-tasks (dev-docs/2026-09-26-subtask-tick-and-open-children-toast.md).
        'open_subtasks_tick' => ':count subtarea abierta|:count subtareas abiertas',
        'open_subtasks_note' => ':count subtarea sigue abierta|:count subtareas siguen abiertas',
        'complete_open_subtasks' => 'Completarlas',
        'clear_date' => 'Borrar la fecha',
        'previous_month' => 'Mes anterior',
        'this_month' => 'Este mes',
        'next_month' => 'Mes siguiente',
        'subtask_set_due' => 'Poner una fecha límite',
        'subtask_assign' => 'Asignar esta subtarea',
        'subtask_open' => 'Abrir esta subtarea',
        'row_menu' => 'Más acciones',
        'subtask_rename' => 'Renombrar esta subtarea',
        'subtask_confirm_delete' => '¿Eliminar esta subtarea?',
        'subtask_sorted_no_drag' => 'Con un filtro o un orden activo las subtareas no se arrastran. Elige “Orden manual” y quita los filtros para reordenarlas.',
        // ---- los botones del esquema, y por qué uno está apagado
        'indent' => 'Sangrar',
        'outdent' => 'Reducir sangría',
        'indent_no_sibling' => 'No hay nada encima bajo lo que anidarlo.',
        'indent_too_deep' => 'Las subtareas anidan cinco niveles, y este es el quinto.',
        // ---- acciones masivas
        'bulk_actions' => 'Acciones sobre las tareas seleccionadas',
        'bulk_selected' => 'seleccionadas',
        'bulk_clear' => 'Quitar la selección',
        'bulk_done' => ':count actualizadas.',
        'bulk_partial' => ':done actualizadas, :missed sin tocar.',
        'bulk_none' => 'No se ha podido cambiar nada.',
        'bulk_deleted' => ':count eliminadas.',
        'bulk_deleted_partial' => ':done eliminadas, :missed sin tocar.',
        'bulk_select' => 'Selección múltiple',
        // La versión del teléfono para la misma entrada (el menú ⋯ y la fila
        // de pulsación larga) — el propietario pidió "Seleccionar" solo ahí;
        // `bulk_select` arriba sigue diciendo "Selección múltiple" para la web.
        'bulk_select_short' => 'Seleccionar',
        'bulk_cancel' => 'Cancelar',
        'bulk_select_all' => 'Seleccionar todas',
        'bulk_select_none' => 'Deseleccionar todas',
        'bulk_deadline' => 'Fecha límite',
        'bulk_no_deadline' => 'Sin fecha límite',
        // The row's own picking box — `list-row.blade.php:199-200`. Root scope
        //    only until 2026-09-10, so React drew the bare key.
        'select_task' => 'Seleccionar esta tarea',
        // ⚠️ DUPLICATED FROM THE ROOT SCOPE, the same way `field_yes`/`field_no`
        //    and `add_due_date` are. The column heading menu and the `+` panel
        //    are drawn by React and read these through `PijuT`, which is handed
        //    only the `js` array — the root-scope copies below it never reach a
        //    browser. A key missing from here renders AS ITS OWN NAME and
        //    passes every test in the suite, so these are checked by line
        //    number rather than assumed.
        'column_options' => 'Opciones de :name',
        'group' => 'Agrupar',
        'move_column' => 'Mover columna',
        'move_column_left' => 'Mover a la izquierda',
        'move_column_right' => 'Mover a la derecha',
        'hide_column' => 'Ocultar columna',
        'add_column' => 'Añadir columna',
        'no_hidden_columns' => 'Todas las columnas están visibles.',
        'bulk_at_most' => 'Se pueden cambiar hasta :max tareas a la vez.',
        'add_subtask' => 'Añadir una subtarea…',
        'subtask_add' => 'Añadir',
        'bulk_delete_confirm' => '¿Eliminar las tareas seleccionadas?',
        'notes_bulk_delete_confirm' => '¿Eliminar las notas seleccionadas?',
        'bulk_delete_body' => 'Van a la papelera, y desde allí puedes recuperarlas.',
        'bulk_delete_cost' => 'Sus subtareas van con ellas — salvo las que estén en un espacio propio.',
        'new_space' => 'Nuevo espacio',
        'new_task' => 'Nueva tarea',
        'new_team' => 'Nuevo equipo',
        'rename' => 'Renombrar',
        'delete_team_confirm' => '¿Eliminar este equipo?',
        'delete_team_cost' => 'Quien llega a un espacio solo a través de él pierde el acceso.',
        'open_in_tab' => 'Abrir en una pestaña nueva',
        'download' => 'Descargar',
        'preview' => 'Vista previa',
        'close' => 'Cerrar',
        'flash_dismiss' => 'Cerrar notificación',
        'previous' => 'Anterior',
        'next' => 'Siguiente',
        'pdf_fallback' => '¿No se ve? Ábrelo en una pestaña nueva.',
        'media_fallback' => '¿No suena? Ábrelo en una pestaña nueva.',
        'text_too_large' => 'Demasiado grande para mostrarlo aquí. Ábrelo en una pestaña nueva.',
        'text_failed' => 'No se pudo mostrar este archivo. Descárgalo en su lugar.',
        'uploading_count' => 'Subiendo :done de :total…',
        'upload_partial' => ':failed de :total no se pudieron añadir.',
        // ⚠️ MIRRORED FROM THE TOP LEVEL, VERBATIM — `AttachmentUploader.tsx`'s
        // own drop zone (page 10), read here because window.t() only sees
        // this block. `app.attachment_drop_lead`/`app.attachment_drop_sub`
        // say the same thing for the Blade drawer's identical control.
        'attachment_drop_lead' => 'Arrastra aquí los archivos para adjuntarlos',
        'attachment_drop_sub' => 'o haz clic para elegirlos — hasta :mb MB cada uno',
        // ⚠️ THE PANEL'S OWN THREE, WHERE THE WHOLE SHEET TAKES A DROP —
        // `AttachmentUploader.tsx`. The two above still say the drawer-less
        // page's version, where the zone is the only drop target there is.
        'attachment_add' => 'Añadir archivos',
        'attachment_drop_anywhere' => 'o suéltalos en cualquier parte de este panel — hasta :mb MB cada uno',
        'attachment_added' => 'Archivo adjuntado|:count archivos adjuntados',
        'no_writable_space' => 'Todavía no puedes añadir tareas a ningún espacio.',
        'schedule_none' => 'Sin fecha',
        'repeat_daily' => 'Cada día',
        'repeat_weekly' => 'Cada semana',
        'repeat_monthly' => 'Cada mes',
        'repeat_yearly' => 'Cada año',
        'repeat_weekly_on' => 'Cada semana (:day)',
        'repeat_monthly_on' => 'Cada mes (:day)',
        'repeat_yearly_on' => 'Cada año (:day)',
        'repeat_weekdays' => 'Cada día laborable (lun – vie)',
        'repeat_custom' => 'Personalizado',
        'repeat_none' => 'No se repite',
        'reminder_none' => 'Sin recordatorio',
        'reminder_on_time' => 'Puntual',
        'reminder_5_min' => '5 minutos antes',
        'reminder_30_min' => '30 minutos antes',
        'reminder_1_hour' => '1 hora antes',
        'reminder_1_day' => '1 día antes',
        'reminder_2_days' => '2 días antes',
        'reminder_1_week' => '1 semana antes',
        'reminder_past' => 'Ese recordatorio ya ha pasado',
        'schedule_end_before_start' => 'El fin debe ser posterior al inicio',
        'schedule_end_too_soon' => 'El bloque más corto es de :minutes minutos',
        'schedule_time_not_understood' => 'No es una hora. Prueba 9:30, 930 o 9pm',
        'schedule_no_time' => 'Sin hora',
        // ⚠️ El marco del panel de programación, copiado del grupo principal —
        // véase lang/en/app.php.
        'start' => 'Inicio',
        'schedule_end' => 'Fin',
        'due_time' => 'Hora',
        'all_day' => 'Todo el día',
        'schedule_tab_date' => 'Fecha',
        'schedule_tab_duration' => 'Duración',
        'quick_today' => 'Hoy',
        'quick_tomorrow' => 'Mañana',
        'quick_next_week' => 'Próxima semana',
        'quick_tonight' => 'Esta noche',
        'schedule_reminder' => 'Recordatorio',
        'reminders' => 'Recordatorios',
        'reminders_notify_me' => 'Avísame',
        'reminder_add' => 'Añadir un recordatorio',
        'reminder_remove' => 'Quitar recordatorio',
        'reminder_at_time' => 'A una hora…',
        'reminder_needs_due' => 'Ponle una fecha de vencimiento a la tarea para recibir un aviso antes.',
        'schedule_clear' => 'Borrar',
        'schedule_ok' => 'Confirmar',
        'repeat_every' => 'Cada',
        'repeat_on_days' => 'En estos días',
        'repeat_mode' => 'Cuándo aparece la siguiente',
        'repeat_on_schedule' => 'En su fecha, terminada o no',
        'repeat_after_completion' => 'Cuando termine esta',
        'repeat_ends_never' => 'Nunca',
        'repeat_ends_on' => 'Hasta',
        'repeat_max_occurrences' => 'Número de veces',
        'schedule_zone_note' => 'Las horas son las de tu propio reloj, :zone. Una tarea para las nueve es para las nueve estés donde estés.',
        'schedule_times_on_due_day' => 'Los horarios se aplican al día de vencimiento',
        'schedule_duration_capped' => 'Acortada para caber en el día',
        'schedule_repeat_failed' => 'Las fechas se guardaron. La repetición no.',

        // ---- el encabezado de sección en la lista: el "+" y los "…" que
        // aparecen en él. AQUÍ y no en el nivel superior: window.t() resuelve
        // solo dentro de este grupo, y el menú se construye en JavaScript. Los
        // dos BOTONES son de Blade y leen las mismas claves con notación de
        // puntos — __('app.js.section_actions') — en vez de una segunda copia
        // que se desvía.
        'section_add_task' => 'Añadir una tarea a esta sección',
        // ⚠️ THE ROW UNDER A SECTION, where the heading's `+` above is the
        // same door from the strip. `list.blade.php:1072-1079` draws this one
        // server-side from the ROOT `app.add_task`, so it never needed a `js`
        // twin until the React list drew it too — same three words, checked
        // against the root entry rather than translated afresh.
        'add_task' => 'Añadir tarea',
        'section_actions' => 'Acciones de la sección',
        'column_actions' => 'Acciones de la columna',
        'hide_lane_last' => 'No se puede ocultar la última columna',
        'hide_lane' => 'Ocultar esta columna',
        'hidden_lanes' => 'Columnas ocultas',
        'rename_section' => 'Renombrar sección',
        'collapse_section' => 'Plegar o desplegar esta sección',
        'section_description' => 'Descripción de la sección',
        'section_add_description' => 'Añadir descripción',
        'section_description_placeholder' => '¿Para qué sirve esta sección?',
        'add_section' => 'Añadir sección',
        'add_section_before' => 'Antes de esta',
        'add_section_after' => 'Después de esta',
        'duplicate_section' => 'Duplicar sección',
        'duplicate_here' => 'En este espacio',
        'duplicate_to_space' => 'En otro espacio…',
        'duplicate_to_new' => 'En un nuevo espacio…',
        'section_subtasks' => 'Expandir o contraer subtareas',
        'section_sections' => 'Expandir o contraer secciones',
        'expand_all' => 'Expandir todo',
        'collapse_all' => 'Contraer todo',
        'hide_empty_sections' => 'Ocultar las secciones vacías',
        'show_empty_sections' => 'Mostrar las secciones vacías',
        'delete_section' => 'Eliminar sección',
        'new_section' => 'Nueva sección',
        'section_name_ask' => 'Nombre de la nueva sección',
        'menu_back' => 'Atrás',
        // ---- el diálogo "Duplicar sección". Sus dos BOTONES y sus etiquetas
        // son de Blade y leen estas claves con notación de puntos; la entrada
        // de menú que lo abre es de JavaScript. Un solo juego de palabras en
        // ambos casos.
        'duplicate_to' => 'Duplicar en',
        'duplicate_new_space' => '➕ Nuevo espacio…',
        'duplicate_new_space_name' => 'Nombre del nuevo espacio',
        'duplicate_new_space_hint' => 'El espacio se crea privado, contigo como propietario. El color, el icono y el público se configuran después desde su propia cabecera.',
        'duplicate_name' => 'Nombre de la sección',
        'duplicate_of' => 'Copia de :name',
        'duplicate_details' => 'Detalles de las tareas',
        'duplicate_tasks' => 'Copiar las tareas que contiene',
        'duplicate_description' => 'Descripción',
        'duplicate_subtasks' => 'Subtareas',
        'duplicate_labels' => 'Etiquetas',
        'duplicate_fields' => 'Campos personalizados',
        'duplicate_assignee' => 'Responsable',
        'duplicate_followers' => 'Seguidores',
        'duplicate_activity' => 'Actividad vinculada',
        'duplicate_attachments' => 'Adjuntos',
        'duplicate_dependencies' => 'Dependencias entre ellas',
        'duplicate_across_boards' => 'Las etiquetas y los campos que el otro espacio no tiene se dejan fuera, y también quien no pueda abrirlo.',
        'duplicate_into_new_space' => 'Al nuevo espacio se le añaden las etiquetas y los campos personalizados que este trabajo usa. Responsables y seguidores siguen quedando fuera: una copia no da acceso a nadie.',
        'duplicate_never' => 'Los comentarios, el historial, el tiempo registrado y las repeticiones nunca se copian, y las copias empiezan sin terminar.',
        'duplicate_dates' => 'Fechas',
        'duplicate_shift_to' => 'Empezar las copias el',
        'duplicate_shift_hint' => 'Déjalo vacío para conservar las fechas que tienen. Indica un día y toda la sección se desplaza: la fecha más temprana cae aquí y las demás mantienen su distancia. Las horas y las duraciones no cambian.',
        'duplicate_go' => 'Crear la nueva sección',
        'duplicate_failed' => 'La sección no se copió.',
        // ---- añadido rápido: una casilla que lee una tarea entera de una línea.
        //
        // ⚠️ LAS PALABRAS CON LAS QUE SE ESCRIBE UNA FECHA NO ESTÁN AQUÍ. Están
        // en el bloque `quick_add_words` de primer nivel, porque al navegador
        // solo se le pasa este — el porqué está en ese bloque.
        'quick_add_open' => 'Añadido rápido',
        'quick_add_title' => 'Añadir una tarea',
        'quick_add_title_many' => 'Añadir varias tareas',
        'quick_add_remove_line' => 'Quitar esta tarea',
        'quick_add_placeholder' => 'mañana 10:30-11:00 @quién /espacio #etiqueta >Sección',
        'quick_add_placeholder_tasks' => 'Llama al dentista|Programa una reunión|Repara el coche|Haz la compra|Riega las plantas',
        'quick_add_more_options' => 'Más opciones de tarea',
        'quick_add_attachment' => 'Adjunto',
        'quick_add_note_placeholder' => 'Añade una descripción…',
        'quick_add_note_keys' => 'Añade la tarea — ⌘/Ctrl + Intro, desde ambos campos',
        'quick_add_paste_split' => 'La primera línea queda como nombre; el resto pasa a la descripción.',
        'quick_add_split' => 'Añadir como descripción',
        'quick_add_split_done' => 'Creadas :count tareas en :board.',
        'quick_add_split_stopped' => 'Creadas :count de :total. :error',
        'quick_add_undo' => 'Deshacer',
        'quick_add_undone' => 'Devuelto al campo. No se ha creado nada.',
        'quick_add_undo_failed' => 'No se ha podido deshacer — ábrela y elimínala desde ahí.',
        'quick_add_clear' => 'Vaciar el campo',
        'quick_add_duration_tip' => 'Añade la hora de fin y toma también la duración — :example',
        'quick_add_no_name' => 'Ponle nombre a la tarea — hasta ahora solo has escrito una fecha, una persona o una etiqueta.',
        'quick_add_name_in_note' => 'Eso es la descripción — la tarea todavía necesita un nombre.',
        'quick_add_use_note_line' => 'Usar su primera línea como nombre',
        'quick_add_create_label' => 'Crear la etiqueta ":name"',
        // ⚠️ Se dice junto a cada sección de cierre: archivar ahí COMPLETA la
        // tarea nada más llegar.
        'quick_add_section_done' => 'completa la tarea',
        'quick_add_no_match' => 'En :board no hay nada que coincida.',
        'quick_add_saved' => 'Añadida a :board.',
        // El camino a la tarea recién añadida: el espacio de detrás no se
        // redibuja, así que este enlace es el único sitio donde existe en pantalla.
        'quick_add_open_task' => 'Ábrela',
        // El texto de la propia ficha rellena :name — "Mañana", el nombre de
        // alguien, una etiqueta — así que no necesita vocabulario aparte.
        'quick_add_remove' => 'Quitar :name',
        // ⚠️ Se dice al ELEGIR un espacio, no al guardar: responsable,
        // etiquetas y columna se resuelven contra un solo espacio, y cambiarlo
        // es lo que los invalida.
        'quick_add_assignee_dropped' => ':name no puede ver :board, así que la tarea se queda sin responsable.',
        'quick_add_label_dropped' => 'En :board no existe la etiqueta :name.',
        'quick_add_section_dropped' => 'En :board no existe la columna :name.',
        // ⚠️ NO save_failed. Cuando esto puede aparecer no se ha escrito nada
        // todavía, ni mucho menos enviado: «No se pudo guardar» sobre una
        // casilla vacía habla de una escritura que nunca ocurrió.
        'quick_add_boards_failed' => 'No se pudieron cargar los espacios en los que puedes escribir.',
        // Una lectura fallida que se reintenta en la siguiente tecla: dice lo
        // que sigue funcionando, no lo que no.
        'quick_add_vocabulary_failed' => 'No se pudo cargar lo que ofrece ese espacio. Sigue escribiendo: el nombre y la fecha funcionan igual.',
        // Lo que dice una ficha de una etiqueta que la casilla está a punto de
        // inventar.
        'quick_add_new_label_badge' => 'nueva',
        'quick_add_labels' => ':count etiquetas',
        'quick_add_files_none' => 'La tarea se añadió, pero no se pudo adjuntar ningún archivo.',
        // ⚠️ Cuando el menú de repetición no puede componer las palabras: la
        // tabla no llegó junto al panel.
        'quick_add_repeat_unavailable' => 'No se pudo escribir la regla.',

        // ── The task detail panel, now React (work surfaces page 10) ──
        //
        // ⚠️ `TaskDetailView.tsx` DRAWS THE WHOLE PANEL, interactively —
        // popovers open without a round trip and tabs switch client-side —
        // so its section headings and its own actions have to come from
        // window.t() rather than the top level's `__()`, the same reason
        // the trash's page and the quick-add box are in this group.
        //
        // ⚠️ TEN OF THESE ALSO NAME A TOP-LEVEL KEY, AND SAY THE SAME
        // THING VERBATIM — `search`/`trash_*`'s own precedent for a
        // sentence with two readers: `description`, `boards` (this
        // product's "SPACE", NOT "BOARD" rule, above), `custom_fields`,
        // `attachments`, `labels`, `dependencies`, `move_to_space`,
        // `request_changes`, `reject`, `no_subtasks` and `no_space`. The
        // rest are new: this panel's own headings, its sub-tasks' add and
        // remove, and its two empty states.
        //
        // ⚠️ `task_title` IS THE TITLE FIELD'S ACCESSIBLE NAME, NOT THE
        // NOUN — `titleLabel` in `TaskDetailView.tsx`'s own `labels` prop,
        // read by the text input's `accessibilityLabel`. It was drawn as
        // the bare key `task` until this pass renamed it; a locale missing
        // it read literally as the English word by coincidence, which is
        // what made the miss invisible.
        'task_title' => 'Título',
        'description' => 'Descripción',
        'people' => 'Personas',
        'schedule' => 'Planificación',
        'boards' => 'Espacios',
        'task_kind' => 'Tipo',
        'source' => 'Origen',
        'approval_decision' => 'Decisión',
        'actions' => 'Acciones',
        'custom_fields' => 'Campos',
        'attachments' => 'Adjuntos',
        'labels' => 'Etiquetas',
        'dependencies' => 'Dependencias',
        'history' => 'Actividad',
        'comments_tab' => 'Comentarios',
        'activity_tab' => 'Actividad',
        'task_history_all' => 'Toda la actividad',
        'task_history_load_older' => 'Cargar anteriores',
        'move_to_space' => 'Mover a un espacio…',
        'request_changes' => 'Pedir cambios',
        'reject' => 'Rechazar',
        'add_person' => 'Añadir persona',
        // ⚠️ A PLAIN WORD, NOT A SENTENCE — the assignee pencil's tooltip
        // AND the picker dialog's own heading when it opens on the
        // assignee rather than a follower (`reassignLabel` in
        // `TaskDetailPeopleProps`, concatenated with the assignee's own
        // name the way `BoardsRow`/`DependencyList` already build theirs).
        'assignee_change' => 'Cambiar',
        // ⚠️ GENERIC, AND SUB-TASKS ONLY — every other remove on this panel
        // reuses an existing key (`source_remove`, `remove_label`,
        // `dependency_remove` above).
        'remove' => 'Quitar',
        'no_subtasks' => 'Aún no hay subtareas. Añade una abajo para dividir esto en pasos.',
        'description_more' => 'Más',
        'description_less' => 'Menos',
        'no_activity' => 'Todavía nada.',
        'no_space' => 'Sin espacio',
        'post_comment' => 'Publicar',
        // ⚠️ DUPLICATED FROM THE ROOT SCOPE, the same way `field_yes`/`field_no`
        // are — the list row's own inline date/label editors read the `js`
        // copy through `PijuT`, which the root-scope entry above is never
        // handed to a browser.
        'add_due_date' => 'Añadir fecha de vencimiento',
        'add_label_short' => 'Añadir etiqueta',
        // ⚠️ THE TITLE INPUT'S OWN `aria-label`, EXACTLY AS ODD AS
        // `list-row.blade.php:297` DRAWS IT: not the task's own name, the
        // column's — `js.tasks`, duplicated from the root-scope `tasks`
        // entry the same way the two keys above are.
        'tasks' => 'Tareas',
        'mobile_needs_connection' => 'Necesita conexión',
        'share_task_link' => 'Compartir enlace de la tarea',
        'mobile_wait_for_sync' => 'Los cambios de esta tarea todavía se están enviando. Inténtalo de nuevo en un momento.',
        // ── Rechazos de campos personalizados — una sola frase para web, API y escritorio ──
        'field_takes_type' => '":name" admite un valor de tipo :type.',
        'field_choice_not_offered' => 'Esa no es una de las opciones que ":name" ofrece.',
        'field_type_number' => 'número',
        'field_type_date' => 'fecha',
        'field_type_text' => 'texto',
        'field_type_select' => 'selección',
        'field_type_checkbox' => 'casilla de verificación',
        // ── B1 desktop strings: root sentences copied verbatim (see TranslationsAgreeTest::COPIED) ──
        'desktop_home' => 'Inicio',
        'desktop_appearance' => 'Apariencia',
        'desktop_activity_filter_kind' => 'Qué pasó',
        'desktop_activity_filter_window' => 'Hasta dónde',
        'desktop_activity_all_boards' => 'Todos los espacios',
        'desktop_activity_all_kinds' => 'Todo',
        'desktop_activity_kind_done' => 'Completadas y reabiertas',
        'desktop_activity_kind_said' => 'Escrito',
        'desktop_activity_kind_when' => 'Fechas límite y tiempo',
        'desktop_activity_kind_where' => 'Movidas',
        'desktop_activity_kind_new' => 'Creadas y a la papelera',
        'desktop_activity_only_person' => 'Estás viendo una sola persona.',
        'desktop_activity_show_everyone' => 'Mostrar a todos',
        'desktop_event_someone' => 'Alguien',
        'desktop_activity_last_looked' => 'miraste el :at',
        'desktop_activity_only_named' => 'Estás viendo solo a :name.',
        'desktop_home_space_open' => 'Abiertas',
        'desktop_write_comment' => 'Escribe un comentario…',
        'desktop_edit_comment' => 'Editar el comentario',
        'desktop_md_attach' => 'Adjuntar un archivo',
        'desktop_your_spaces_recent' => 'Recientes',
        'desktop_your_spaces' => 'Tus espacios',
        'desktop_home_customise_hint' => 'Hay widgets ocultos. Haz clic en Personalizar para añadirlos.',
        'desktop_home_card_add' => 'Añadir un widget',
        'desktop_home_customise_nothing' => 'Todos los widgets ya están en la página.',
        'desktop_home_hide_card' => 'Quitar esta tarjeta de la página',
        'desktop_home_reset' => 'Restablecer los widgets',
        'desktop_any_priority' => 'Cualquier prioridad',
        'any_kind' => 'Cualquier tipo',
        'desktop_any_label' => 'Cualquier etiqueta',
        'desktop_unlabelled' => 'Sin etiqueta',
        'desktop_window_next_week' => 'Próximos 7 días',
        'desktop_files_type_all' => 'Cualquier tipo',
        'desktop_completion_status' => 'Estado de finalización',
        'desktop_any_due' => 'Cualquier fecha límite',
        'desktop_account' => 'Cuenta',
        'desktop_appearance_theme' => 'Tema',
        'desktop_appearance_theme_system' => 'Sistema',
        'desktop_appearance_theme_light' => 'Claro',
        'desktop_appearance_theme_dark' => 'Oscuro',
        'desktop_search_kind_files' => 'Archivos',
        // ── B1 desktop strings: new keys (workLabels()/buildChrome) ──
        'desktop_nav_activity' => 'Novedades',
        'today' => 'Hoy',
        'plan_jump' => 'Ir a un día',
        'plan_jump_go' => 'Ir',
        'plan_more' => 'Más',
        'plan_more_week' => 'Semana',
        'plan_more_view' => 'Vista',
        'plan_week_full' => 'Semana completa',
        'ai_plan_button' => 'Planifica mi día por mí',
        'day_close_button' => 'Cerrar el día',
        'week_open_button' => 'Para qué es esta semana',
        'week_close_button' => 'Cerrar la semana',
        'day_close_nudge' => 'La jornada de trabajo ha terminado y este día aún no está cerrado.',
        'plan_more_nudge' => 'Algo en este menú te está esperando.',
        'week_open_nudge' => 'Para esta semana todavía no hay nada escrito.',
        'week_close_nudge' => 'La semana laboral ha terminado y todavía no está cerrada.',
        'week_close_last_nudge' => 'La semana pasada nunca se cerró.',
        'agenda_zoom' => 'Altura de las horas',
        'agenda_zoom_in' => 'Horas más altas',
        'agenda_zoom_out' => 'Horas más bajas',
        'home_today_plan_empty' => '{0} Aún no hay plan.|{1} Aún no hay plan — 1 tarea para hoy.|[2,*] Aún no hay plan — :count tareas para hoy.',
        'home_today_plan_more' => '+:count más|+:count más',
        'home_today_plan' => 'Hoy',
        'focus' => 'Enfoque',
        'desktop_plan_title' => 'Planificar mi día',
        'desktop_plan_previous' => 'Día anterior',
        'desktop_plan_next' => 'Día siguiente',
        'desktop_plan_waiting' => 'Pendientes',
        'desktop_plan_empty' => 'No hay tareas en este grupo.',
        'desktop_plan_all' => 'Todas las tareas',
        'desktop_plan_overdue' => 'Atrasadas',
        'desktop_plan_today' => 'Vencen hoy',
        'desktop_plan_week' => 'Próximos 7 días',
        'desktop_plan_undated' => 'Sin fecha',
        'desktop_plan_clock' => 'Horario del día',
        'desktop_plan_length' => 'Minutos',
        'desktop_plan_book' => 'Reservar este tiempo',
        'desktop_plan_loading' => 'Cargando el plan…',
        'desktop_plan_read_failed' => 'No se pudo leer el plan guardado.',
        'desktop_plan_no_slot' => 'No queda ningún hueco libre en esta jornada.',
        'desktop_plan_drag_hint' => 'Arrastra una tarea al horario para reservarle tiempo. Su fecha límite no cambia.',
        'desktop_plan_hint_show' => 'Mostrar la ayuda',
        'desktop_plan_hint_hide' => 'Ocultar la ayuda',
        'desktop_plan_filter_label' => 'Filtrar las tareas pendientes',
        'desktop_plan_filter_placeholder' => 'Tarea o espacio…',
        'desktop_plan_filter_clear' => 'Mostrar todo de nuevo',
        'desktop_plan_filter_none' => 'No hay coincidencias.',
        'desktop_plan_open_task' => 'Abrir tarea',
        'desktop_plan_week_nav' => 'Días de esta semana',
        'desktop_pinned' => 'Fijados',
        'desktop_empty_tasks' => 'Aún no hay tareas guardadas en esta área de trabajo.',
        'desktop_empty_boards' => 'Aún no hay espacios guardados en este dispositivo.',
        'desktop_empty_section' => 'Esta sección no tiene tareas guardadas.',
        'desktop_empty_notes' => 'Aún no hay notas en este espacio.',
        'desktop_search_tasks_label' => 'Buscar tareas locales',
        'desktop_search_notes_label' => 'Buscar notas',
        'desktop_search_files_label' => 'Buscar archivos locales',
        'desktop_search_tasks_waiting' => 'Escribe al menos dos caracteres para buscar tareas guardadas en este dispositivo.',
        'desktop_search_notes_waiting' => 'Escribe al menos dos caracteres para buscar notas.',
        'desktop_search_files_waiting' => 'Escribe al menos dos caracteres para buscar archivos guardados en este dispositivo.',
        'desktop_search_tasks_empty' => 'Ninguna tarea local coincide con tu búsqueda.',
        'desktop_search_notes_empty' => 'Ninguna nota coincide con tu búsqueda.',
        'desktop_search_files_empty' => 'Ningún archivo local coincide con tu búsqueda.',
        'desktop_search_capped' => 'Se muestran los primeros 40 resultados. Afina tu búsqueda para ver más.',
        'desktop_search_files_hint' => 'Abre un archivo para ver su tarea. El contenido del archivo se abre en el navegador.',
        'desktop_back_to_tasks' => 'Volver a las tareas',
        'desktop_missing_task' => 'Esta tarea ya no está guardada en este dispositivo.',
        'desktop_missing_note' => 'Esta nota ya no está guardada en este dispositivo.',
        'desktop_subtasks' => 'Subtareas',
        'desktop_no_comments' => 'No hay comentarios guardados para esta tarea.',
        'desktop_somebody' => 'Alguien',
        'desktop_load_history' => 'Cargar el historial de estas fechas',
        'desktop_loading_history' => 'Cargando el historial…',
        'desktop_history_offline' => 'Parte del historial de estas fechas no está guardado en este dispositivo. Conéctate para cargarlo.',
        'desktop_history_missing' => 'Parte del historial de estas fechas no está guardado en este dispositivo.',
        'desktop_new_task_title' => 'Título de la nueva tarea',
        'desktop_pin_space' => 'Fijar el espacio',
        'desktop_unpin_space' => 'Dejar de fijar el espacio',
        'desktop_task_title' => 'Título de la tarea',
        'desktop_save_details' => 'Guardar detalles',
        'desktop_assign' => 'Asignar',
        'desktop_confirm_delete' => 'Confirmar eliminación',
        'desktop_send_comment' => 'Enviar',
        'desktop_comment_failed' => 'Tu comentario no se pudo guardar en este dispositivo. Inténtalo de nuevo.',
        'desktop_save_comment' => 'Guardar comentario',
        'desktop_delete_comment' => 'Eliminar comentario',
        'desktop_note_empty' => 'Esta nota no tiene texto.',
        'desktop_new_note_title' => 'Título de la nueva nota',
        'desktop_add_note' => 'Añadir nota',
        'desktop_note_title' => 'Título de la nota',
        'desktop_note_failed' => 'Tu nota no se pudo guardar en este dispositivo. Inténtalo de nuevo.',
        'desktop_reschedule_blurb' => 'Mueve toda la serie hacia delante manteniendo los intervalos: la más antigua cae en el día que elijas, y la que estaba tres días detrás lo sigue estando.',
        'desktop_reschedule_action' => 'Reprogramar todo lo atrasado',
        'desktop_oldest' => 'la más antigua',
        'desktop_last_lands' => 'la última cae',
        'desktop_todays_plan' => 'El plan de hoy',
        'desktop_no_pins' => 'Aún no hay espacios fijados. Fija uno desde un espacio.',
        'desktop_cards_how' => 'Pulsa ✕ en una sección para quitarla de la página. Elige de la lista de abajo para devolverla.',
        'desktop_reset_cards_hint' => 'Vuelve a poner cada widget donde empezó, incluidos los que has quitado.',
        'desktop_reset_confirm_body' => 'Cada widget vuelve a donde empezó, incluidos los que has quitado.',
        'desktop_late_one' => '1 tarea está atrasada',
        'desktop_late' => ':count tareas están atrasadas',
        'desktop_moves_one' => '1 movimiento',
        'desktop_moves' => ':count movimientos',
        'desktop_open_task' => 'Abrir tarea: :title',
        'desktop_open_board' => 'Abrir espacio: :name — :workspace',
        'desktop_section_named' => 'Sección: :name',
        'desktop_activity_window_one' => 'el último día',
        'desktop_activity_window' => 'los últimos :count días',
        'desktop_activity_more_changes_one' => '1 cambio más',
        'desktop_activity_more_changes' => ':count cambios más',
        'desktop_activity_empty_one' => 'En el último día no pasó nada que puedas ver.',
        'desktop_activity_empty' => 'En los últimos :count días no pasó nada que puedas ver.',
        'desktop_activity_empty_filtered_one' => 'En el último día no pasó nada de eso que puedas ver.',
        'desktop_activity_empty_filtered' => 'En los últimos :count días no pasó nada de eso que puedas ver.',
        'desktop_account_profile' => 'Perfil',
        'desktop_account_security' => 'Seguridad',
        'desktop_sign_out' => 'Cerrar sesión',
        'desktop_sign_out_unsent_title' => '¿Cerrar sesión sin enviar los cambios?',
        'desktop_sign_out_unsent_body' => 'Algunos cambios de este ordenador aún no se han enviado. Al cerrar sesión se borrarán.',
        'desktop_sign_out_unsent_go' => 'Cerrar sesión y borrar',
        'desktop_retry' => 'Inténtalo de nuevo',
        'desktop_signed_in_label' => 'Sesión iniciada',
        'desktop_file_too_large' => 'El archivo supera los 25 MB.',
        'desktop_not_yet_synced' => 'Aún no sincronizado',
        'desktop_about_title' => 'Acerca de :app',
        'desktop_unavailable_label' => 'No disponible',
        'desktop_version_label' => 'Versión',
        'desktop_device_label' => 'Dispositivo',
        'desktop_local_data_label' => 'Datos locales',
        'desktop_files_title' => 'Archivos',
        'desktop_files_empty' => 'Aún no hay archivos guardados en este espacio.',
        'desktop_file_uncached' => 'Este archivo no está en la caché de este dispositivo. Conéctate a internet para descargarlo.',
        'desktop_file_cache_title' => 'Archivos sin conexión',
        'desktop_file_cache_hint' => 'Los archivos abiertos recientemente siguen disponibles sin conexión. Los más antiguos se eliminan cuando la caché alcanza el límite.',
        'desktop_file_cache_used' => 'Espacio utilizado: :size',
        'desktop_file_cache_limit' => 'Tamaño máximo de la caché',
        'desktop_file_cache_clear' => 'Vaciar caché de archivos',
        'desktop_file_cache_cleared' => 'Caché de archivos vaciada.',
        'desktop_last_sync_label' => 'Última sincronización correcta',
        'desktop_updates_signed_builds' => 'Las actualizaciones están disponibles en las versiones firmadas.',
        'desktop_check_for_updates' => 'Buscar actualizaciones',
        'desktop_update_and_restart' => 'Actualizar y reiniciar',
        'desktop_update_version_available' => 'La versión :version está disponible.',
        'desktop_update_notice' => ':app :version está disponible.',
        'desktop_update_notice_view' => 'Ver actualización',
        'desktop_update_urgent' => ':app :version corrige un problema de seguridad o un error grave. Actualiza ahora.',
        'desktop_update_confirm' => ':app :version está listo. :app lo descargará, lo instalará y se reiniciará.',
        'desktop_update_not_now' => 'Ahora no',
        'desktop_release_notes' => 'Notas de la versión',
        'desktop_update_deferred' => 'Termina la migración o la sincronización y vuelve a intentar instalar.',
        'desktop_up_to_date' => ':app está actualizado.',
        'desktop_update_failed' => 'No se pudo completar la actualización. Inténtalo de nuevo.',
        'desktop_checking_for_updates' => 'Buscando actualizaciones…',
        'desktop_downloading_update' => 'Descargando actualización…',
        'desktop_installing_update' => 'Instalando actualización…',
        'desktop_restart_failed' => 'No se pudo reiniciar. Inténtalo de nuevo o cierra y vuelve a abrir :app.',
        'desktop_restart_app' => 'Reiniciar :app',
        'mobile_update_ready' => 'Hay una actualización lista.',
        'desktop_windows_install_note' => 'En Windows, la instalación cierra :app e inicia el instalador.',
        'desktop_task_read_failed' => 'No se pudo leer la tarea guardada. Inténtalo de nuevo.',
        'desktop_tasks_read_failed' => 'No se pudieron leer las tareas guardadas. Inténtalo de nuevo.',
        'desktop_change_save_failed' => 'No se pudo guardar el cambio en este dispositivo. Inténtalo de nuevo.',
        'desktop_attachment_failed' => 'No se pudo adjuntar el archivo.',
        'quick_service_files' => 'Archivos para adjuntar',
        'quick_service_file_remove' => 'Quitar :name',
        'quick_service_files_remove_all' => 'Quitar todos',
        'quick_service_files_capped' => 'Solo se añadieron los primeros 10 archivos.',
        'quick_service_files_over_total' => 'Supera los 50 MB que una tarea admite de una vez.',
        'desktop_history_load_failed' => 'No se pudo cargar el historial. Tus tareas guardadas siguen disponibles. Inténtalo de nuevo cuando estés en línea.',
        'desktop_saved_task_work_label' => 'Trabajo de tareas guardadas',
        'desktop_changes_waiting_one' => '1 cambio pendiente de sincronizar',
        'desktop_changes_waiting' => ':count cambios pendientes de sincronizar',
        'desktop_reading_tasks' => 'Leyendo las tareas guardadas…',
        'desktop_expand_sidebar' => 'Expandir la barra lateral',
        'desktop_collapse_sidebar' => 'Contraer la barra lateral',
        'desktop_task_views_label' => 'Vistas de tareas',
        'desktop_sign_in_again' => 'Inicia sesión de nuevo antes de cambiar tareas.',
        'desktop_workspace_unavailable' => 'El área de trabajo no está disponible.',
        'desktop_time_block_unavailable' => 'Este bloque de tiempo ya no está disponible.',
        'desktop_note_unavailable' => 'Esta nota ya no está disponible.',
        'desktop_comment_unavailable' => 'Este comentario ya no está disponible.',
        'desktop_attachment_unavailable' => 'Este archivo ya no está disponible.',
        'desktop_section_unavailable' => 'Esta sección ya no está disponible.',
        'desktop_space_unavailable' => 'Este espacio no está disponible.',
        'desktop_enter_task_title' => 'Introduce un título para la tarea.',
        'desktop_title_too_long' => 'Ese título es demasiado largo.',
        'desktop_task_self_depend' => 'Una tarea no puede depender de sí misma.',
        'desktop_task_depend_cross_space' => 'Las tareas solo pueden depender de tareas del mismo espacio.',
        'desktop_task_depend_loop' => 'Eso crearía un bucle: las dos tareas estarían esperando cada una a la otra.',
        'desktop_enter_comment' => 'Introduce un comentario.',
        'desktop_enter_note_title' => 'Introduce un título para la nota.',
        'desktop_enter_section_name' => 'Introduce un nombre de sección.',
        'desktop_section_name_too_long' => 'Ese nombre es demasiado largo.',
        'desktop_no_transport' => 'Sin transporte.',
        'desktop_history_online_only' => 'El historial anterior solo se puede obtener mientras este equipo está en línea.',
        'desktop_sync_already_active' => 'La sincronización ya está activa para el perfil de este equipo. Inténtalo de nuevo en un momento.',
        'desktop_invalid_saved_account' => 'Cuenta guardada no válida.',
        'desktop_profile_closed' => 'Este perfil está cerrado.',
        'desktop_account_mismatch' => 'La cuenta guardada no coincide con este perfil.',
        'desktop_opening_workspace' => 'Abriendo tu área de trabajo guardada…',
        'desktop_workspace_open_failed' => 'No se pudo abrir tu área de trabajo guardada. Inténtalo de nuevo.',
        'desktop_sync_dismiss' => 'Descartar',
        'desktop_sync_needs_sign_in' => 'Inicia sesión para sincronizar',
        'desktop_sync_locked_body' => 'Tus tareas locales siguen disponibles, pero los cambios están bloqueados hasta que este equipo inicie sesión de nuevo.',
        'desktop_sync_review_heading' => 'Revisión de sincronización',
        'desktop_sync_needs_attention' => 'La sincronización necesita atención. Tus tareas locales siguen disponibles.',
        'desktop_sync_changes_need_review' => 'Algunos cambios guardados necesitan revisión. No se han eliminado.',
        'desktop_sync_now' => 'Sincronizar ahora',
        'desktop_sync_leave_it' => 'Déjalo así',
        'desktop_sync_change_back' => 'Vuelve a aplicar mi cambio',
        'mobile_sync_leave_all' => 'Déjalos todos',
        'desktop_rail_full' => 'La barra lateral admite :count espacios. Desancla uno para añadir otro.',
        'mobile_sync_pin_lost' => '“:title” no se ha fijado',
        'desktop_sync_working_offline' => 'Trabajando sin conexión',
        'desktop_sync_offline_body' => 'Tus tareas locales siguen disponibles. La sincronización se reanudará cuando este equipo pueda conectarse a :app.',
        'desktop_sync_try_sync' => 'Intentar sincronizar',
        'desktop_sync_heading' => 'Sincronizando',
        'desktop_sync_updating_body' => 'Actualizando tus tareas locales.',
        'desktop_lost_files_notice' => 'Estos archivos no se adjuntaron porque :app se cerró antes de que la tarea terminara de guardarse: :files. Las tareas se guardaron; adjunta los archivos de nuevo.',
        'desktop_language_busy' => 'Primero termina o cierra el añadido rápido: puede que los adjuntos aún se estén subiendo.',
        'desktop_menu_file' => 'Archivo',
        'desktop_menu_edit' => 'Edición',
        'desktop_menu_format' => 'Formato',
        'md_bold' => 'Negrita',
        'md_italic' => 'Cursiva',
        'md_underline' => 'Subrayado',
        'md_highlight' => 'Resaltado',
        'md_strike' => 'Tachado',
        'md_paragraph' => 'Párrafo',
        'md_heading_1' => 'Encabezado 1',
        'md_heading_2' => 'Encabezado 2',
        'md_heading_3' => 'Encabezado 3',
        'md_numbered_list' => 'Lista numerada',
        'md_list' => 'Lista con viñetas',
        'md_checklist' => 'Lista de comprobación',
        'md_quote' => 'Cita',
        'md_code' => 'Código',
        'md_code_block' => 'Bloque de código',
        'md_link' => 'Enlace',
        'desktop_menu_shortcuts' => 'Atajos de teclado',
        'desktop_menu_go' => 'Ir',
        'desktop_menu_window' => 'Ventana',
        'desktop_menu_help' => 'Ayuda',
        'desktop_menu_guide' => 'Guía',
        'desktop_menu_about' => 'Acerca de :app…',
        'desktop_menu_check_updates' => 'Buscar actualizaciones…',
        'desktop_menu_update_to' => 'Actualizar a :app :version…',
        'desktop_menu_export_diagnostics' => 'Exportar diagnóstico…',
        'desktop_menu_new_task' => 'Nueva tarea',
        'desktop_menu_new_task_ellipsis' => 'Nueva tarea…',
        'desktop_menu_new_note' => 'Nueva nota…',
        'desktop_menu_new_focus' => 'Nueva sesión de enfoque',
        'desktop_menu_open_app' => 'Abrir :app',
        'desktop_menu_find' => 'Buscar',
        'desktop_menu_settings' => 'Ajustes…',
        'desktop_menu_forward' => 'Adelante',
        'desktop_menu_close_window' => 'Cerrar ventana',
        'desktop_menu_open_at_login' => 'Abrir al iniciar sesión',
        'desktop_menu_quit' => 'Salir de :app',
        'desktop_menu_undo' => 'Deshacer',
        'desktop_menu_redo' => 'Rehacer',
        'desktop_menu_cut' => 'Cortar',
        'desktop_menu_copy' => 'Copiar',
        'desktop_menu_paste' => 'Pegar',
        'desktop_menu_select_all' => 'Seleccionar todo',
        'desktop_menu_minimize' => 'Minimizar',
        'desktop_menu_hide' => 'Ocultar :app',
        'desktop_menu_hide_others' => 'Ocultar otros',
        'desktop_menu_show_all' => 'Mostrar todo',
        // ── A1 desktop Settings: the rail and the Desktop tab — the copies are in TranslationsAgreeTest::COPIED ──
        'desktop_settings_section_account' => 'Cuenta',
        'desktop_settings_section_preferences' => 'Preferencias',
        'desktop_settings_section_connections' => 'Conexiones',
        'desktop_settings_notifications' => 'Notificaciones',
        'desktop_settings_new_tasks' => 'Tareas nuevas',
        'desktop_settings_goals' => 'Objetivos',
        'desktop_settings_focus' => 'Enfoque',
        'desktop_settings_calendars' => 'Calendarios',
        'desktop_settings_mail_to_task' => 'Correo a tarea',
        'desktop_settings_search_label' => 'Buscar entre las pestañas de ajustes…',
        'desktop_settings_search_placeholder' => 'Buscar en los ajustes…',
        'desktop_settings_search_none' => 'Ningún ajuste coincide con «:term».',
        'desktop_settings_timezone_narrow' => 'Escribe más para acotar la lista',
        'desktop_settings_save' => 'Guardar',
        'desktop_settings_desktop' => 'App de escritorio',
        // Las subpestañas de la pestaña App de escritorio (demasiado para una sola página).
        'desktop_settings_desktop_shortcuts' => 'Atajos',
        'desktop_settings_desktop_calendars' => 'Calendarios y recordatorios',
        'desktop_settings_read_only' => 'Este dispositivo se vinculó solo para lectura, así que no puede cambiar los ajustes.',
        'desktop_settings_open_at_login_hint' => 'Abre :app cuando inicias sesión en este ordenador.',
        'desktop_setting_notes_in_window' => 'Abrir las notas en una ventana nueva',
        'desktop_setting_notes_in_window_hint' => 'La nota que eliges se abre en su propia ventana en lugar de junto a la lista.',
        'desktop_setting_spotlight' => 'Mostrar notas y tareas en Spotlight',
        'desktop_setting_spotlight_hint' => 'Busca una nota o una tarea abierta por su título desde Spotlight. Si lo desactivas, se quitan de Spotlight.',
        'desktop_link_missing' => 'Este elemento no está en este dispositivo: puede que aún no se haya sincronizado o que pertenezca a otra cuenta.',
        // S2a: this computer's own task reminders (Settings › Desktop, and a notification's buttons).
        'desktop_reminders_on' => 'Recuérdamelo en este Mac',
        'desktop_reminders_on_windows' => 'Recuérdamelo en este ordenador',
        'desktop_reminders_on_hint' => 'Este Mac te avisa de tus recordatorios de tareas por sí mismo, incluso sin conexión. Es un canal propio: nunca silencia los recordatorios por correo ni en el teléfono. La configuración del sistema aún puede bloquear las notificaciones de :app.',
        'desktop_reminders_on_hint_windows' => 'Este ordenador te avisa de tus recordatorios de tareas por sí mismo, incluso sin conexión. Es un canal propio: nunca silencia los recordatorios por correo ni en el teléfono. La configuración del sistema aún puede bloquear las notificaciones de :app.',
        'desktop_reminders_on_zone' => 'Suena según el reloj de este ordenador (:zone).',
        'desktop_reminder_done' => 'Hecho',
        'desktop_reminder_snooze' => 'Posponer 10 min',
        // S2b: the reminders row's link to the system settings; the Dock badge and the tray's Today rows (Settings › Desktop).
        'desktop_reminders_settings' => 'Configuración de notificaciones',
        'desktop_reminders_blocked' => 'Las notificaciones están bloqueadas en Ajustes del Sistema.',
        // The reminders row's notification status: the Allow button, and why nothing rings.
        'desktop_reminders_not_asked' => 'Notificaciones: aún no solicitadas.',
        'desktop_reminders_allowed' => 'Notificaciones: permitidas.',
        'desktop_reminders_allow' => 'Permitir notificaciones',
        'desktop_reminders_unbundled' => 'No se ejecuta desde :app.app: esta compilación no puede sonar recordatorios.',
        'desktop_reminders_diagnostic' => 'En espera en macOS: :pending · Último error: :error',
        'desktop_reminders_no_error' => 'ninguno',
        'desktop_badge_on' => 'Mostrar el número de tareas vencidas en el Dock',
        'desktop_tray_today_on' => 'Icono y panel en la barra de menús',
        'desktop_tray_today_empty' => 'No hay tareas para mostrar',
        'desktop_tray_needs_you' => 'Te necesita ahora',
        'desktop_tray_next_seven' => 'Próximos 7 días',
        'desktop_tray_open_main' => 'Abrir ventana principal',
        'desktop_tray_search_waiting' => 'Escribe al menos dos caracteres para buscar tareas y notas.',
        'desktop_tray_search_empty' => 'Ninguna tarea o nota coincide con tu búsqueda.',
        'desktop_tray_open_note_in_app' => 'Abrir en la aplicación',
        'desktop_tray_new' => 'Nuevo',
        'desktop_tray_view_options' => 'Opciones de vista',
        'desktop_tray_group_by' => 'Agrupar por',
        'desktop_tray_sort_by' => 'Ordenar por',
        'desktop_tray_order' => 'Orden',
        'desktop_tray_date' => 'Fecha',
        'desktop_tray_title' => 'Título',
        'desktop_tray_none' => 'Ninguno',
        'desktop_tray_ascending' => 'Ascendente',
        'desktop_tray_descending' => 'Descendente',
        'desktop_tray_more_actions' => 'Más acciones',
        'desktop_tray_notes' => 'Notas',
        'desktop_tray_latest' => 'Recientes',
        'desktop_tray_no_recent_notes' => 'No hay notas recientes.',
        'desktop_tray_no_pinned_notes' => 'No hay notas fijadas.',
        'desktop_tray_today_on_windows' => 'Icono y panel en la bandeja del sistema',
        // S1a: Settings › Desktop › Mac calendars, and an event with no title.
        'desktop_mac_calendars' => 'Calendarios del Mac',
        'desktop_mac_calendars_hint' => 'Muestra junto a tus tareas los eventos de los calendarios que elijas, solo lectura. Se quedan en este Mac: :app nunca los guarda ni los sube.',
        'desktop_mac_calendars_denied' => 'El acceso a los calendarios está desactivado para :app en Ajustes del Sistema › Privacidad y seguridad › Calendarios.',
        'desktop_mac_calendars_restricted' => 'El acceso a los calendarios está restringido en este Mac, por un perfil del dispositivo o por Tiempo de uso.',
        'desktop_mac_calendars_unavailable' => 'Esta copia de :app no puede leer los calendarios.',
        'desktop_mac_calendars_settings' => 'Ajustes de privacidad de los calendarios',
        'desktop_mac_calendars_none' => 'No hay calendarios en este Mac.',
        'desktop_mac_event_untitled' => '(Ocupado)',
        // S1b: Ajustes › Escritorio › "Importar desde Recordatorios…".
        'desktop_reminders_import' => 'Importar desde Recordatorios…',
        'desktop_reminders_import_hint' => 'Lee una vez la lista que elijas. Nada vuelve, la lista queda intacta y :app nunca escribe en Recordatorios.',
        'desktop_reminders_import_denied' => 'El acceso a Recordatorios está desactivado para :app en Ajustes del Sistema › Privacidad y seguridad › Recordatorios.',
        'desktop_reminders_import_restricted' => 'El acceso a Recordatorios está restringido en este Mac, por un perfil del dispositivo o por Tiempo de uso.',
        'desktop_reminders_import_unavailable' => 'Esta copia de :app no puede leer tus recordatorios.',
        'desktop_reminders_import_settings' => 'Ajustes de privacidad de Recordatorios',
        'desktop_reminders_import_grant' => 'Permitir acceso',
        'desktop_reminders_import_choose_list' => 'Elige una lista',
        'desktop_reminders_import_none' => 'No hay listas de recordatorios en este Mac.',
        'desktop_reminders_import_choose_board' => 'Elige un espacio',
        'desktop_reminders_import_button' => 'Importar',
        'desktop_reminders_import_summary' => 'Importadas :imported · ya presentes :already · :repeats repeticiones no incluidas',
        'desktop_reminders_import_failed' => 'No se pudo completar la importación. Inténtalo de nuevo.',
        'desktop_reminders_import_untitled' => 'Recordatorio sin título',
        'desktop_settings_email_browser' => 'Cambiar en el navegador',
        'desktop_settings_email_show_address' => 'Mostrar dirección',
        'desktop_settings_email_show_address_hint' => 'Se abre en tu navegador, con la sesión ya iniciada con esta cuenta.',
        'desktop_app_icon_hint' => 'Qué icono aparece en el Dock de este Mac. El icono de la barra de menús no cambia.',
        // ── A3 desktop Settings: Calendarios — las direcciones de los feeds, la conexión con Google y la creación/regeneración de feeds se hacen en el navegador ──
        'desktop_settings_calendars_show_in_browser' => 'Mostrar en tu navegador',
        'desktop_settings_calendars_google_connect_warning' => 'Esto abre tu navegador y vincula la cuenta de :app que esté conectada allí — inicia sesión con esta cuenta primero si aún no lo has hecho.',
        'desktop_settings_workspace' => 'Ajustes del área de trabajo',
        'desktop_settings_workspace_general' => 'General',
        'desktop_settings_workspace_people' => 'Personas',
        'desktop_settings_workspace_teams' => 'Equipos',
        'desktop_settings_workspace_reminders' => 'Recordatorios',
        'desktop_settings_workspace_ai' => 'Asistencia IA',
        'desktop_settings_workspace_templates' => 'Plantillas',
        'desktop_settings_workspace_payments' => 'Pagos',
        'desktop_settings_workspace_new' => 'Crea otra área de trabajo',
        'desktop_settings_workspace_invite_for' => 'Para :name. Envíaselo a la persona; no se volverá a mostrar.',
        'desktop_settings_workspace_teams_browser' => 'Crea y edita equipos en tu navegador',
        'desktop_settings_space' => 'Ajustes del espacio',
        'desktop_settings_space_share_browser' => 'Muestra la dirección en tu navegador',
        'desktop_settings_workspace_templates_empty' => 'Esta área de trabajo aún no tiene plantillas.',
        'desktop_settings_workspace_template_name' => 'Nombre de la plantilla',
        'desktop_settings_workspace_member_note' => 'El resto de los ajustes de esta área de trabajo son para sus administradores.',
        'desktop_settings_workspace_plan_browser' => 'Cambia el plan en tu navegador',
        'desktop_settings_workspace_waiver_browser' => 'Solicítalo en tu navegador',
        'desktop_settings_dateline_profile' => 'Tu cuenta',
        'desktop_settings_dateline_appearance' => 'Cómo se ven tus pantallas: solo tuyo',
        'desktop_settings_dateline_notifications' => 'Solo tuyos — nadie más los ve ni los cambia',
        'desktop_settings_dateline_new_tasks' => 'Cómo se abre tu añadido rápido — solo tuyo',
        'desktop_settings_dateline_focus' => 'Cómo funciona tu temporizador, y si cuenta.',
        'desktop_settings_dateline_habits' => 'Si Hábitos aparece en la barra, y la moneda del alijo.',
        'desktop_settings_dateline_calendars' => 'Tu trabajo y tu semana, en las dos direcciones',
        'desktop_settings_dateline_email' => 'Tu propia dirección y lo que llega a ella',
        'desktop_section_back' => 'Volver a tu trabajo',
        'desktop_collaboration' => 'Colaboración',
        'desktop_personal_workspace' => 'Área de trabajo personal',
        'desktop_workspace_which_show' => 'Mostrar',
        'desktop_quit_sync_waiting' => 'Enviando tus cambios… (:count restantes)',
        'desktop_quit_sync_stuck' => 'Algunos cambios no se pudieron enviar. Se enviarán la próxima vez.',
        'desktop_quit_now' => 'Salir ahora',
        'quick_duration' => 'Duración',
        'quick_duration_custom' => 'p. ej. 45, 1h30',
        'quick_description_placeholder' => 'Añade una descripción…',
        'add_block' => 'Añadir bloque',
        'quick_cancel' => 'Cancelar',
        'quick_hint' => ':keys añadir · esc cerrar',
        'quick_add_no_labels' => 'Aún no hay etiquetas.',
        'quick_add_no_sections' => 'Aún no hay secciones. Todo queda en Sin sección hasta que añadas una.',
        'quick_priority_none' => 'Sin prioridad',
        'quick_task_added' => 'Añadida «:title»',
        'quick_block_added' => 'Bloque añadido',
        'quick_added_count' => ':count añadidas',
        'quick_block_ignores' => 'No se usa en un bloque de tiempo; se guarda para una tarea.',
    ],

    // ───────────────── las palabras con las que el añadido rápido lee una fecha
    //
    // ⚠️ NO EN EL BLOQUE `js`, y no puede estar ahí: los controladores le pasan
    // al navegador `(array) __('app.js')` y `window.t()` devuelve UNA cadena
    // por clave. Un analizador necesita la lista entera, así que es
    // quick-add.blade.php quien envía este bloque como su propio blob
    // json_encode()ado.
    //
    // ⚠️ SEPARADAS POR UNA BARRA, NO UN ARRAY: es una regla, no un estilo.
    // TasksTranslationsTest aplana UN nivel y compara las claves de los tres
    // ficheros: con arrays cada sinónimo sería una clave propia
    // (`quick_add_words.tomorrow.1`), y un idioma que conociera uno más que el
    // inglés fallaría la comparación por conocerse mejor a sí mismo. Como una
    // sola cadena por concepto, cada fichero lista las grafías que quiera.
    //
    // ⚠️ LOS NOMBRES DE LOS DÍAS Y LOS MESES NO ESTÁN, a propósito: los da Intl
    // en el navegador, según el idioma de la página — la misma regla que
    // web/dueLabel.ts declara al principio del fichero, y por el mismo motivo.
    // `am`/`pm` faltan por la razón contraria: son abreviaturas latinas,
    // iguales en los tres idiomas.
    //
    // ⚠️ UNA ENTRADA PUEDE TENER VARIAS PALABRAS, Y SE SOLAPAN A PROPÓSITO —
    // "esta noche" empieza por "esta", el italiano "fine settimana" acaba en
    // "settimana". El analizador debe probar primero la coincidencia MÁS
    // LARGA: en el orden de la tabla leería "esta noche" como *esta* con una
    // palabra suelta detrás.
    //
    // Todo se compara en minúsculas y con los acentos puestos.
    'quick_add_words' => [
        'today' => 'hoy',
        // ⚠️ "mañana" es también "por la mañana". Se lee como fecha, que es
        // lo que se escribe en esta casilla — y la ficha dice qué día ha
        // entendido antes de que nadie pulse Intro.
        'tomorrow' => 'mañana',
        'yesterday' => 'ayer',
        'tonight' => 'esta noche',
        'weekend' => 'fin de semana',
        // "el próximo lunes" — el de después del lunes de esta semana.
        'next' => 'próximo|próxima|que viene',
        // "este viernes" — el de la semana en la que estamos.
        'this' => 'este|esta',
        // "en 2 días". La palabra es obligatoria: un número suelto nunca es
        // una fecha.
        'in' => 'en|dentro de',
        // "en una semana", donde la cuenta es una palabra en vez de una cifra.
        'article' => 'un|una',
        'day' => 'día|días',
        'week' => 'semana|semanas',
        'month' => 'mes|meses',
        'year' => 'año|años',
        // Se la traga delante de una hora, para que "a las 10:30" no deje un
        // "a las" en el nombre de la tarea.
        'at' => 'a las|a la',
        // ───────────────────────────── y cada cuánto vuelve a aparecer la tarea
        //
        // ⚠️ SE LEE ANTES QUE LA FECHA: "todos los lunes" lleva dentro un día
        // de la semana, y si no las reglas de fecha se lo quedarían como
        // vencimiento dejando "todos los" en el nombre de la tarea.
        'every' => 'cada|todos los|todas las',
        // "cada día laborable" es una regla SEMANAL con de lunes a viernes: no
        // hay una frecuencia laborable, ni aquí ni en el esquema. Se prueba
        // antes que `day`, porque "días laborables" empieza por una grafía suya.
        // ⚠️ EL SINGULAR PRIMERO: el selector escribe la primera grafía de la
        // lista — «cada día laborable» — mientras que para reconocerla el orden
        // da igual, porque el analizador las ordena de más larga a más corta.
        'weekday' => 'día laborable|días laborables|entre semana',
        // "todos los lunes y jueves" — una sola regla, dos días por semana.
        'and' => 'y|e',
        // ⚠️ NO HAY UN «semanalmente» SUELTO, y no es un olvido: una palabra
        // así se quedaba con la primera palabra de títulos muy comunes, y lo
        // que coincide se quita del título. La palabra clave es lo que
        // distingue una instrucción de una frase.
        // the newer sentence words: "day after tomorrow", clock-less times of day, durations, reminders
        'after_tomorrow' => 'pasado mañana',
        'hour' => 'hora|horas',
        'minute' => 'minuto|minutos|min',
        'for' => 'durante|por',
        'morning' => 'por la mañana|de la mañana|en la mañana',
        'noon' => 'mediodía|medio día',
        'afternoon' => 'por la tarde|de la tarde|en la tarde',
        'evening' => 'por la noche|de la noche|en la noche',
        'end_of_month' => 'fin de mes|finales de mes',
        'remind' => 'recuérdame|recuerdame|recordatorio',
        'before' => 'antes',
    ],
    'pin_limit_reached' => 'Puedes fijar hasta :count tareas. Desfija una para hacer sitio.',
    'quick_no_date' => 'Sin fecha',
    'quick_pinned' => 'Fijadas',
    'quick_held' => 'Pospuestas y algún día',
    'quick_waiting' => 'Esperando a otros',
    'quick_done_week' => 'Hechas en los últimos 7 días',
    'home_pinned_heading' => 'Fijadas',
    'home_pinned_all' => 'Ver todas las fijadas',

    // ──────────────────────────────────────────────── las columnas de la lista
    //
    // ⚠️ QUÉ COLUMNAS MUESTRA UNA LISTA ES DECISIÓN DE QUIEN LEE, guardada por
    // administrador y por espacio — ver App\Services\Tasks\ColumnPreference.
    'column_options' => 'Opciones de :name',
    'move_column' => 'Mover columna',
    'move_column_left' => 'Mover a la izquierda',
    'move_column_right' => 'Mover a la derecha',
    'hide_column' => 'Ocultar columna',
    'add_column' => 'Añadir columna',
    'no_hidden_columns' => 'Todas las columnas están visibles.',
    'manage_fields' => 'Gestionar campos personalizados',
    'group_by_this' => 'Agrupar por esta columna',
    'task_done' => 'Hecho',
    'task_visibility' => 'Visibilidad',
    'visibility_only_me' => 'Solo yo',
    'add_due_date' => 'Añadir fecha de vencimiento',

    // ────────────────────────────────────────────────── el espacio de prueba
    //
    // ⚠️ SE ESCRIBE EN LA BASE DE DATOS UNA SOLA VEZ, en el idioma que el admin
    // estaba leyendo la primera vez que abrió el módulo — véase
    // App\Services\Tasks\TaskDemoSpaceService. Cambiar una línea aquí cambia los
    // espacios que se creen a partir de ahora y ninguno de los ya creados.
    'demo' => [
        'space_name' => 'Espacio de prueba',
        'space_description' => 'Un espacio tuyo para practicar. Aquí no hay trabajo real: renómbralo, vacíalo o elimínalo cuando quieras.',

        'section_todo' => 'Por hacer',
        'section_doing' => 'En curso',
        'section_done' => 'Hecho',

        'label_start' => 'Empieza aquí',
        'label_try' => 'Pruébalo',
        'label_later' => 'Más adelante',

        'field_effort' => 'Esfuerzo',
        'effort_small' => 'Poco',
        'effort_medium' => 'Medio',
        'effort_large' => 'Mucho',

        'task_welcome' => 'Empieza aquí: este espacio está para romperlo',
        'task_welcome_body' => "Todo lo que ves está hecho para practicar, así que da igual lo que le hagas.\n\n- **Abre una tarjeta** para ver su descripción, sub-tareas, etiquetas y fechas.\n- **Arrastra una tarjeta** entre columnas. Suéltala en **Hecho** y el task se completa solo.\n- **Cambia de vista** con Board / Lista / Calendario arriba de la página.\n- **Filtra y ordena** desde la barra de herramientas: por responsable, prioridad, etiqueta o fecha.\n- **Pulsa Q** para escribir una tarea entera en una línea, y **S** para buscar.\n- Cuando termines, elimina este espacio desde sus ajustes.",

        'task_drag' => 'Arrastra esta tarjeta a En curso',
        'task_drag_body' => 'Cógela por cualquier punto y suéltala en la columna de al lado. En el móvil, ábrela y cambia la sección desde dentro.',

        'task_subtasks' => 'Abre este: tiene sub-tareas',
        'task_subtasks_body' => 'Las sub-tareas están en el panel que se abre. Marca una, añade una tuya, o abre una para darle sus propias sub-tareas.',
        'subtask_done' => 'Una sub-tarea ya completada',
        'subtask_open' => 'Una sub-tarea que tiene la suya',
        'subtask_nested' => 'Y aquí está esa',

        'task_filters' => 'Prueba los filtros y el menú de orden',
        'task_filters_body' => 'Este no tiene responsable, tiene prioridad baja y una fecha dentro de diez días: filtra por cualquiera de los tres y míralo aparecer y desaparecer. Los filtros van en la barra de direcciones, así que una vista filtrada se le puede enviar a alguien.',

        'task_quick_add' => 'Escribe una tarea entera en una línea',
        'task_quick_add_body' => "Pulsa **Q** en cualquier punto de :app y escribe la tarea como la dirías en voz alta.\n\n- `mañana 10:30` fija el día y la hora. También valen `próximo lunes`, `en 3 días` y `2 sep`. Escribe `10:30-11:00` y toma también la duración.\n- `@nombre` se la asigna a alguien, `#etiqueta` la etiqueta, `>columna` la archiva.\n- `/espacio` la manda a otro sitio: otro espacio, o tu propia lista.\n- De `!1` a `!4` eligen la prioridad, de más urgente a menos.\n\nLo que ha entendido se resalta mientras escribes y se repite debajo, así no decide nada a escondidas. Lo que no querías, quítalo con un clic.\n\n**S** busca: en un espacio abre la casilla de ese espacio, y en el resto busca en todos los que puedas ver.",

        'task_repeats' => 'Este se repite, y todo su calendario cabe en un botón',
        'task_repeats_body' => "Ábrelo y pulsa el botón de la fecha. Inicio, día, hora, recordatorio, repetición y duración están todos detrás, en dos pestañas.\n\n- **Fecha** — los atajos (Hoy, Mañana, Próxima semana, Esta noche), un mes que puedes pasar y las horas de media en media. Si prefieres, escríbela: valen tanto `9:30` como `930`.\n- **Recordatorio** — con cuánta antelación quieres que te avisen: a la hora, 5 o 30 minutos, una hora, un día, dos días o una semana. Este está media hora antes.\n- **Repetir** — este vuelve cada semana. Complétalo y el siguiente aparece siete días después: la regla cuenta desde que lo completas, no desde el calendario, así que no se acumula nada mientras el espacio está cerrado.\n- **Duración**, en la segunda pestaña — cuánto dura el trabajo. Es lo que lo dibuja como un bloque en la vista Día, con su longitud escrita junto al nombre. Este dura una hora y media.\n\nNo se escribe nada hasta que pulsas **OK**, y vaciar tampoco: **Borrar** deja el panel en blanco, y luego es OK quien lo hace de verdad.",

        'task_overdue' => 'Este va tarde, y lo dice',
        'task_overdue_body' => 'Una fecha pasada se escribe en rojo en todas partes. Cambia la fecha o completa el task para quitarlo.',

        'task_views' => 'Mira este espacio como lista, y luego como calendario',
        'task_views_body' => "Las tres vistas muestran los mismos tasks con los mismos filtros. La lista añade columnas que puedes ocultar, reordenar y ordenar desde sus encabezados.\n\nEste dura tres días, así que el calendario lo dibuja como una barra en vez de como un punto. Pulsa la barra: **Mayús + ←** o **→** la desplaza entera un día, y **Alt + ←** o **→** mueve solo su extremo final, que es lo que dura el trabajo. En la vista Día va en la franja de encima de las horas y dice qué día empezó.",

        'task_blocked' => 'Este espera a dos cosas',
        'task_blocked_body' => "Todavía no puede empezar, y la fila lo dice — pero el reloj de arena cuenta **una**, no dos.\n\nÁbrelo y lee **Dependencias**. Espera a una tarjeta que sigue En curso y a otra que ya está en Hecho, y un bloqueo ya terminado deja de estorbar: se dibuja marcado y tachado, y deja de contar. La regla es esa — el número es lo que sigue bloqueando, no cuántos enlaces hay.\n\nAñade uno tú con **Añade algo a lo que deba esperar…**. El selector ofrece los tasks de este espacio agrupados por columna, y rechaza un enlace que cerraría un bucle, porque un trabajo en bucle no podría empezar nunca.\n\nNada queda bajo llave, eso sí. Un task bloqueado se puede completar igual: se te pregunta antes, y luego se hace.",

        'task_blocker' => 'Termina este y se libera otro',
        'task_blocker_body' => "Ábrelo: bajo **Dependencias**, **Bloquea** nombra la tarjeta que está parada por su culpa. Es el mismo enlace leído por el otro extremo, así que nunca se escribe dos veces y los dos no pueden contradecirse.\n\nEsa lista es de solo lectura a propósito. Una dependencia se corta desde el lado que espera, donde se ve qué cambia cortarla.",

        'task_files' => 'Suelta un archivo en esta tarjeta',
        'task_files_body' => "Ábrela y suéltalo en el recuadro de puntos — o varios a la vez, que suben uno detrás de otro. Un archivo soltado en cualquier otro punto del panel se absorbe sin daño, en lugar de llevarse la página por delante.\n\nCasi todo lo que adjuntes se puede leer sin guardarlo antes. Las imágenes, los PDF y el texto de cualquier tipo se abren ahí, el sonido y el vídeo se reproducen ahí, un **.docx** o un **.xlsx** se muestra como un PDF hecho a partir de él, y un **.zip** enumera lo que lleva dentro sin descomprimirse.",

        'task_duplicate' => 'Copia una columna entera, no una tarjeta',
        'task_duplicate_body' => "Cambia a **Lista** y usa los **⋯** que hay junto al nombre de una columna: **Duplicar sección**, y luego dónde va — **En este espacio**, **En otro espacio…** o **En un nuevo espacio…**. Un plan que ya has hecho una vez pasa a ser un plan que puedes repetir.\n\nEliges dónde acaba — este espacio u otro —, cómo se llama la copia y qué viaja exactamente con ella: descripciones, sub-tareas, etiquetas, campos personalizados, responsable, seguidores, adjuntos y las dependencias entre los tasks copiados. Los comentarios, el historial, el tiempo registrado y las reglas de repetición no viajan nunca, y las copias empiezan sin terminar. Si la mandas a otro espacio, las etiquetas y los campos que ese no tenga se quedan atrás, y también quien no pueda abrirlo.\n\n**Empezar las copias el** es la parte que conviene saber. Dale un día y el plan entero se traslada allí: la fecha más temprana de la sección aterriza ese día y todas las demás mantienen su distancia con ella, así que un plan de tres semanas sigue durando tres semanas. Déjalo vacío y las fechas se copian tal cual.",

        'task_finished' => 'Algo ya terminado',
        'task_finished_body' => 'Los tasks completados siguen en el espacio hasta que los ocultes: en la barra de herramientas está el interruptor.',
        'task_finished_blocking' => 'También es la mitad terminada de la lección de dos tarjetas más arriba: algo en **Por hacer** estaba esperando a esta, y completarla es lo que allí la dibujó marcada y tachada.',
    ],
    'sort_title' => 'Nombre',
    'sort_dir_title_asc' => 'De la A a la Z',
    'sort_dir_title_desc' => 'De la Z a la A',

    // ── La exención sin ánimo de lucro ───────────────────────────────────
    'system_nonprofits' => 'Sin ánimo de lucro',

    // ── Sistema › Espacios huérfanos ─────────────────────────────────────
    'system_spaces' => 'Espacios huérfanos',

    // ── Sistema › Áreas de trabajo huérfanas ─────────────────────────────
    'system_workspaces' => 'Áreas de trabajo huérfanas',
    'system_workspaces_count' => '{0} ninguna área huérfana|{1} un área de trabajo|[2,*] :count áreas de trabajo',
    'system_workspaces_search' => 'Nombre del área de trabajo',
    'system_workspaces_none' => 'En todas las áreas de trabajo hay alguien.',
    'system_workspaces_lead' => 'Áreas de trabajo en las que no hay nadie — y que nadie puede cerrar tampoco, porque toda ruta que lo haría pide ser administrador de una y no queda ninguno. Conservan sus espacios, sus tareas y su plan hasta que alguien inicie la cuenta atrás desde aquí.',
    'system_workspaces_col_workspace' => 'Área de trabajo',
    'system_workspaces_col_plan' => 'Plan',
    'system_workspaces_col_members' => 'Personas',
    'system_workspaces_col_spaces' => 'Espacios',
    'system_workspaces_col_tasks' => 'Tareas',
    'system_workspaces_col_reason' => 'Por qué',
    'system_workspaces_col_created' => 'Creada',
    'system_workspace_reason_nobody' => 'Quien estaba fue borrado o retirado',
    'system_workspace_reason_suspended' => 'Quien está, está suspendido',
    'system_workspace_reason_dangling' => 'Su persona ya no está',
    'system_workspace_reason_suspended_hint' => 'Recuperable. Levantar la suspensión la devuelve — por eso la cuenta atrás no se puede iniciar desde aquí.',
    'system_workspace_reason_dangling_hint' => 'Un área personal cuya cuenta (:id) no terminó de borrarse. Termina eso primero desde la consola.',
    'system_workspace_schedule' => 'Iniciar la cuenta atrás',
    'system_workspace_schedule_body' => 'Dentro de :days días :name se borra del todo, con :spaces y :tasks. Todas las tablas dependen de esa única fila y no hay forma de deshacerlo en ninguna parte de este producto.',
    'system_workspace_schedule_note' => 'Hasta entonces queda intacta, y la cuenta atrás se puede parar desde esta página.',
    'system_workspace_schedule_confirm' => 'Escribe :name para confirmar',
    'system_workspace_scheduled' => ':name se borrará el :date.',
    'system_workspace_cancel' => 'Parar la cuenta atrás',
    'system_workspace_cancelled' => ':name ya no se va a borrar.',
    // ⚠️ NOT `system_workspace_due` — that key already exists above this file's `js`
    // group ("Winding up on", the card label on a workspace's page) and a second
    // definition here silently won, printing a literal `:date` on that card.
    'system_workspace_deleting' => 'Se borra el :date',
    'system_workspace_spaces_count' => '{0} ningún espacio|{1} un espacio|[2,*] :count espacios',
    'system_workspace_tasks_count' => '{0} ninguna tarea|{1} una tarea|[2,*] :count tareas',
    'system_workspace_occupied' => 'Ahora hay alguien en esa área de trabajo. No se programó nada.',
    'system_workspace_suspended_refused' => 'Quien está en esa área de trabajo está suspendido, no borrado. Levanta la suspensión en su lugar.',
    'system_workspace_unknown' => 'Ningún área de trabajo tiene ese id.',
    'system_workspace_name_mismatch' => 'Ese no es su nombre. No se programó nada.',
    'system_workspace_already_due' => 'Esa área de trabajo ya se va a borrar.',
    'system_workspace_not_due' => 'Esa área de trabajo no se va a borrar.',
    'system_workspace_not_ours' => 'Hay alguien en esa área de trabajo, así que son sus administradores quienes pueden parar la cuenta atrás. No se cambió nada.',
    'system_workspace_not_written' => 'No se pudo escribir. No se cambió nada — inténtalo otra vez, y mira el log si vuelve a pasar.',
    'system_spaces_count' => '{0} ningún espacio huérfano|{1} un espacio|[2,*] :count espacios',
    'system_spaces_search' => 'Nombre del espacio o del área de trabajo',
    'system_spaces_none' => 'Todos los espacios tienen a alguien que puede abrirlos.',
    'system_spaces_lead' => 'Espacios que nadie puede abrir. Borrar una cuenta se lleva sus accesos, así que un espacio privado cuyo único miembro era esa persona se queda aquí con sus tareas — invisible para cualquier otra pantalla, porque la papelera se dibuja con los espacios que quien lee puede alcanzar.',
    'system_spaces_col_space' => 'Espacio',
    'system_spaces_col_workspace' => 'Área de trabajo',
    'system_spaces_col_tasks' => 'Tareas',
    'system_spaces_tasks_count' => '{0} ninguna tarea|{1} una tarea|[2,*] :count tareas',
    'system_spaces_col_reason' => 'Por qué',
    'system_spaces_col_created' => 'Creado',
    'system_space_archived' => 'Archivado',
    'system_space_reason_nobody' => 'Quien podía abrirlo fue borrado',
    'system_space_reason_suspended' => 'Quien puede abrirlo está suspendido',
    'system_space_reason_dangling' => 'Un permiso nombra una cuenta que no está',
    'system_space_reason_suspended_hint' => 'Recuperable. Levantar la suspensión lo devuelve — por eso no se puede podar desde aquí.',
    'system_space_reason_dangling_hint' => 'Un borrado no llegó al final. Termínalo desde la consola para esa cuenta antes de podar este.',
    'system_space_trash' => 'Mover a la papelera',
    'system_space_trash_body' => 'Todo lo que hay en :name va a la papelera — :tasks en :workspace. Nadie en el producto puede sacarlo, porque la papelera se dibuja con los espacios que quien lee puede alcanzar y a este no llega nadie.',
    'system_space_trash_note' => 'Se borra del todo :days días después, con la limpieza que vacía todas las papeleras.',
    'system_space_trash_confirm' => 'Escribe :name para confirmar',
    'system_space_trashed' => ':name está en la papelera.',
    'system_space_reachable' => 'Ahora alguien puede abrir ese espacio. No se borró nada.',
    'system_space_suspended_refused' => 'Quien puede abrir ese espacio está suspendido, no borrado. Levanta la suspensión en su lugar.',
    'system_space_unknown' => 'Ningún espacio tiene ese id.',
    'system_space_already_binned' => 'Ese espacio ya está en la papelera.',
    'system_space_workspace_closing' => 'Esa área de trabajo se está cerrando y sus espacios se van con ella. No se borró nada.',
    'system_space_personal_refused' => 'Ese espacio sigue siendo el espacio personal de alguien. Termina primero de borrar la cuenta a la que pertenece.',
    'system_space_name_mismatch' => 'Ese no es su nombre. No se borró nada.',
    'system_nonprofits_pending_count' => '{0} nada pendiente|{1} una pendiente|[2,*] :count pendientes',
    'system_nonprofits_hint' => 'Cada área de trabajo que ha pedido no pagar nada por ser una entidad sin ánimo de lucro. Lee la prueba y después concede — el plan :plan a 0 € durante :months meses — o rechaza con una nota que leerá el solicitante.',
    'system_nonprofits_none' => 'Nadie lo ha solicitado todavía.',
    'system_nonprofits_col_workspace' => 'Área de trabajo',
    'system_nonprofits_col_organisation' => 'Organización',
    'system_nonprofits_col_registry' => 'Registro y número',
    'system_nonprofits_col_applicant' => 'Solicitado por',
    'system_nonprofits_col_state' => 'Estado',
    'system_nonprofits_proof' => 'Prueba',
    'system_nonprofits_proof_gone' => 'Prueba borrada tras la decisión',
    'system_nonprofits_until' => 'hasta el :date',
    'system_nonprofits_grant' => 'Conceder',
    'system_nonprofits_refuse' => 'Rechazar',
    'system_nonprofits_refuse_note' => 'Por qué — el solicitante leerá esto',
    'system_nonprofits_granted' => 'Exención concedida. El área de trabajo está en el plan Max a 0 € y sus administradores han sido avisados.',
    'system_nonprofits_refused' => 'Exención rechazada. Los administradores han sido avisados, con tu nota.',
    'system_nonprofits_note_required' => 'Un rechazo necesita una nota: es la única frase que leerá el solicitante.',

    'waiver_heading' => 'Exención sin ánimo de lucro',
    'waiver_hint' => 'Una entidad sin ánimo de lucro registrada no paga nada: ni ahora, ni cuando empiece la facturación. Solicítala con tu número de registro y un extracto del registro; una persona lo lee, y una exención concedida pone esta área de trabajo en el plan :plan a 0 € durante :months meses.',
    'waiver_state_pending' => 'Solicitud para :organisation recibida el :date. Una persona la leerá y recibirás un correo en cualquier caso.',
    'waiver_state_granted' => 'Exención concedida a :organisation hasta el :until. Esta área de trabajo no paga nada.',
    'waiver_state_renew' => 'Vence el :until. Renuévala abajo con el mismo formulario.',
    'waiver_state_refused' => 'La solicitud fue rechazada el :date. Puedes solicitarla de nuevo.',
    'waiver_state_expired' => 'La exención venció el :date. El plan no cambia; solicítala de nuevo para renovarla.',
    'waiver_organisation' => 'Organización',
    'waiver_country' => 'País (dos letras)',
    'waiver_registry' => 'Registro',
    'waiver_registry_placeholder' => 'Registro Nacional de Asociaciones, Charity Commission, 501(c)(3)…',
    'waiver_number' => 'Número de registro',
    'waiver_proof' => 'Prueba — extracto del registro o carta de reconocimiento (PDF o imagen, menos de 10 MB)',
    'waiver_proof_hint' => 'La lee una vez una persona y se borra :days días después de la decisión. El número es lo que sostiene la exención.',
    'waiver_note' => 'Algo que deberíamos saber',
    'waiver_apply' => 'Solicitar la exención',
    'waiver_renew' => 'Renovar la exención',
    'waiver_personal' => 'Un área de trabajo personal ya es gratis. La exención es para el área de trabajo de una organización.',
    'waiver_go' => 'Solicitar una exención sin ánimo de lucro',
    'waiver_applied' => 'Solicitud recibida. Una persona la leerá y recibirás un correo en cualquier caso.',
    'waiver_already' => 'Ya hay una solicitud pendiente, o la exención aún no toca renovarla.',
    'waiver_status_pending' => 'Pendiente',
    'waiver_status_granted' => 'Concedida',
    'waiver_status_refused' => 'Rechazada',
    'waiver_status_expired' => 'Vencida',

    'waiver_mail_greeting' => 'Hola:',
    'waiver_mail_subject_received' => 'Tu solicitud sin ánimo de lucro para :workspace',
    'waiver_mail_subject_granted' => ':workspace no paga nada — exención concedida',
    'waiver_mail_subject_refused' => 'Tu solicitud sin ánimo de lucro para :workspace',
    'waiver_mail_subject_expiring' => 'La exención de :workspace vence pronto',
    'waiver_mail_subject_expired' => 'La exención de :workspace ha vencido',
    'waiver_mail_received' => 'Hemos recibido la solicitud sin ánimo de lucro para :workspace. Una persona leerá la prueba y te escribiremos en cualquier caso.',
    'waiver_mail_granted' => 'La exención para :workspace está concedida hasta el :until. El área de trabajo está en el plan :plan y no paga nada.',
    'waiver_mail_refused' => 'La solicitud sin ánimo de lucro para :workspace fue rechazada.',
    'waiver_mail_expiring' => 'La exención sin ánimo de lucro de :workspace vence el :until.',
    'waiver_mail_expired' => 'La exención sin ánimo de lucro de :workspace ha vencido. El plan no cambia.',
    'waiver_mail_note' => 'Nota: :note',
    'waiver_mail_renew' => 'Puedes solicitarla de nuevo desde la pestaña Plan del área de trabajo, con el mismo formulario.',
    'waiver_mail_action' => 'Abrir la pestaña Plan',
    'report_mail_subject' => 'Contenido denunciado en :workspace',
    'report_mail_comment' => ':reporter ha denunciado un comentario de :author en :workspace.',
    'report_mail_note' => ':reporter ha denunciado una nota de :author en :workspace.',
    'report_mail_next' => 'Como administrador, tú decides qué hacer: hablar con su autor, pedir que se elimine o quitar a la persona del área de trabajo. No se ha avisado al autor.',
    'report_mail_says' => 'Este es el texto denunciado:',
    'report_mail_action' => 'Abrir :app',

    // ── Exportar un área de trabajo ──────────────────────────────────────
    'workspace_export_heading' => 'Exportar esta área de trabajo',
    'workspace_export_hint' => 'Todo lo que contiene — espacios, secciones, tareas, comentarios, etiquetas, campos, notas, tiempos, equipos y miembros — en un solo archivo JSON, o como zip con un CSV por espacio que una hoja de cálculo puede abrir. No hay secretos en ninguno de los dos.',
    'workspace_export_json' => 'Descargar como JSON',
    'workspace_export_csv' => 'Descargar los espacios como CSV',
    'system_audit_action_mcp_read' => 'Leyó información del sistema mediante un agente de IA',
    'system_audit_action_token_admin_minted' => 'Creó un token de agente de IA con acceso al sistema',
    'system_audit_action_editor_switch' => 'Cambió el editor o la edición en tiempo real',
    'collab_description_kept' => 'Esta versión de la descripción se cambió en otro lugar mientras se editaba en tiempo real y no se pudo combinar:',
    'subtask_too_deep' => 'Las subtareas se pueden anidar hasta :count niveles.',
    'parent_would_cycle' => 'Una tarea no se puede mover dentro de una de sus propias subtareas.',
    'assignee_stays_on_task' => 'La persona asignada está en esta tarea porque es suya. Cambia la asignación para quitarla.',
    'subtask_cannot_repeat' => 'Una subtarea no se puede configurar para que se repita.',
    'task_not_recoverable' => 'Esa tarea no se puede restaurar.',
    'repeat_unknown_frequency' => 'Esa no es una frecuencia de repetición.',
    'section_other_space' => 'Esa sección pertenece a otro espacio.',
    'activity_other_project' => 'Esa actividad no forma parte del proyecto de este espacio.',
    'time_entry_impossible' => 'El tiempo se registra en minutos, de 1 hasta :max, en una fecha real.',
    'timer_already_running' => 'Ya hay un temporizador en marcha. Páralo o descártalo antes de iniciar otro.',
    'timer_none_running' => 'No hay ningún temporizador en marcha.',
    'parent_other_space' => 'La tarea principal está en otro espacio.',
    'label_name_taken' => 'Ya existe aquí una etiqueta llamada ":name".',
    'space_would_have_no_owner' => 'Eso dejaría el espacio sin propietario.',
    'personal_space_not_shared' => 'Un espacio personal es solo tuyo: no se puede compartir con nadie.',
    'personal_space_cannot_delete' => 'Un espacio personal no se puede eliminar.',
    'rail_full' => 'La barra lateral admite :count espacios. Desancla uno para añadir otro.',
    'field_other_space' => 'Ese campo pertenece a otro espacio.',
    'folder_other_space' => 'Esa carpeta pertenece a otro espacio.',
    'folder_needs_a_name' => 'Una carpeta necesita un nombre.',
    'folder_name_taken' => 'Este espacio ya tiene una carpeta llamada ":name".',
    'field_name_taken' => 'Este espacio ya tiene un campo llamado ":name".',
    'field_needs_a_name' => 'Un campo necesita un nombre.',
    'field_unknown_type' => 'Ese no es un tipo de campo.',
    'field_template_gone' => 'Esa plantilla de campo ya no existe. Recarga la página.',
    'space_already_structured' => 'Este espacio ya tiene secciones.',
    'personal_space_cannot_seed' => 'Un espacio personal no se puede duplicar ni guardar como plantilla.',
    'demo_space_cannot_seed' => 'Un espacio de demostración no se puede duplicar ni guardar como plantilla.',
    'template_other_workspace' => 'Esa plantilla pertenece a otra área de trabajo.',
    'select_needs_choices' => 'Una lista necesita al menos una opción.',
    'select_too_many_choices' => 'Una lista puede ofrecer :count opciones.',
    'space_too_many_fields' => 'Un espacio puede tener :count campos.',
    'task_unknown_type' => 'Ese no es un tipo de tarea.',
    'approval_not_an_approval' => 'Solo una tarea de aprobación se puede aprobar o rechazar.',
    'approval_unknown_outcome' => 'Ese no es un resultado de aprobación.',
    'bulk_unknown_action' => 'Eso no se puede hacer con varias tareas a la vez.',
    'bulk_too_many' => 'Se pueden cambiar hasta :max tareas a la vez.',
    'depend_on_itself' => 'Una tarea no puede depender de sí misma.',
    'depend_would_cycle' => 'Eso crearía un bucle: las dos tareas estarían esperando cada una a la otra.',
    'depend_cross_space' => 'Las tareas solo pueden depender de tareas del mismo espacio.',
    'depend_too_many' => 'Una tarea puede tener hasta :max dependencias de cada tipo.',
    'task_needs_a_space' => 'Una tarea tiene que estar en al menos un espacio. Elimínala en su lugar.',
    'home_needs_successor' => 'Primero convierte otro espacio en el principal y luego quita este.',
    'home_must_be_linked' => 'Ese espacio no es uno en el que esté esta tarea.',
    'dependencies_unavailable' => 'Las dependencias entre tareas aún no están disponibles en esta instancia.',
];

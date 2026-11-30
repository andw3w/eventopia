# Eventopia database ERD (Supabase / Postgres)

Matches `supabase/migrations/*.sql`. One file per table, applied in filename order.

## Core

```mermaid
erDiagram
    USERS ||--o{ EVENTS : "organizer_id"
    VENUES ||--o{ EVENTS : "venue_id"
    VENUES ||--o{ SESSIONS : "venue_id"
    EVENTS ||--o{ SESSIONS : "event_id"
    EVENTS ||--o{ SEAT_TABLES : "event_id"
    USERS ||--o{ REGISTRATIONS : "user_id (guest)"
    EVENTS ||--o{ REGISTRATIONS : "event_id"
    SEAT_TABLES |o--o{ REGISTRATIONS : "table_id"
    REGISTRATIONS ||--o| INVITATIONS : "registration_id"
    EVENTS ||--o{ INVITATIONS : "event_id"
    USERS ||--o{ INVITATIONS : "guest_id"
    EVENTS ||--o{ EXPENSES : "event_id"
    EVENTS ||--o{ TASKS : "event_id"
    TEAM_MEMBERS ||--o{ TASKS : "assignee_id"
    EVENTS ||--o{ EVALUATION_FORMS : "event_id"
    EVALUATION_FORMS ||--o{ EVALUATION_RESPONSES : "form_id"
    USERS ||--o{ EVALUATION_RESPONSES : "user_id"
    EVENTS ||--o| CERTIFICATE_TEMPLATES : "event_id (PK)"
    VENUES ||--o{ RESERVATIONS : "venue_id"
    EVENTS |o--o{ RESERVATIONS : "event_id"
    USERS ||--o{ RESERVATIONS : "requested_by"
    USERS ||--o{ NOTIFICATIONS : "user_id"
    USERS ||--o{ ACTIVITIES : "actor_id"
    USERS |o--o{ OUTBOX_MESSAGES : "guest_id"
    EVENTS |o--o{ OUTBOX_MESSAGES : "event_id"
    REGISTRATIONS |o--o{ OUTBOX_MESSAGES : "registration_id"
```

## Admin / platform

```mermaid
erDiagram
    EVENTS ||--o{ CONTENT_REPORTS : "event_id"
    USERS |o--o{ CONTENT_REPORTS : "handled_by"
    USERS ||--o{ ANNOUNCEMENTS : "created_by"
    PLATFORM_SETTINGS }o--o{ EVENTS : "featured_event_ids[]"
    SUPPORT_TICKETS {
        uuid id PK
        citext email "no FK"
    }
    MESSAGE_TEMPLATES {
        uuid id PK
        outbox_kind kind UK
    }
```

## Relationship rules

| Relationship | Cardinality | Notes |
|---|---|---|
| `users` → `events` | 1:N | `organizer_id`, `on delete restrict` |
| `venues` → `events` | 1:N | A venue in use cannot be deleted |
| `events` → `registrations` | 1:N | Cascade on event delete |
| `users` → `registrations` | 1:N | Guest records (`role = participant`) |
| `(event, guest)` active registration | unique | Partial index on `pending`/`approved` |
| `registrations` → `invitations` | 1:1 | `registration_id` is unique |
| `registrations` → `seat_tables` | N:1 | `table_id` nullable, `set null` on delete |
| `evaluation_forms` → `evaluation_responses` | 1:N | Unique `(form_id, user_id)` |
| `events` → `certificate_templates` | 1:1 | `event_id` is the primary key |
| `team_members` → `tasks` | 1:N | Crew is separate from login accounts |
| `platform_settings` | single row | `check (id = 'platform')` |

## Column conventions

- IDs are `uuid` (`gen_random_uuid()`), except `platform_settings.id` (`text = 'platform'`).
- Timestamps are `timestamptz`; event dates are `date` and times are `time`.
- Emails use `citext` (case-insensitive uniqueness).
- Flexible structures are `jsonb`: `answers`, `questions`, `policies`, `integrations`, `replies`, `prices`, `budget_plan`, `plan`.
- Arrays use Postgres arrays: `requirements`, `questions`, `tags`, `facilities`, `featured_event_ids`, `disabled_categories`.

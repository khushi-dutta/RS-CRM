# Runtime configuration

backend/.env.example documents the process settings. No credentials are needed.

~~~dotenv
MARKETING_ENABLED=false
MARKETING_EMAIL_ENABLED=false
MARKETING_SOCIAL_ENABLED=false
MARKETING_AI_ENABLED=false
MARKETING_DRY_RUN=true
MARKETING_DEALER_IDS=
~~~

Only literal lowercase true enables a switch. Missing or invalid master values disable access, mask subordinate requests and force dry run. Missing subordinate switches are off. Malformed subordinate values force dry run. Only explicit false can disable dry run with valid switches and enabled master. All available channel values remain false regardless of requested flags. No provider or worker is wired.

Dealer access requires a comma-separated list of exact UUIDs with no whitespace. An empty or malformed list grants no dealer access. Keep the list server-side. For isolated verification enable only the master, keep dry run on, use synthetic dealer IDs and discard process settings afterward. Disabling does not erase provisioned data.

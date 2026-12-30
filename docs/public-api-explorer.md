# Public API Explorer

The Integrations settings panel includes a read-only browser for the catalog in [`public-apis/public-apis`](https://github.com/public-apis/public-apis).

## What it does

- Searches API names, descriptions, authentication types, and categories.
- Filters by category, authentication, HTTPS, and CORS.
- Shows each listing's documentation link and the repository's access metadata.
- Fetches the repository README on the Stonic backend and caches the parsed catalog in the Stonic data directory for six hours. If GitHub is unavailable, Stonic serves the last saved catalog and marks it as stale.

## Scope

This is a directory, not a universal API connector. It does not call the listed services, execute arbitrary endpoints, store their credentials, or grant agents access to them. A service must get an individual connector with its own credential handling, request validation, usage limits, and task approval behavior before Stonic can use it.

The catalog is community-maintained. Verify a service's documentation, terms, authentication requirements, and availability before building a connector.

## First connector: Breed Health Score

Stonic includes a read-only Breed Health Score connector in Settings → Integrations. It can look up or compare up to four exact breed names in the Gemini conversation and voice assistant, and the settings card can query the same data directly. The connector uses only the fixed `breedhealthscore.com` JSON endpoints, needs no API key, and caches the list and details locally for 24 hours.

Responses retain breed page links and the site's CC-BY-4.0 attribution. Stonic must present the score and condition data as population estimates, never as a diagnosis or an individual dog's health prediction, and should remind users that the data is not veterinary advice.

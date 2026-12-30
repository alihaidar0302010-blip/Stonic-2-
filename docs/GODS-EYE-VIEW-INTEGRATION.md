# God’s Eye View in Stonic 2

Stonic 2 vendors the complete upstream repository at `features/gods-eye-view`.
The checkout is pinned to upstream commit `a725178e0f9f2748fcf5c6d09f66f74b1626d599`.

The Electron desktop starts the local Vite development server on a loopback-only,
free port. The browser-only launcher starts one beside its Stonic server. The
development server is used so its upstream provider setup endpoint can safely
save keys and refresh client-exposed map tokens. The SAT-LINK
panel loads the upstream globe-only `?embed=1` view at a globe-scale camera.
**EXPAND** switches that same Stonic Monitor view to the full God’s Eye View
console using `?embed=full`, so its original layer controls, provider settings
and other panels are available inside Stonic. The local server allows only the
Stonic origin to frame either explicit embed mode; the full console remains
unframeable by default elsewhere. **EXIT** returns to the compact globe.
Closing the hosting Stonic server stops its local map server.

The frame policy allows only the exact local Stonic origin. The GEV child
process receives a small operating-system environment; API credentials are
not inherited from Stonic. The Settings sidebar's **God’s Eye View** page uses
the upstream key registry and status endpoint through an authenticated,
loopback-only Stonic route. It can show configured status, save replacements,
and remove locally managed keys without returning saved values to the UI.
Credential files remain in the vendored GEV checkout and use its file
hardening and externally-managed-key protections. A green status means a key
is present, not that the provider has validated it.

The same page can test the configured keys. Gemini and OpenAI use read-only
model-list requests; NASA FIRMS uses its map-key status endpoint; OpenSky checks
OAuth credentials without requesting flight data; Cesium ion checks the imagery
asset used by the app; Mapillary checks through its existing tile proxy; and
Launch Library makes a one-record read. TomTom requests one traffic tile and
counts it against the local traffic budget and provider usage. AISStream checks
the existing single live vessel connection rather than opening another socket.
Google Maps reports that a browser check is required because its key may be
restricted to website origins; open Street View in God’s Eye View to verify it.
Browser-only mode keeps a per-port map address so it can run beside a desktop
session without replacing that session's address. The embedded panel retries
while the map server starts.

The bundled source code includes its upstream `LICENSE`, `README.md`,
`DATA_SOURCES.md` and `THIRD_PARTY_NOTICES.md`. The upstream MIT license covers
its source code; individual data feeds and bundled assets have separate terms
and may require provider-specific attribution, keys or limits. Check those
upstream files before changing or redistributing the data bundle.

Upstream requires Node 24.14+ or 26.x. The included Stonic desktop runtime is
Node 24.21.0. Dependencies are installed in the vendored checkout, independently
from Stonic’s own dependencies.

---
kind: upgrade-guide
description: "Hosts that require Strict now require a Session identity on file media requests."
---

# Address Strict file media to a Session

## Change

The owner-only `GET` and `HEAD /api/file` route accepts `session=<id>` alongside the absolute `path`. The Host checks the addressed Session's file authority on each request. Hosts that require Strict now return HTTP 403 for requests without a Session identity. Session-addressed media responses use `Cache-Control: private, no-store`.

## Migration

1. Include the Session ID in file media URLs created by a Session view. Use `fileMediaUrl(base, absolutePath, sessionId)` in JavaScript clients.
2. Follow redirects using the complete `Location` URL, which carries the Session ID and the file version.
3. Verify the request serves an in-scope file and returns HTTP 403 after the Session loses its verified file authority.

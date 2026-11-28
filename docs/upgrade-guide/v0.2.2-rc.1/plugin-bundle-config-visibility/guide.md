---
kind: upgrade-guide
description: "Custom renderers of the plugins.bundle.config slot must supply whether the Plugins panel is active."
---

# Bundle configuration visibility

## Change

The owner props for `plugins.bundle.config` require `active`. A Plugins detail page may remain mounted after the user returns to Chat.

## Migration

1. When rendering `plugins.bundle.config` from a custom Plugins page, pass `active` from the selected main panel state.
2. Use `active` to suspend previews owned by the visible detail page. Navigate back to Chat and confirm that preview resources are released while form drafts remain available.

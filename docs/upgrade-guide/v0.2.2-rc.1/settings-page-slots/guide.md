---
kind: upgrade-guide
description: "The Settings page replaces the dialog and changes where custom Settings navigation renders."
---

# Settings page navigation

## Change

The Settings page opens in the main shell. Plugins that contributed label content to `settings.trigger` or `settings.close` no longer have a rendered control at those seats. Section entries still use `settings.section`.

## Migration

1. Move a Settings navigation action to a `shell.header.accountActions` entry. Call the menu owner's `dismiss()` callback when the action navigates.
2. Keep page tools in the `settings.action` list. Use the existing `close()` callback from a `settings.section` only when a section action returns to the Conversation.
3. Check the avatar menu and page on a wide and narrow Web viewport. Open your contributed section, navigate away, and return to check its draft and selected section.

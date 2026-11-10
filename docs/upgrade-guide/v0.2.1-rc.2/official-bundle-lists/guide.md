---
kind: upgrade-guide
description: "The bundle lists and profile templates move from @alakai-harness/alakai-app-boot to @alakai-harness/alakai-official-bundles."
---

# Import bundle lists from `@alakai-harness/alakai-official-bundles`

## Change

`@alakai-harness/alakai-app-boot` no longer exports `PROFILE_TEMPLATES`, `ProfileTemplate`, `DEFAULT_PROFILE_BUNDLES`, `OPTIONAL_BUNDLES`, `ON_DEMAND_BUNDLES`, `OFFICIAL_ON_DEMAND_CATALOG`, or `OfficialBundleCatalogEntry`. The new published package `@alakai-harness/alakai-official-bundles` exports them with unchanged values and types. Code that imports any of these names from `@alakai-harness/alakai-app-boot` fails to compile or load. The `alakai` launcher, profiles, and bundle selection behave as before.

## Migration

1. Add `@alakai-harness/alakai-official-bundles` to the `dependencies` of each package that imports one of these names.
2. Change those imports from `@alakai-harness/alakai-app-boot` to `@alakai-harness/alakai-official-bundles`, for example `import { PROFILE_TEMPLATES } from '@alakai-harness/alakai-official-bundles'`. Keep importing every other name, such as `initProfile` or `loadProfile`, from `@alakai-harness/alakai-app-boot`.
3. Run your type check or build; it succeeds when no import of a moved name from `@alakai-harness/alakai-app-boot` remains. See the [package README](../../../../packages/util/official-bundles/README.md) for each list.

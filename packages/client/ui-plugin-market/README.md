---
description: "Browse configured plugin indexes, inspect package sources, and review a version for installation in the Web Plugins page."
kind: "package-reference"
---

# @alakai-harness/alakai-client-ui-plugin-market

## Summary

Use **Discover** on the **Plugins** page to browse the bundles that configured indexes offer. Search, filter by category and label, or sort to find a plugin, then read its details and inspect the exact package source for a version. When you choose to install, Discover hands the version to Plugin Manager for its installation checks.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Open **Plugins** and select **Discover**. With no index source, choose **Add index source** to open **Index sources**. The dialog shows each index title or Host name together with its URL, any failure from the last read, and a remove button. It also shows a notice about trusting the sources of third-party plugins. When a source change fails, the dialog keeps the URL draft and shows the reason. A newly added source becomes the selected index.

The toolbar holds the index menu, which switches indexes and ends with **Manage index sources…**; the search field; a **Labels** menu with multi-select checkmarks when the index declares labels; the **Sort** menu; and a refresh button. Controls wrap onto additional rows when space is limited, keeping search, filtering, sorting, and refresh available on mobile. Category pills, with **All** first, follow when the index declares categories.

Each card shows the plugin's icon, localized title, labels, up to two lines of description, and the default version, author, and publish date. **Install** opens a confirmation for the default version. If the plugin has no default version and its highest version is incompatible without an exemption, hover over, focus, or tap the disabled action to read the reason. **Installed**, **Update available**, and **Provided by ALAKAI** open the bundle on the Installed tab when it is listed there.

Open a card to read the full description, any compatibility notice, the long description, **Versions**, and **Source**. The source facts show author, homepage, source code, publish date, category, labels, and the index title and URL. Homepage and source code links open in a new tab. The install source facts identify the npm package and registry, or the Git repository, full commit, and directory. **Versions** lists all versions in descending SemVer order with recommended, prerelease, installed, incompatible, and exempted tags. Install is available for compatible or exempted versions that differ from the installed version, except for bundles provided by ALAKAI. Use the back button to return to the list with the same search, filters, and sort. Focus returns to the card you opened if it is still listed.

The confirmation dialog identifies the version, author, exact install source and index URL. It shows the trust notice and any compatibility exemption. **Continue to install** opens Plugin Manager at its check screen with the exact spec and registry. The registry applies only to that installation, and a refusal offers **Retry**.

The Host [`pluginMarket.search`](../../boot/plugin-market/README.md#use-this-package) matches, filters, orders, and pages; the tab sends the search text 250 ms after typing stops. Search matches names, authors, keywords, and every language of titles, descriptions, categories, and labels, fuzzily. Label filters must all match. **Sort** offers **Best match** while there is search text, **Default order**, **Publish date**, and each declared sort key, which starts in its declared direction; a directed sort adds a row that reverses it. Typing switches **Default order** to **Best match**, and clearing the text switches back. Categories, labels, and sort keys are listed by localized title. The list loads 50 entries and adds 50 with each **Show more**.

The long description shows the default version's Markdown and names its origin. The Host chooses the version's localized `meta.detail` file, package README, or repository README in [the documented order](../../boot/plugin-market/README.md#plugin-detail-documents). Three skeleton lines appear during the read. If the read fails, the section shows the reason with **Retry**. A document taller than the section's height limit scrolls within it. The shared [`DetailDocument`](../ui-primitives/README.md#component-catalog) primitive omits raw HTML, serves relative images through the Host beside the document, loads absolute HTTP(S) images without a referrer, and renders relative links as text.

The first read of an index shows card skeletons. Refresh and pagination show progress while keeping the current entries visible. An index read failure offers **Retry** beside the last list or open detail, and **Index sources** shows the Host's reason under that source. A failed read of the source list offers **Retry** in place of the catalog. Discover re-reads sources on `plugin-market/changed` and connection reset, and recomputes installation status on `plugin-manager/changed`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

Detail reads are kept in a second snapshot store keyed by index URL, entry, version, and language; a section starts its read when it renders, an npm version's read first asks the Host's registry comparison and passes `npmFileSources: ['npmmirror']` when npmmirror answered fastest, only the latest read of a key settles it, **Retry** asks the Host to read again instead of returning its cached result, and a connection reset forgets every read, because a restarted Host no longer knows the document ids its images use, so each shown section reads its document again. Image URLs resolve `api/plugin-market/detail-file` against `document.baseURI`, so they keep a deployment prefix and use the Desktop `alakai-app://app/` origin, which [`MarkdownText`](../ui-primitives/README.md) accepts for that route.

The plugin registers the `discover` entry, labelled **Discover**, into `plugins.tab`, the tab slot that [`ui-plugin-manager`](../ui-plugin-manager/README.md) declares; the owner props provide `install({ spec, registry?, title, version })` and `openPackage(name)`; Discover passes the entry's localized title and the chosen version. A React-free controller owns source reads, source edits, and the selected index's query and loaded pages in a snapshot store; selecting another index starts from the initial query. Later pages send the first page's `fetchedAt`, and a page from a replaced document reloads the list once; a second replacement fails the read. The listing keeps the query its results answer, so the empty-state wording follows the shown results while a new query loads or after it fails, and **Retry** repeats the read that failed: the first pages of a query or the next page. A change to the profile's bundles reloads every loaded page to refresh installation status, and a filter or sort key the index no longer declares leaves the query. The unsent search text, the open entry, and the confirmation are component state. Pure helpers in `presentation.ts` derive the query order from the text, drop undeclared ids, order declarations with `Intl.Collator` in the active UI language, and list source facts. Icons load lazily with `referrerpolicy="no-referrer"` and fall back to the default artwork.

-----

<a id="model-experience"></a>
## Model Experience

None, as this package renders Host data in the browser and adds nothing to model requests.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **No upgrade action** — an available update is shown as a status only.
- **Plain Markdown only** — detail documents omit raw HTML, including HTML images and layout, and relative links, including in-page anchors, are not clickable.
- **Remote icons** — URL icons are requested by the browser, which discloses the user's IP address to the image host. When the Web UI is served over HTTPS, the browser blocks or upgrades `http:` icons from an `http:` index, and a failed icon shows the default artwork.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

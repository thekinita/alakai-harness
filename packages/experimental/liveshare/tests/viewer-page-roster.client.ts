/**
 * Test-only client roster of the assembled viewer page.
 *
 * A served viewer page is the owner's own Web shell with the owner's client plugins; this roster is the
 * subset the viewer page specs need: the wire plugin, the Gateway, remote access, the Session/Workspace controllers,
 * the menu service, presentation plugins, and the Liveshare `./client` face, which mounts the viewer surfaces when the
 * carrier names a share. Every row is the package's own `/client` face registered as a module-table
 * factory. It must be imported only after {@link prepareViewerRemoteFaces} answered the generated
 * `/remote` faces these plugins import.
 *
 * @module @alakai-harness/alakai-experimental-liveshare/tests/viewer-page-roster
 */

import * as apiGateway from '@alakai-harness/alakai-api-gateway/client'
import * as apiRemoteAccess from '@alakai-harness/alakai-api-remote-access/client'
import * as apiRemotes from '@alakai-harness/alakai-api-remotes/client'
import * as apiSessionController from '@alakai-harness/alakai-api-session-controller/client'
import * as apiWorkspaceController from '@alakai-harness/alakai-api-workspace-controller/client'
import * as clientConnection from '@alakai-harness/alakai-client-connection/client'
import * as clientFileUpload from '@alakai-harness/alakai-client-file-upload/client'
import * as clientLocale from '@alakai-harness/alakai-client-locale/client'
import * as clientModules from '@alakai-harness/alakai-client-modules/client'
import * as clientResources from '@alakai-harness/alakai-client-resources/client'
import * as clientShortcuts from '@alakai-harness/alakai-client-shortcuts/client'
import * as uiAttachment from '@alakai-harness/alakai-client-ui-attachment/client'
import * as uiChat from '@alakai-harness/alakai-client-ui-chat/client'
import * as uiContextMenu from '@alakai-harness/alakai-client-ui-context-menu/client'
import * as uiConversation from '@alakai-harness/alakai-client-ui-conversation/client'
import * as uiDeliverables from '@alakai-harness/alakai-client-ui-deliverables/client'
import * as uiFileDrag from '@alakai-harness/alakai-client-ui-file-drag/client'
import * as uiLayout from '@alakai-harness/alakai-client-ui-layout/client'
import * as uiRenderer from '@alakai-harness/alakai-client-ui-renderer/client'
import * as uiSession from '@alakai-harness/alakai-client-ui-session/client'
import * as uiSettings from '@alakai-harness/alakai-client-ui-settings/client'
import * as uiSidebar from '@alakai-harness/alakai-client-ui-sidebar/client'
import * as uiSidebarRight from '@alakai-harness/alakai-client-ui-sidebar-right/client'
import * as uiTheme from '@alakai-harness/alakai-client-ui-theme/client'
import * as uiTool from '@alakai-harness/alakai-client-ui-tool/client'
import * as uiTrajectory from '@alakai-harness/alakai-client-ui-trajectory/client'
import * as uiWorkspace from '@alakai-harness/alakai-client-ui-workspace/client'
import * as typertRegistry from '@alakai-harness/alakai-typert-registry/client'
import * as liveshare from '../src/client/index.ts'

/** One module-table row: the entry id the Loader creates, and that plugin's client exports. */
export interface ViewerPageRosterRow {
  readonly id: string
  readonly exports: Readonly<Record<string, unknown>>
}

/** Entry id of the module-system bootstrap whose exports the facade hands to the module system. */
export const VIEWER_PAGE_BOOTSTRAP_ID = '@alakai-harness/alakai-client-modules'

/** The viewer page roster; Cordis composes these entries by service injection, so order is irrelevant. */
export const VIEWER_PAGE_ROSTER: readonly ViewerPageRosterRow[] = [
  { id: '@alakai-harness/alakai-typert-registry', exports: typertRegistry },
  { id: '@alakai-harness/alakai-experimental-liveshare', exports: liveshare },
  { id: VIEWER_PAGE_BOOTSTRAP_ID, exports: clientModules },
  { id: '@alakai-harness/alakai-client-connection', exports: clientConnection },
  { id: '@alakai-harness/alakai-api-gateway', exports: apiGateway },
  { id: '@alakai-harness/alakai-api-remote-access', exports: apiRemoteAccess },
  { id: '@alakai-harness/alakai-api-remotes', exports: apiRemotes },
  { id: '@alakai-harness/alakai-api-session-controller', exports: apiSessionController },
  { id: '@alakai-harness/alakai-api-workspace-controller', exports: apiWorkspaceController },
  { id: '@alakai-harness/alakai-client-file-upload', exports: clientFileUpload },
  { id: '@alakai-harness/alakai-client-locale', exports: clientLocale },
  { id: '@alakai-harness/alakai-client-resources', exports: clientResources },
  { id: '@alakai-harness/alakai-client-shortcuts', exports: clientShortcuts },
  { id: '@alakai-harness/alakai-client-ui-renderer', exports: uiRenderer },
  { id: '@alakai-harness/alakai-client-ui-theme', exports: uiTheme },
  { id: '@alakai-harness/alakai-client-ui-settings', exports: uiSettings },
  { id: '@alakai-harness/alakai-client-ui-layout', exports: uiLayout },
  { id: '@alakai-harness/alakai-client-ui-session', exports: uiSession },
  { id: '@alakai-harness/alakai-client-ui-sidebar', exports: uiSidebar },
  { id: '@alakai-harness/alakai-client-ui-conversation', exports: uiConversation },
  { id: '@alakai-harness/alakai-client-ui-chat', exports: uiChat },
  { id: '@alakai-harness/alakai-client-ui-context-menu', exports: uiContextMenu },
  { id: '@alakai-harness/alakai-client-ui-tool', exports: uiTool },
  { id: '@alakai-harness/alakai-client-ui-attachment', exports: uiAttachment },
  { id: '@alakai-harness/alakai-client-ui-file-drag', exports: uiFileDrag },
  { id: '@alakai-harness/alakai-client-ui-sidebar-right', exports: uiSidebarRight },
  { id: '@alakai-harness/alakai-client-ui-trajectory', exports: uiTrajectory },
  { id: '@alakai-harness/alakai-client-ui-deliverables', exports: uiDeliverables },
  { id: '@alakai-harness/alakai-client-ui-workspace', exports: uiWorkspace },
]

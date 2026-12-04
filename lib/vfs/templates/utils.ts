import { saveManager } from '../save-manager';
import { arrayBufferToBase64 } from '../binary-encoding';
import type { AssetConfig, ProjectTemplate } from './types';

/**
 * The starter templates used to tile the OSWS logo across every new project's background. This
 * instance starts projects with clean backgrounds: both pieces are empty, and stay exported so the
 * templates that interpolate them keep working.
 */
export const CANVAS_CSS = '';

export const CANVAS_HTML = '';

/**
 * Adapt a saved custom template to the shape createProjectFromTemplate takes.
 *
 * A CustomTemplate stores binary file content as an ArrayBuffer while ProjectTemplate carries
 * strings, so binary has to be handed over base64-encoded with the isBase64 flag this function's
 * consumer already understands. Running it through TextDecoder instead — which is what both call
 * sites used to do — reinterprets the bytes as UTF-8 and destroys every image and font.
 */
export function customTemplateToProjectTemplate(template: {
  name: string;
  description: string;
  files: Array<{ path: string; content: string | ArrayBuffer }>;
  directories: string[];
  assets?: AssetConfig[];
}): ProjectTemplate {
  return {
    name: template.name,
    description: template.description,
    files: template.files.map((file) =>
      typeof file.content === 'string'
        ? { path: file.path, content: file.content }
        : { path: file.path, content: arrayBufferToBase64(file.content), isBase64: true }
    ),
    directories: template.directories,
    assets: template.assets,
  };
}

export async function createProjectFromTemplate(
  vfs: any,
  projectId: string,
  template: ProjectTemplate,
  assets?: AssetConfig[]
): Promise<void> {
  await saveManager.runWithSuppressedDirty(projectId, async () => {
    // Create directories
    for (const dir of template.directories) {
      await vfs.createDirectory(projectId, dir);
    }

    // Create template files
    for (const file of template.files) {
      let content: string | ArrayBuffer = file.content;

      if (file.isBase64) {
        const binaryString = atob(file.content);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        content = bytes.buffer;
      }

      await vfs.createFile(projectId, file.path, content);
    }

    // Fetch and add external assets if provided
    if (assets && assets.length > 0) {
      for (const asset of assets) {
        try {
          const response = await fetch(`${window.location.origin}/${asset.filename}`);
          if (response.ok) {
            const arrayBuffer = await response.arrayBuffer();
            await vfs.createFile(projectId, asset.path, arrayBuffer);
          } else {
            console.warn(`Asset fetch failed (${response.status}): ${asset.filename}`);
          }
        } catch (error) {
          console.warn(`Asset fetch error: ${asset.filename}`, error);
        }
      }
    }
  });
  // Template writes suppress dirty, so they never stamp updatedAt. Flush the pending
  // auto-sync now so the first push can persist revision before the user navigates away.
  if (typeof vfs.flushSyncTimeout === 'function') {
    await vfs.flushSyncTimeout(projectId);
  }
}
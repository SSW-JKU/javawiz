/**
 * Returns the frontend URL that starts JavaWiz in extension mode with the given ports.
 * This module does not import `vscode`, so the extension's unit tests can load it.
 *
 * `startTime` (for example `Date.now()`) makes the address different on every start. The frontend server
 * lets the browser cache its files for an hour, and the ports are usually the same, so without it the
 * webview could keep showing an old `index.html` after the extension was updated. The frontend ignores
 * this parameter.
 *
 * Example: buildExtensionModeUrl(43210, 43211, 43212, 1764320000000)
 * returns 'http://localhost:43210/extensionMode?pluginPort=43211&backendPort=43212&t=1764320000000'
 */
export function buildExtensionModeUrl(frontendPort: number, pluginPort: number, backendPort: number, startTime: number): string {
  return `http://localhost:${frontendPort}/extensionMode?pluginPort=${pluginPort}&backendPort=${backendPort}&t=${startTime}`
}

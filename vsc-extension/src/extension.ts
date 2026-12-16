import * as vscode from 'vscode'
import { Communication } from './Communication'
import { Editors } from './Editors'
import { codeLensProvider, resolveMainMethods } from './Codelens'
import { watchActiveFileForMainMethod, watchWorkspaceForMainFiles } from './MainMethodContext'
import { Backend } from './Backend'
import { Frontend } from './Frontend'
import { Webview } from './Webview'
import { Console } from './Console'
import * as portfinder from 'portfinder'
import * as http from 'http'
import * as path from 'path'
import shared from '../../shared/src/Shared'
import { JavaRuntimeCompatibilityError } from './JavaRuntime'
import { hasHiddenPathSegment } from './HiddenPath'
import { log, logDirectory, logError, startLogSession } from './Log'

export function activate(context: vscode.ExtensionContext): void {
  Extension.version = context.extension.packageJSON.version
  startLogSession(
    logDirectory(),
    vscode.workspace.name ?? 'no workspace',
    `${vscode.env.appName} ${vscode.version}, JavaWiz ${Extension.version}`
  )
  context.subscriptions.push(
    vscode.languages.registerCodeLensProvider({language: 'java'}, codeLensProvider),
    // Run from the Explorer or an editor menu, VS Code passes the file's URI as the first argument.
    // From the CodeLens, the Command Palette, or the shortcut, there is none: start the active editor's file.
    vscode.commands.registerCommand('javawiz.start', (uri?: unknown) =>
      Extension.startDebug(context, uri instanceof vscode.Uri ? uri : undefined)),
    vscode.commands.registerCommand('javawiz.enableJavaFeatures', () => toggleJavaFeatures(true)),
    vscode.commands.registerCommand('javawiz.disableJavaFeatures', () => toggleJavaFeatures(false)),
    vscode.commands.registerCommand('javawiz.createIn', (...args: any[]) => createAdditionalClass('In', context, args)),
    vscode.commands.registerCommand('javawiz.createOut',  (...args: any[]) => createAdditionalClass('Out', context, args)),
    watchActiveFileForMainMethod(),
    watchWorkspaceForMainFiles()
  )
  log('JavaWiz extension activated')
}

// VS Code waits for a returned promise before it ends the extension, but only for a few seconds.
// If the extension ends before the backend was stopped, the backend notices that and ends by itself.
export function deactivate(): Promise<void> {
  return Extension.endDebug()
}

export class Extension {
  static editors : Editors;
  static state: 'notrunning' | 'startup' | 'running' | 'shutdown' = 'notrunning'
  /** The extension's version from package.json, set on activation; bug reports name it. */
  static version = ''

  static textDocuments: vscode.TextDocument[] = []
  static openTextDocumentLocalUri: string | undefined = undefined // try to run currently open editor as main by default

  /**
   * Starts a JavaWiz session for the Java file `uri`, for example the file right-clicked in the
   * Explorer, or for the file in the active editor if `uri` is not given. Ends a running session
   * first, but only once the file is known to have a main method.
   */
  static async startDebug(context : vscode.ExtensionContext, uri?: vscode.Uri): Promise<void> {
    // The menus only offer this command for a Java file with a main method, but the file may have
    // changed since then, or the command may have been started in another way. Check again before
    // ending a running session, so that a refused start leaves that session alone.
    let document: vscode.TextDocument | undefined
    try {
      document = uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document
    } catch (_e) {
      document = undefined // for example, the file was deleted after the menu was opened
    }
    if (!document || document.languageId !== 'java') {
      vscode.window.showErrorMessage(uri
        ? `Debug with JavaWiz could not open ${path.basename(uri.fsPath)} as a Java file.`
        : 'Debug with JavaWiz needs a Java file with a main method in the active editor.')
      return
    }
    const fileName = path.basename(document.uri.fsPath)
    let mainMethods
    try {
      mainMethods = await resolveMainMethods(document.uri)
    } catch (_e) {
      vscode.window.showErrorMessage(`JavaWiz could not check ${fileName} for a main method, because the Java language support is not ready. Wait until it has loaded and try again.`)
      return
    }
    if (!mainMethods || mainMethods.length === 0) {
      vscode.window.showErrorMessage(`${fileName} has no main method that JavaWiz can start.`)
      return
    }

    await Extension.endDebug()
    if(Extension.state !== 'notrunning') {
      return
    }
    Extension.state = 'startup'

    Extension.editors = new Editors()

    try {
      // Started from the Explorer, the file may not be shown in any editor. Show it in the first
      // editor column, where JavaWiz highlights the current line, so that the JavaWiz panel opens
      // beside it. Otherwise the panel would open in the first column, and highlighting the first
      // line would then open the file on top of the panel and hide it.
      if (uri && !vscode.window.visibleTextEditors.some(editor => editor.document === document)) {
        await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.One })
      }
      Extension.openTextDocumentLocalUri = vscode.workspace.asRelativePath(document.uri)
      Console.initialize()
      Console.show()

      const nPorts = 3
      const ports = await getPortsAsync(nPorts);
      const frontendPort = ports[0]
      const communicationPort = ports[1]
      const debuggerPort = ports[2]
      shared.logDebug(`frontend port: ${frontendPort}, communication port: ${communicationPort}, debugger port: ${debuggerPort}`)
      await Communication.start(communicationPort)
      await Backend.start(context.extensionUri, debuggerPort) // risk: port might no longer be free
      await Frontend.start(context.extensionUri, frontendPort) // risk: port might no longer be free
      Webview.activate(fileName, frontendPort, communicationPort, debuggerPort)
      log(`Session started for ${fileName} (frontend port ${frontendPort}, communication port ${communicationPort}, backend port ${debuggerPort})`)
      Extension.state = 'running'
    } catch (e: any) { // some of these initialization operations might fail; in that case, we want to clean up everything else we did
      const message = e instanceof JavaRuntimeCompatibilityError
        ? e.message
        : `Could not start JavaWiz due to an internal error: ${e}`
      vscode.window.showErrorMessage(message)
      logError(`Session could not start: ${e}`)
      Extension.state = 'running' // ensure endDebug() is executed
      await this.endDebug()
    }
  }

  /** The shutdown started by the first endDebug() call; later calls return it while it runs. */
  private static shutdown: Promise<void> = Promise.resolve()

  /**
   * Ends the running session: stops the backend, the frontend, and the communication server, and
   * closes the JavaWiz panel and terminal.
   *
   * endDebug() is usually called multiple times by various event listeners in the components,
   * because several events (like closing the JavaWiz terminal or panel) should end the session,
   * and ending the session triggers some of those events itself. Only the first call does the work.
   * A call made while that work runs returns the same promise, so every caller can wait until the
   * session has really ended. This matters when VS Code closes: the terminal's close event starts
   * the shutdown, and deactivate() must then wait for it, or VS Code ends the extension before the
   * backend has been stopped.
   */
  static endDebug(focusOn?: vscode.TextDocument): Promise<void> {
    if(Extension.state === 'shutdown') {
      return Extension.shutdown
    }
    if(Extension.state !== 'running') {
      return Promise.resolve()
    }
    Extension.shutdown = Extension.shutDownSession(focusOn)
    return Extension.shutdown
  }

  private static async shutDownSession(focusOn?: vscode.TextDocument): Promise<void> {
    Extension.state = 'shutdown'
    log('Session ending')
    let retries = 2
    while(retries > 0) {
      try {
        await Backend.end()
        break
      } catch(e) {
        logError(`Stopping the backend failed: ${e}`)
        --retries
      }
    }
    try {
      Frontend.end()
      Extension.editors.dispose()
      Webview.close()
      Console.closeIfNoCompileError()
      Communication.end()
      if(focusOn) {
        vscode.window.showTextDocument(focusOn, undefined, false)
      }
    } finally {
      Extension.state = 'notrunning'
    }
  }
}

function getPortsAsync(nPorts : number) : Promise<number[]> {
  return new Promise((resolve, reject) => {
    const options = { port: 43210 }; // { startPort: 43210 }
    portfinder.getPorts(nPorts, options, (err, ports) => {
      if(err) {
        reject(err)
        shared.logDebug(err.toString())
      } else {
        resolve(ports)
      }
    })
  })
}

/*
 listen on the specified port and return a promise
 this makes it possible to await the moment when the server starts listening
 e.g. we don't want to open a webview before the frontend server is running
 */
export async function listenAsync(server : http.Server, port : number) : Promise<void> {
  return new Promise((resolve, _reject) => {
    shared.logDebug(`listening on port ${port}`)
    server.listen(port, resolve)
  })
}


export async function getAllFilesWithContents(): Promise<{
  localUri: string,
  content: string
}[]> {
  const files = (await vscode.workspace.findFiles('**/*.java'))
    .filter(uri => !hasHiddenPathSegment(uri.path))
  return Promise.all(files.map(async uri => {
    const textDocument = await vscode.workspace.openTextDocument(uri)
    let localUri
    if(vscode.workspace.getWorkspaceFolder(uri)) {
      localUri = vscode.workspace.asRelativePath(textDocument.uri)
    } else {
      localUri = path.parse(textDocument.fileName).base
    }
    return {
      localUri,
      content: textDocument.getText() 
    }
  }))
}

/*
if set to true, overrides the javawiz defaults by changing the workspace folder settings
if set to false, changes the workspace folder settings back to the (JavaWiz-overwritten) default value
*/
async function toggleJavaFeatures(enable: boolean) {
  const CONFIG_ORIGINAL: {[key: string]: any} = {
    '[java]': {'editor.suggest.showClasses': false,
      'editor.suggest.showMethods': false,
      'editor.suggest.showConstructors': false,
      'editor.suggest.showConstants': false,
      'editor.suggest.showEnumMembers': false,
      'editor.suggest.showEnums': false,
      'editor.suggest.showEvents': false,
      'editor.suggest.showFields': false,
      'editor.suggest.showInterfaces': false,
      'editor.suggest.showKeywords': false,
      'editor.suggest.showVariables': false,
      'editor.suggest.showSnippets': false,
      'editor.suggest.showWords': false,
      'editor.lightbulb.enabled': false,
      'editor.quickSuggestions': {
        other: 'off'
      },
    },
    // this is paradoxically not a language-specific setting, so we need to treat it seperately when overwriting config
    'java.inlayHints.parameterNames.enabled': 'none'
  }

  if(!enable) {
    const choice = await vscode.window.showWarningMessage('Running this command will change your vscode settings', 'Ok', 'Cancel');
    if(choice == undefined || choice == 'Cancel') {
      return
    }
  }

  
  const config = vscode.workspace.getConfiguration()
  for(const name in CONFIG_ORIGINAL)  {
    if(name === '[java]') { // set language-specific config for language-specific settings
      const javaConfig = vscode.workspace.getConfiguration('', { languageId: 'java' })
      const javaConfigOriginal = CONFIG_ORIGINAL[name]
      for(const javaConfigName in javaConfigOriginal) {
        const value = enable ? 
          undefined // restores default
          : javaConfigOriginal[javaConfigName] // set to our changes

        await javaConfig.update(
          javaConfigName, 
          value, 
          vscode.ConfigurationTarget.Global,
          true
        )
      }
    } else { // non language-specific settings
      const value = enable ? undefined : CONFIG_ORIGINAL[name]
      await config.update(
        name, 
        value, 
        vscode.ConfigurationTarget.Global,
        true
      )
    }
  }
}

function createAdditionalClass(name: 'In' | 'Out', context: vscode.ExtensionContext, ...args: any[]) {
  let uri = vscode.workspace.workspaceFolders?.[0].uri
  if(!uri) {
    return
  }
  if(Array.isArray(args[0]) && args[0].length > 0 && typeof args[0][0] === 'object' && args[0][0] !== null && 'scheme' in (args[0][0] as object)) {
    uri = args[0][0] as vscode.Uri
  }
  const filename = name + '.java'
  const ressourcesUri = vscode.Uri.joinPath(context.extensionUri, 'out', 'assets', 'backend', 'resources', 'main', 'additionalclasses', filename)
  vscode.workspace.fs.copy(ressourcesUri, vscode.Uri.joinPath(uri, filename))
}

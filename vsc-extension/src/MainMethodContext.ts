import * as vscode from 'vscode'
import * as _ from 'lodash'
import { resolveMainClasses, resolveMainMethods } from './Codelens'

/** Name of the context key read by the `when` clauses of `javawiz.start` in `package.json`. */
const CONTEXT_KEY = 'javawiz.activeFileHasMain'

/** Name of the context key read by the Explorer's `when` clause of `javawiz.start` in `package.json`. */
const FILES_CONTEXT_KEY = 'javawiz.filesWithMain'

/** The part of the API exported by the Red Hat Java extension (`redhat.java`) that is used here. */
interface RedHatJavaApi {
  serverReady?: () => Promise<boolean>
}

/**
 * Keeps the context key `javawiz.activeFileHasMain` up to date. The key is `true` while the active
 * editor shows a Java file in which the Java language support finds a main method, and `false`
 * otherwise, also when the language support cannot answer (for example while it is still loading).
 * The menu entries, the Command Palette entry, and the shortcut of "Debug with JavaWiz" are only
 * available while the key is `true`.
 *
 * The key is updated when another editor becomes active, shortly after the active file is edited,
 * and once the Java language support has finished loading.
 *
 * Call it once when the extension is activated:
 *
 *     context.subscriptions.push(watchActiveFileForMainMethod())
 *
 * @returns a disposable that stops listening for editor changes
 */
export function watchActiveFileForMainMethod(): vscode.Disposable {
  // Counts the checks. A check only sets the key if no newer check has started meanwhile, so a slow
  // answer for a previous editor cannot overwrite the answer for the current one.
  let latestRequest = 0

  const update = async (): Promise<void> => {
    const request = ++latestRequest
    const document = vscode.window.activeTextEditor?.document
    let hasMain = false
    if (document?.languageId === 'java') {
      try {
        hasMain = (await resolveMainMethods(document.uri)).length > 0
      } catch (_e) {
        hasMain = false // the Java language support could not answer
      }
    }
    if (request === latestRequest) {
      setHasMain(hasMain)
    }
  }
  // Typing changes the document on every key press; ask the language support only after a short pause.
  const updateAfterEdit = _.debounce(update, 300)

  const subscriptions = [
    vscode.window.onDidChangeActiveTextEditor(() => {
      // Hide the entries of the previous file while the new file is being checked.
      latestRequest++
      setHasMain(false)
      update()
    }),
    vscode.workspace.onDidChangeTextDocument(e => {
      if (e.document === vscode.window.activeTextEditor?.document) {
        updateAfterEdit()
      }
    })
  ]

  whenJavaServerReady(update)

  update()

  return vscode.Disposable.from(...subscriptions, { dispose: () => updateAfterEdit.cancel() })
}

/**
 * Keeps the context key `javawiz.filesWithMain` up to date: the list of the absolute paths of all
 * files in the workspace in which the Java language support finds a main method, or an empty list
 * while it cannot answer. The Explorer's context menu offers "Debug with JavaWiz" only for the files
 * in this list. Its `when` clause `resourcePath in javawiz.filesWithMain` checks whether the
 * right-clicked file's path is in the list; VS Code sets `resourcePath` to the file's `fsPath`.
 *
 * A menu cannot ask the language support about the clicked file when it opens, so the list is
 * prepared in advance: once the Java language support has finished loading, and again shortly after
 * a Java file is created, deleted, or changed on disk, for example by saving it. Unsaved edits do
 * not change the list; starting JavaWiz checks the file again.
 *
 * Call it once when the extension is activated:
 *
 *     context.subscriptions.push(watchWorkspaceForMainFiles())
 *
 * @returns a disposable that stops watching the Java files
 */
export function watchWorkspaceForMainFiles(): vscode.Disposable {
  // Same guard as in `watchActiveFileForMainMethod`: only the newest check sets the key.
  let latestRequest = 0

  const update = async (): Promise<void> => {
    const request = ++latestRequest
    let paths: string[] = []
    try {
      const mainClasses = await resolveMainClasses()
      // `Uri.file(...).fsPath` writes the path as VS Code does for `resourcePath`, for example with a
      // lowercase drive letter on Windows.
      paths = mainClasses.flatMap(mainClass => mainClass.filePath ? [vscode.Uri.file(mainClass.filePath).fsPath] : [])
    } catch (_e) {
      // The Java language support could not answer: keep the list empty.
    }
    if (request === latestRequest) {
      vscode.commands.executeCommand('setContext', FILES_CONTEXT_KEY, paths)
    }
  }
  // Saving several files, or a branch switch, changes many files at once; search only once afterwards.
  const updateAfterChange = _.debounce(update, 1000)

  // Reports Java files that are created, changed, or deleted on disk, by VS Code or by other programs.
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.java')
  const subscriptions = [
    watcher,
    watcher.onDidCreate(() => updateAfterChange()),
    watcher.onDidChange(() => updateAfterChange()),
    watcher.onDidDelete(() => updateAfterChange())
  ]

  whenJavaServerReady(update)

  return vscode.Disposable.from(...subscriptions, { dispose: () => updateAfterChange.cancel() })
}

/**
 * Calls `callback` once the Java language support has finished loading.
 *
 * `serverReady()` belongs to the API that the Red Hat Java extension exports to other extensions.
 * The returned promise resolves once its language server can answer questions such as "where are
 * the main methods of this file?". It is listed in `extensionDependencies`, so it is activated
 * before JavaWiz and its exports are available here. Before that point, such questions get no answer.
 */
function whenJavaServerReady(callback: () => void): void {
  const javaApi = vscode.extensions.getExtension<RedHatJavaApi>('redhat.java')?.exports
  javaApi?.serverReady?.().then(() => callback(), () => undefined)
}

/**
 * Sets the context key. The built-in `setContext` command stores a value under a name of our
 * choice that `when` clauses in `package.json` can read. The value only lives in the running
 * VS Code window and is not saved between sessions.
 */
function setHasMain(value: boolean): void {
  vscode.commands.executeCommand('setContext', CONTEXT_KEY, value)
}

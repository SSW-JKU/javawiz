import * as vscode from 'vscode'

const RUN_COMMAND: vscode.Command = {
  arguments: [],
  command: 'javawiz.start',
  title: 'Debug with JavaWiz'
}

export const codeLensProvider = {
  async provideCodeLenses(document: vscode.TextDocument, _token: vscode.CancellationToken): Promise<vscode.CodeLens[]> {
    const mainMethods = await resolveMainMethods(document.uri) //maybe use regex instead
    return mainMethods.map(
      method => new vscode.CodeLens(method.range, RUN_COMMAND)
    )
  }
}

interface IMainClassOption { //taken from the Microsoft java debugger extension
  readonly mainClass: string;
  readonly projectName?: string;
  readonly filePath?: string;
}

interface IMainMethod extends IMainClassOption {
  range: vscode.Range;
}

export async function resolveMainMethods(uri: vscode.Uri): Promise<IMainMethod[]> {
  return <Promise<IMainMethod[]>>vscode.commands.executeCommand(
    'java.execute.workspaceCommand', //java.execute.workspaceCommand is a command contributed by the java redhat extension
    'vscode.java.resolveMainMethod',
    uri.toString())
  /*
  depends on redhat.java and microsoft java debugger extension to work
  take a walk starting at https://github.com/microsoft/vscode-java-debug/blob/6a56a5a9daf9978491f4895e1644ab05c1601092/src/debugCodeLensProvider.ts
  to see why/how this chain of commands works.
  */
}

/**
 * Asks the Java language support for every main class in the source files of the workspace, with
 * the same rule for main methods as `resolveMainMethods`, but in one request instead of one per file.
 * Each entry's `filePath` is the absolute path of the file that declares the class, for example
 * `{ mainClass: 'Main', filePath: '/home/student/project/Main.java' }`.
 *
 * Like `resolveMainMethods`, it runs a command of the Microsoft Java debugger extension through the
 * Red Hat Java extension, and it fails while the Java language support is not ready.
 */
export async function resolveMainClasses(): Promise<IMainClassOption[]> {
  return <Promise<IMainClassOption[]>>vscode.commands.executeCommand(
    'java.execute.workspaceCommand',
    'vscode.java.resolveMainClass') // without an argument, it searches the whole workspace
}

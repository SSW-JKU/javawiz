/**
 * Shortens a class name for display: drops the package and writes nested classes as in the source code.
 * Example: `pkg.Outer$Inner` becomes `Outer.Inner`.
 */
export function shortTypeName (className: string): string {
  const withoutPackage = className.split('.').pop()
  return withoutPackage ? sourceClassName(withoutPackage) : 'error: could not shorten type name'
}

/**
 * Writes a JVM class name the way the source code does. The JVM separates a nested class from its outer
 * class with `$`, so `HelloWorld$Node` becomes `HelloWorld.Node`. Packages and array suffixes are kept:
 * `pkg.Outer$Inner[]` becomes `pkg.Outer.Inner[]`.
 *
 * Anonymous and local classes (`HelloWorld$1`, `HelloWorld$1Local`) and lambdas (`HelloWorld$$Lambda/0x1`)
 * keep their `$`, because they have no name in the source code: a `$` is only replaced when it follows a
 * letter, digit, or `_` and is followed by a letter or `_`.
 *
 * Use it only for text shown to the user. Code that compares or looks up classes keeps the JVM name.
 */
export function sourceClassName (className: string): string {
  return className.replace(/(?<=\w)\$(?=[A-Za-z_])/g, '.')
}

import assert from 'node:assert/strict'
import test from 'node:test'
import { shortTypeName, sourceClassName } from '../src/helpers/Common.ts'

test('writes nested classes as in the source code', () => {
  assert.equal(sourceClassName('HelloWorld$Node'), 'HelloWorld.Node')
  assert.equal(sourceClassName('HelloWorld$Node[]'), 'HelloWorld.Node[]')
  assert.equal(sourceClassName('Outer$Middle$Inner'), 'Outer.Middle.Inner')
  assert.equal(sourceClassName('pkg.Outer$Inner'), 'pkg.Outer.Inner')
  assert.equal(sourceClassName('java.lang.String'), 'java.lang.String')
})

test('keeps the $ of anonymous classes, local classes, and lambdas, which have no source name', () => {
  assert.equal(sourceClassName('HelloWorld$1'), 'HelloWorld$1')
  assert.equal(sourceClassName('HelloWorld$1Local'), 'HelloWorld$1Local')
  assert.equal(sourceClassName('HelloWorld$$Lambda/0x1'), 'HelloWorld$$Lambda/0x1')
})

test('drops the package before writing nested classes as in the source code', () => {
  assert.equal(shortTypeName('pkg.Outer$Inner'), 'Outer.Inner')
  assert.equal(shortTypeName('HelloWorld$Node[]'), 'HelloWorld.Node[]')
  assert.equal(shortTypeName('java.lang.String'), 'String')
})

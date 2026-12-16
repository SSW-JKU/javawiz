package at.jku.ssw.javawiz.intellij.toolwindows

import at.jku.ssw.javawiz.intellij.general.Globals
import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

// The start page in the JavaWiz tool window is a static file that the build prepares in processResources:
// it copies the logo and the title font next to the page and writes the plugin version into it (JW-871).
// Tests run on the processed resources, so reading them from the classpath checks exactly what the plugin ships.
class StartPageResourcesTest {
  private fun resource(name: String) = javaClass.classLoader.getResource("${Globals.Props.DEFAULT}/$name")

  private val page: String by lazy {
    val url = assertNotNull(resource(Globals.Props.DEFAULT_INDEX_URL), "start page not found on the classpath")
    url.readText()
  }

  @Test
  fun `shows the plugin version filled in by the build`() {
    assertTrue(Globals.Props.PLUGIN_VERSION in page, "version ${Globals.Props.PLUGIN_VERSION} missing on the start page")
    assertFalse("\${pluginVersion}" in page, "version placeholder was not replaced")
  }

  @Test
  fun `loads nothing from the internet`() {
    // Links the user clicks (<a href>) may point to websites; stylesheets, scripts, images, and fonts may not.
    val externalResource = Regex("""<(?:link|script|img)\b[^>]*\b(?:src|href)\s*=\s*["']?https?:|url\(\s*["']?https?:""")
    val found = externalResource.findAll(page).map { it.value }.toList()
    assertTrue(found.isEmpty(), "start page loads resources from the internet: $found")
  }

  @Test
  fun `ships the logo and the title font next to the page`() {
    assertNotNull(resource("wizard-hat.svg"), "logo missing next to the start page")
    assertNotNull(resource("UnicaOne-Regular.ttf"), "title font missing next to the start page")
  }
}

// Gives the app's own Dictation.kt two made-up Egyptian conversations and prints what the phone's speech engine writes.
package ai.memora.audio

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.speech.RecognitionService
import android.util.Log
import java.io.File
import kotlin.concurrent.thread
import org.json.JSONArray

class UnreadableAudio(cause: Throwable? = null) : Exception("unreadable_audio", cause)

class TestActivity : Activity() {
  private fun say(text: String) = Log.i("KBMIC", text)

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    thread {
      try {
        packageManager.queryIntentServices(Intent(RecognitionService.SERVICE_INTERFACE), 0).forEach {
          val v = packageManager.getPackageInfo(it.serviceInfo.packageName, 0).versionName
          say("engine ${it.serviceInfo.packageName}/${it.serviceInfo.name} $v")
        }
        say("canDictate ${canDictate(this)}")
        for (name in listOf("a", "b")) {
          val file = File(cacheDir, "$name.m4a")
          assets.open("$name.m4a").use { from -> file.outputStream().use { from.copyTo(it) } }
          val lines = JSONArray(assets.open("$name.json").use { it.readBytes().decodeToString() })
          val times = List(lines.length()) { i -> lines.getJSONObject(i).let { listOf(maxOf(0.0, it.getDouble("start") * 1000 - 120), it.getDouble("end") * 1000 + 120) } }
          val began = System.currentTimeMillis()
          dictate(this, Uri.fromFile(file), times, "ar-EG").forEachIndexed { i, text -> say("RESULT $name $i ${text ?: "<null>"}") }
          say("took $name ${System.currentTimeMillis() - began} ms")
        }
      } catch (e: Throwable) { say("CRASH $e") }
      say("DONE")
    }
  }
}

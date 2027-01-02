package com.ferroboard.ferro_board_mobile

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class MainActivity : FlutterActivity() {
    private var multicastLock: WifiManager.MulticastLock? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private var releaseRunnable: Runnable? = null
    private var pendingShare: Map<String, Any?>? = null
    private var shareChannel: MethodChannel? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger

        // 1. Android MulticastLock scoped strictly to mDNS scan window (5–10s auto-release).
        MethodChannel(messenger, "com.ferroboard.mobile/multicast").setMethodCallHandler { call, result ->
            when (call.method) {
                "acquireLock" -> {
                    val timeoutMs = ((call.argument<Int>("timeoutMs") ?: 8000).coerceIn(2000, 10000)).toLong()
                    acquireMulticastLock(timeoutMs)
                    result.success(null)
                }
                "releaseLock" -> {
                    releaseMulticastLock()
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }

        // 2. Android Share Sheet intake (text/plain & image/* compressed to WebP).
        shareChannel = MethodChannel(messenger, "com.ferroboard.mobile/share").also { ch ->
            ch.setMethodCallHandler { call, result ->
                if (call.method == "consumeInitialShare") {
                    val payload = pendingShare
                    pendingShare = null
                    result.success(payload)
                } else {
                    result.notImplemented()
                }
            }
        }

        // 3. Home Screen Widget updates (Top 3 Focus Today).
        MethodChannel(messenger, "com.ferroboard.mobile/widget").setMethodCallHandler { call, result ->
            if (call.method == "updateTopThree") {
                val items = call.argument<List<Map<String, String>>>("items") ?: emptyList()
                persistWidgetItems(items)
                result.success(null)
            } else {
                result.notImplemented()
            }
        }

        intent?.let { handleShareIntent(it, notifyFlutter = false) }
        FerroSyncWorker.schedule(applicationContext)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShareIntent(intent, notifyFlutter = true)
    }

    private fun acquireMulticastLock(timeoutMs: Long) {
        try {
            val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
            if (multicastLock == null) {
                multicastLock = wifi.createMulticastLock("ferroboard_mdns_lock").apply {
                    setReferenceCounted(false)
                }
            }
            if (multicastLock?.isHeld == false) {
                multicastLock?.acquire()
            }
            releaseRunnable?.let { mainHandler.removeCallbacks(it) }
            releaseRunnable = Runnable { releaseMulticastLock() }.also {
                mainHandler.postDelayed(it, timeoutMs)
            }
        } catch (_: Throwable) {
            // Device may disallow multicast; Flutter falls back to manual IP:Port entry.
        }
    }

    private fun releaseMulticastLock() {
        releaseRunnable?.let { mainHandler.removeCallbacks(it) }
        releaseRunnable = null
        try {
            if (multicastLock?.isHeld == true) {
                multicastLock?.release()
            }
        } catch (_: Throwable) {
        }
    }

    private fun handleShareIntent(intent: Intent, notifyFlutter: Boolean) {
        if (intent.action != Intent.ACTION_SEND) return
        val type = intent.type ?: return
        val payload: Map<String, Any?>? = when {
            type.startsWith("text/") -> {
                val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty()
                if (text.isEmpty()) null else mapOf("kind" to "text", "text" to text)
            }
            type.startsWith("image/") -> {
                val uri: Uri? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
                val webpPath = uri?.let { compressUriToWebp(it) }
                webpPath?.let { mapOf("kind" to "image", "path" to it, "mimeType" to "image/webp") }
            }
            else -> null
        }

        if (payload != null) {
            if (notifyFlutter && shareChannel != null) {
                shareChannel?.invokeMethod("onShareReceived", payload)
            } else {
                pendingShare = payload
            }
        }
    }

    private fun compressUriToWebp(uri: Uri): String? {
        return try {
            val stream = contentResolver.openInputStream(uri) ?: return null
            val bitmap = BitmapFactory.decodeStream(stream)
            stream.close()
            if (bitmap == null) return null
            val outFile = File(cacheDir, "shared_${System.currentTimeMillis()}.webp")
            FileOutputStream(outFile).use { fos ->
                val fmt = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Bitmap.CompressFormat.WEBP_LOSSY
                } else {
                    @Suppress("DEPRECATION")
                    Bitmap.CompressFormat.WEBP
                }
                bitmap.compress(fmt, 82, fos)
            }
            bitmap.recycle()
            outFile.absolutePath
        } catch (_: Throwable) {
            null
        }
    }

    private fun persistWidgetItems(items: List<Map<String, String>>) {
        val arr = JSONArray()
        items.take(3).forEach { m ->
            arr.put(
                JSONObject().apply {
                    put("code", m["code"] ?: "")
                    put("title", m["title"] ?: "")
                }
            )
        }
        getSharedPreferences(FerroFocusWidgetProvider.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(FerroFocusWidgetProvider.KEY_TOP3, arr.toString())
            .apply()

        val mgr = AppWidgetManager.getInstance(this)
        val ids = mgr.getAppWidgetIds(ComponentName(this, FerroFocusWidgetProvider::class.java))
        for (id in ids) {
            FerroFocusWidgetProvider.updateAppWidget(this, mgr, id)
        }
    }

    override fun onDestroy() {
        releaseMulticastLock()
        super.onDestroy()
    }
}

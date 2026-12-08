package com.offscript.offdeck

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.view.Gravity
import android.view.ViewGroup

/**
 * Off Deck para Android: abre el panel de tu PC a pantalla completa,
 * con la pantalla siempre encendida y sin los avisos de Chrome.
 */
class MainActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var extra: WebView      // webs externas a pantalla completa (MetaTFT, etc.)
    private lateinit var closeBtn: Button
    private val prefs by lazy { getSharedPreferences("offdeck", Context.MODE_PRIVATE) }
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0f1115"))
        extra = WebView(this).apply {
            visibility = View.GONE
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient = WebViewClient()
        }
        closeBtn = Button(this).apply {
            text = "✕  Volver al panel"
            visibility = View.GONE
            setOnClickListener { closeExtra() }
        }
        val root = FrameLayout(this)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(extra, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root.addView(closeBtn, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = 24 })
        setContentView(root)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            userAgentString = "$userAgentString OffDeckApp/1.0"
        }
        web.addJavascriptInterface(Bridge(), "OffDeckApp")

        web.webViewClient = object : WebViewClient() {
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showOffline()
            }
        }
        // Para poder elegir fotos (botones con foto)
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    @Suppress("DEPRECATION")
                    startActivityForResult(params.createIntent(), PICK_FILE)
                    true
                } catch (e: Exception) {
                    fileCallback = null
                    false
                }
            }
        }

        hideBars()
        val url = prefs.getString("url", null)
        if (url == null) askServer() else web.loadUrl(url)
    }

    @Deprecated("Activity API")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == PICK_FILE) {
            fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
            fileCallback = null
        } else {
            @Suppress("DEPRECATION")
            super.onActivityResult(requestCode, resultCode, data)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideBars()
    }

    @Deprecated("Activity API")
    override fun onBackPressed() {
        when {
            extra.visibility == View.VISIBLE -> if (extra.canGoBack()) extra.goBack() else closeExtra()
            web.canGoBack() -> web.goBack()   // si no, no hace nada: el panel no se cierra por accidente
        }
    }

    private fun closeExtra() {
        extra.visibility = View.GONE
        closeBtn.visibility = View.GONE
        extra.loadUrl("about:blank")
    }

    private fun hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false)
            window.insetsController?.let {
                it.hide(WindowInsets.Type.systemBars())
                it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
        } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION)
        }
    }

    private fun askServer() {
        val input = EditText(this).apply {
            setText(prefs.getString("url", "http://192.168.1.") ?: "")
            setSingleLine()
            setSelection(text.length)
        }
        AlertDialog.Builder(this)
            .setTitle("Dirección de tu PC")
            .setMessage("Escríbela como aparece en la página del PC (http://localhost:7420/pc.html).\nEjemplo: http://192.168.1.50:7420")
            .setView(input)
            .setCancelable(false)
            .setPositiveButton("Conectar") { _, _ ->
                var u = input.text.toString().trim().trimEnd('/')
                if (!u.startsWith("http")) u = "http://$u"
                if (!Regex(":\\d+$").containsMatchIn(u.substringAfter("://"))) u += ":7420"
                prefs.edit().putString("url", u).apply()
                web.loadUrl(u)
            }
            .show()
    }

    private fun showOffline() {
        val html = """
            <html><body style="background:#0f1115;color:#e9ecf2;font-family:sans-serif;display:grid;place-content:center;height:100vh;text-align:center;margin:0">
            <h1 style="font-size:44px;margin:0">Off<span style="color:#ffb454">Deck</span></h1>
            <p style="font-size:20px">Esperando a tu PC…</p>
            <p style="color:#8b93a7">Comprueba que el PC está encendido, con Off Deck abierto y en la misma Wi-Fi.</p>
            <p><button onclick="OffDeckApp.retry()" style="font-size:18px;padding:12px 22px;border:0;border-radius:12px;background:#ffb454">Reintentar</button>
            <button onclick="OffDeckApp.changeServer()" style="font-size:18px;padding:12px 22px;border:0;border-radius:12px;margin-left:8px">Cambiar PC</button></p>
            <script>setTimeout(function(){ OffDeckApp.retry(); }, 5000);</script>
            </body></html>
        """.trimIndent()
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    inner class Bridge {
        @JavascriptInterface
        fun changeServer() = runOnUiThread { askServer() }

        @JavascriptInterface
        fun openWeb(url: String) = runOnUiThread {
            if (url.startsWith("http://") || url.startsWith("https://")) {
                extra.loadUrl(url)
                extra.visibility = View.VISIBLE
                closeBtn.visibility = View.VISIBLE
            }
        }

        @JavascriptInterface
        fun retry() = runOnUiThread { prefs.getString("url", null)?.let { web.loadUrl(it) } }
    }

    companion object {
        private const val PICK_FILE = 42
    }
}

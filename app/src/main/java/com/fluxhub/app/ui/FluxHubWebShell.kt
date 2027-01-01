package com.fluxhub.app.ui

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.fluxhub.app.BuildConfig
import com.fluxhub.app.setup.LanBubbleSyncServer
import org.json.JSONObject
import java.util.Locale

private const val LIVE_WEB_URL = "https://fluxhub-tv.web.app"
private const val OFFLINE_ORIGIN = "https://fluxhub.local"

private class FluxHubJsBridge(
    private val appContext: Context,
    private val onCheckUpdates: () -> Unit,
    private val onDownloadAndInstallUpdate: (String) -> Unit,
    private val onPlayNative: (String, String, String, String) -> Unit,
    private val onShowSoftKeyboard: () -> Unit,
    private val onHideSoftKeyboard: () -> Unit,
    private val onStartVoice: () -> Unit,
    private val onStopVoice: () -> Unit,
    private val onSpeak: (String) -> Unit,
    private val onStopSpeaking: () -> Unit,
    private val onLanSyncReceived: (String) -> Unit,
    private val onBackupUploaded: (String) -> Unit
) {
    @JavascriptInterface
    fun showSoftKeyboard() {
        onShowSoftKeyboard()
    }

    @JavascriptInterface
    fun hideSoftKeyboard() {
        onHideSoftKeyboard()
    }

    @JavascriptInterface
    fun showKeyboard() {
        onShowSoftKeyboard()
    }

    @JavascriptInterface
    fun hideKeyboard() {
        onHideSoftKeyboard()
    }
    @JavascriptInterface
    fun checkForUpdates() {
        onCheckUpdates()
    }

    @JavascriptInterface
    fun downloadAndInstallUpdate(apkUrl: String) {
        onDownloadAndInstallUpdate(apkUrl)
    }

    @JavascriptInterface
    fun playNative(url: String, title: String) {
        onPlayNative(url, title, "OmiaHub Media3", "")
    }

    @JavascriptInterface
    fun playNative(url: String, title: String, sourceLabel: String) {
        onPlayNative(url, title, sourceLabel.ifBlank { "OmiaHub Media3" }, "")
    }

    @JavascriptInterface
    fun playNative(url: String, title: String, sourceLabel: String, preferredAudioLanguage: String) {
        onPlayNative(url, title, sourceLabel.ifBlank { "OmiaHub Media3" }, preferredAudioLanguage)
    }

    @JavascriptInterface
    fun getAppVersion(): String {
        return "${BuildConfig.VERSION_NAME} (Build ${BuildConfig.VERSION_CODE})"
    }

    @JavascriptInterface
    fun getAppVersionCode(): Int {
        return BuildConfig.VERSION_CODE
    }

    @JavascriptInterface
    fun getAppVersionName(): String {
        return BuildConfig.VERSION_NAME
    }

    @JavascriptInterface
    fun getInstalledVersion(): String {
        return BuildConfig.VERSION_NAME
    }

    @JavascriptInterface
    fun getInstalledBuild(): Int {
        return BuildConfig.VERSION_CODE
    }

    @JavascriptInterface
    fun startVoiceRecognition() {
        onStartVoice()
    }

    @JavascriptInterface
    fun stopVoiceRecognition() {
        onStopVoice()
    }

    @JavascriptInterface
    fun speak(text: String) {
        onSpeak(text)
    }

    @JavascriptInterface
    fun stopSpeaking() {
        onStopSpeaking()
    }

    @JavascriptInterface
    fun startLanBubble(deviceName: String, payloadJson: String, enableDiscovery: Boolean): String {
        return LanBubbleSyncServer.start(
            name = deviceName,
            initialPayloadJson = payloadJson,
            enableDiscovery = enableDiscovery,
            onSyncReceived = onLanSyncReceived,
            onBackupReceived = onBackupUploaded
        ).fold(
            onSuccess = { it.toString() },
            onFailure = { JSONObject().put("error", it.message ?: "Failed to start LAN Bubble").toString() }
        )
    }

    @JavascriptInterface
    fun stopLanBubble() {
        LanBubbleSyncServer.stop()
    }

    @JavascriptInterface
    fun getLanBubbleStatus(): String {
        return LanBubbleSyncServer.buildStatusJson().toString()
    }

    @JavascriptInterface
    fun discoverLanPeers(): String {
        return LanBubbleSyncServer.discoverPeers()
    }

    @JavascriptInterface
    fun pushLanBubble(hostPort: String, code: String, payloadJson: String): String {
        return LanBubbleSyncServer.pushToHost(hostPort, code, payloadJson).fold(
            onSuccess = { JSONObject().put("ok", true).put("response", it).toString() },
            onFailure = { JSONObject().put("ok", false).put("error", it.message ?: "Push failed").toString() }
        )
    }

    @JavascriptInterface
    fun startBackupQrServer(backupJson: String): String {
        return LanBubbleSyncServer.startBackupQr(
            backupJson = backupJson,
            onBackupReceived = onBackupUploaded
        ).fold(
            onSuccess = { it.toString() },
            onFailure = { JSONObject().put("error", it.message ?: "Failed to start Backup QR").toString() }
        )
    }

    @JavascriptInterface
    fun stopBackupQrServer() {
        LanBubbleSyncServer.stop()
    }

    fun isMeteredOrSlowConnection(): Boolean {
        return try {
            val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            if (cm.isActiveNetworkMetered) return true
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return true
            val downKbps = caps.linkDownstreamBandwidthKbps
            downKbps in 1..4999
        } catch (_: Throwable) {
            false
        }
    }
}

private class DpadWebView(
    context: Context,
    private val onMenuKey: () -> Unit
) : WebView(context) {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val dir = when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_UP -> "up"
            KeyEvent.KEYCODE_DPAD_DOWN -> "down"
            KeyEvent.KEYCODE_DPAD_LEFT -> "left"
            KeyEvent.KEYCODE_DPAD_RIGHT -> "right"
            else -> null
        }

        if (dir != null) {
            if (event.action == KeyEvent.ACTION_DOWN) {
                evaluateJavascript(
                    "window.__fluxhubDpadMove && window.__fluxhubDpadMove('$dir');",
                    null
                )
            }
            return true
        }

        if (event.keyCode == KeyEvent.KEYCODE_MENU && event.action == KeyEvent.ACTION_DOWN) {
            onMenuKey()
            return true
        }

        if (event.keyCode == KeyEvent.KEYCODE_DPAD_CENTER || event.keyCode == KeyEvent.KEYCODE_ENTER) {
            // Do not swallow DPAD_CENTER / ENTER before it reaches the WebView so DOM keydown/click
            // handlers and native InputConnection activation both receive the event cleanly.
            return super.dispatchKeyEvent(event)
        }

        return super.dispatchKeyEvent(event)
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun FluxHubWebShell(
    modifier: Modifier = Modifier,
    onCheckUpdates: () -> Unit,
    onDownloadAndInstallUpdate: (apkUrl: String) -> Unit,
    onPlayNative: (url: String, title: String, sourceLabel: String, preferredAudioLanguage: String) -> Unit,
    onWebViewReady: (WebView) -> Unit
) {
    val context = LocalContext.current
    val webViewHolder = remember { arrayOfNulls<WebView>(1) }
    val speechHolder = remember { arrayOfNulls<SpeechRecognizer>(1) }
    val ttsReadyHolder = remember { booleanArrayOf(false) }
    val ttsHolder = remember(context) {
        val holder = arrayOfNulls<TextToSpeech>(1)
        runCatching {
            holder[0] = TextToSpeech(context.applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    holder[0]?.language = Locale.getDefault()
                    ttsReadyHolder[0] = true
                }
            }
        }
        holder
    }

    val speakText = remember(ttsHolder, ttsReadyHolder) {
        { text: String ->
            val clean = text.trim()
            if (clean.isNotEmpty() && ttsReadyHolder[0]) {
                runCatching {
                    ttsHolder[0]?.speak(clean, TextToSpeech.QUEUE_FLUSH, null, "omai_${System.currentTimeMillis()}")
                }
            }
            Unit
        }
    }

    val stopSpeakingText = remember(ttsHolder) {
        {
            runCatching { ttsHolder[0]?.stop() }
            Unit
        }
    }

    val startVoice = remember(context) {
        {
            webViewHolder[0]?.post {
                val hasMic = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED
                if (!hasMic) {
                    (context as? Activity)?.let { act ->
                        ActivityCompat.requestPermissions(
                            act,
                            arrayOf(Manifest.permission.RECORD_AUDIO),
                            9042
                        )
                    }
                    webViewHolder[0]?.evaluateJavascript(
                        "window.__omAiVoiceError && window.__omAiVoiceError('Microphone permission requested. Please grant it and tap Voice again.');",
                        null
                    )
                    return@post
                }
                if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                    webViewHolder[0]?.evaluateJavascript(
                        "window.__omAiVoiceError && window.__omAiVoiceError('Speech recognition is unavailable on this device.');",
                        null
                    )
                    return@post
                }
                runCatching { speechHolder[0]?.destroy() }
                val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
                speechHolder[0] = recognizer
                recognizer.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        webViewHolder[0]?.evaluateJavascript(
                            "window.__omAiVoiceState && window.__omAiVoiceState('listening');",
                            null
                        )
                    }
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        webViewHolder[0]?.evaluateJavascript(
                            "window.__omAiVoiceState && window.__omAiVoiceState('processing');",
                            null
                        )
                    }
                    override fun onError(error: Int) {
                        val msg = when (error) {
                            SpeechRecognizer.ERROR_NO_MATCH -> "Didn't catch that. Try speaking again."
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech detected."
                            else -> "Voice input error ($error)."
                        }
                        val quoted = JSONObject.quote(msg)
                        webViewHolder[0]?.evaluateJavascript(
                            "window.__omAiVoiceError && window.__omAiVoiceError($quoted);",
                            null
                        )
                    }
                    override fun onResults(results: Bundle?) {
                        val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val transcript = matches?.firstOrNull()?.trim().orEmpty()
                        if (transcript.isNotEmpty()) {
                            val quoted = JSONObject.quote(transcript)
                            webViewHolder[0]?.evaluateJavascript(
                                "window.__omAiVoiceResult && window.__omAiVoiceResult($quoted);",
                                null
                            )
                        } else {
                            webViewHolder[0]?.evaluateJavascript(
                                "window.__omAiVoiceError && window.__omAiVoiceError('No speech recognized.');",
                                null
                            )
                        }
                    }
                    override fun onPartialResults(partialResults: Bundle?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(
                        RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                    )
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                }
                recognizer.startListening(intent)
            }
            Unit
        }
    }

    val stopVoice = remember {
        {
            webViewHolder[0]?.post {
                runCatching { speechHolder[0]?.stopListening() }
            }
            Unit
        }
    }

    val onLanSyncReceived = remember {
        { json: String ->
            webViewHolder[0]?.post {
                val quoted = JSONObject.quote(json)
                webViewHolder[0]?.evaluateJavascript(
                    "window.__omiahubLanSyncReceived && window.__omiahubLanSyncReceived($quoted);",
                    null
                )
            }
            Unit
        }
    }

    val onBackupUploaded = remember {
        { json: String ->
            webViewHolder[0]?.post {
                val quoted = JSONObject.quote(json)
                webViewHolder[0]?.evaluateJavascript(
                    "window.__omiahubBackupUploaded && window.__omiahubBackupUploaded($quoted);",
                    null
                )
            }
            Unit
        }
    }

    val triggerSoftKeyboard = remember(context) {
        {
            webViewHolder[0]?.let { wv ->
                wv.post {
                    wv.requestFocus()
                    val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    imm?.showSoftInput(wv, InputMethodManager.SHOW_IMPLICIT)
                }
            }
            Unit
        }
    }

    val hideSoftKeyboard = remember(context) {
        {
            webViewHolder[0]?.let { wv ->
                wv.post {
                    val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
                    imm?.hideSoftInputFromWindow(wv.windowToken, 0)
                }
            }
            Unit
        }
    }

    val bridge = remember(
        context,
        onCheckUpdates,
        onDownloadAndInstallUpdate,
        onPlayNative,
        triggerSoftKeyboard,
        hideSoftKeyboard,
        startVoice,
        stopVoice,
        speakText,
        stopSpeakingText,
        onLanSyncReceived,
        onBackupUploaded
    ) {
        FluxHubJsBridge(
            appContext = context.applicationContext,
            onCheckUpdates = onCheckUpdates,
            onDownloadAndInstallUpdate = onDownloadAndInstallUpdate,
            onPlayNative = onPlayNative,
            onShowSoftKeyboard = triggerSoftKeyboard,
            onHideSoftKeyboard = hideSoftKeyboard,
            onStartVoice = startVoice,
            onStopVoice = stopVoice,
            onSpeak = speakText,
            onStopSpeaking = stopSpeakingText,
            onLanSyncReceived = onLanSyncReceived,
            onBackupUploaded = onBackupUploaded
        )
    }

    val webView = remember {
        DpadWebView(context, onMenuKey = onCheckUpdates).apply {
            webViewHolder[0] = this
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(AndroidColor.parseColor("#080C16"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isFocusable = true
            isFocusableInTouchMode = true
            descendantFocusability = ViewGroup.FOCUS_AFTER_DESCENDANTS
            requestFocus()

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                allowFileAccess = true
                allowContentAccess = true
                mediaPlaybackRequiresUserGesture = false
                mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
                useWideViewPort = true
                loadWithOverviewMode = true
                cacheMode = WebSettings.LOAD_DEFAULT
                userAgentString = "$userAgentString FluxHubTV/${BuildConfig.VERSION_NAME}"
            }

            addJavascriptInterface(bridge, "FluxHubAndroid")
            addJavascriptInterface(bridge, "FluxHubBridge")
            addJavascriptInterface(bridge, "AndroidBridge")

            webChromeClient = object : WebChromeClient() {
                private var customView: View? = null
                private var customViewCallback: CustomViewCallback? = null

                override fun getDefaultVideoPoster(): Bitmap {
                    return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888).apply {
                        eraseColor(AndroidColor.BLACK)
                    }
                }

                override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                    if (customView != null) {
                        callback?.onCustomViewHidden()
                        return
                    }
                    val activity = context as? Activity ?: return
                    customView = view
                    customViewCallback = callback
                    val decor = activity.window.decorView as? FrameLayout
                    decor?.addView(
                        view,
                        FrameLayout.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                    )
                }

                override fun onHideCustomView() {
                    val activity = context as? Activity
                    val decor = activity?.window?.decorView as? FrameLayout
                    customView?.let { decor?.removeView(it) }
                    customView = null
                    customViewCallback?.onCustomViewHidden()
                    customViewCallback = null
                }
            }

            webViewClient = object : WebViewClient() {
                private var fellBackToOffline = false

                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val url = request?.url ?: return null
                    if (url.host == "fluxhub.local") {
                        val rawPath = (url.path ?: "/index.html").trimStart('/')
                        val assetPath = if (rawPath.isBlank()) "web/index.html" else "web/$rawPath"
                        return runCatching {
                            val stream = context.assets.open(assetPath)
                            val mime = when {
                                assetPath.endsWith(".html") -> "text/html"
                                assetPath.endsWith(".js") -> "application/javascript"
                                assetPath.endsWith(".css") -> "text/css"
                                assetPath.endsWith(".svg") -> "image/svg+xml"
                                assetPath.endsWith(".png") -> "image/png"
                                assetPath.endsWith(".ico") -> "image/x-icon"
                                assetPath.endsWith(".json") || assetPath.endsWith(".webmanifest") -> "application/json"
                                else -> "application/octet-stream"
                            }
                            WebResourceResponse(mime, "UTF-8", stream)
                        }.getOrElse {
                            runCatching {
                                WebResourceResponse("text/html", "UTF-8", context.assets.open("web/index.html"))
                            }.getOrNull()
                        }
                    }
                    return super.shouldInterceptRequest(view, request)
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    if (request?.isForMainFrame == true && !fellBackToOffline) {
                        fellBackToOffline = true
                        view?.post { view.loadUrl("$OFFLINE_ORIGIN/index.html") }
                    }
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    view?.requestFocus()
                    // Inject crisp Fire TV / Android TV D-pad focus highlight styling
                    view?.evaluateJavascript(
                        """
                        (function() {
                          if (document.getElementById('fluxhub-tv-dpad-style')) return;
                          var style = document.createElement('style');
                          style.id = 'fluxhub-tv-dpad-style';
                          style.textContent = 'button:not(.omia-pill):not(.omia-card):not(.omia-poster-btn):not(.omia-toggle):focus, a:not(.omia-pill):focus, input:not([data-tv-editing]):focus, select:focus, [role="button"]:not(.omia-pill):not(.omia-card):focus, [data-focusable="true"]:not(.omia-pill):not(.omia-card):not(.omia-poster-btn):not(.omia-toggle):not([data-tv-editing]):focus, [tabindex="0"]:not(.omia-pill):not(.omia-card):not(.omia-poster-btn):not(.omia-toggle):not([data-tv-editing]):focus { outline: 2.5px solid #00D4FF !important; outline-offset: 2px !important; }';
                          document.head.appendChild(style);
                        })();
                        """.trimIndent(),
                        null
                    )
                }
            }

            loadUrl(LIVE_WEB_URL)
        }
    }

    DisposableEffect(webView) {
        onWebViewReady(webView)
        webView.requestFocus()
        onDispose {
            runCatching { speechHolder[0]?.destroy() }
            runCatching {
                ttsHolder[0]?.stop()
                ttsHolder[0]?.shutdown()
            }
            webView.destroy()
        }
    }

    AndroidView(
        factory = { webView },
        update = { it.requestFocus() },
        modifier = modifier
    )
}

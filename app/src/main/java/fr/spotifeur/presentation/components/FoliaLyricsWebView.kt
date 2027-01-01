package fr.spotifeur.presentation.components

import android.annotation.SuppressLint
import android.graphics.Color as AndroidColor
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.material3.ColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.webkit.WebViewAssetLoader
import fr.spotifeur.data.model.Lyrics
import fr.spotifeur.data.model.Song
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject

data class FoliaModeOption(val id: String, val label: String)

val FOLIA_VISUALIZER_MODES: List<FoliaModeOption> = listOf(
    FoliaModeOption("classic", "Classic"),
    FoliaModeOption("monet", "Monet"),
    FoliaModeOption("lumiere", "Lumiere"),
    FoliaModeOption("sonnet", "Sonnet"),
    FoliaModeOption("pendolo", "Pendolo"),
    FoliaModeOption("diorama", "Diorama"),
    FoliaModeOption("hanabi", "Hanabi"),
    FoliaModeOption("fume", "Fume"),
    FoliaModeOption("nebbia", "Nebbia"),
    FoliaModeOption("partita", "Partita"),
    FoliaModeOption("cadenza", "Cadenza"),
    FoliaModeOption("tempera", "Tempera"),
    FoliaModeOption("tilt", "Tilt"),
    FoliaModeOption("tune", "Tune"),
    FoliaModeOption("still", "Still"),
)

val FOLIA_BACKGROUND_MODES: List<FoliaModeOption> = listOf(
    FoliaModeOption("latent", "Latent"),
    FoliaModeOption("common", "Common"),
    FoliaModeOption("monet", "Monet"),
    FoliaModeOption("sora", "Sora"),
    FoliaModeOption("nomand", "Nomand"),
)

private const val FOLIA_ENTRY_URL = "https://appassets.androidplatform.net/assets/folia-lyrics/index.html"

private fun Color.toHexRgb(): String = String.format("#%06X", 0xFFFFFF and this.toArgb())

private fun buildTrackPayloadJson(
    song: Song?,
    totalDurationMs: Long,
    colorScheme: ColorScheme,
): String {
    val palette = JSONObject().apply {
        put("primary", colorScheme.primary.toHexRgb())
        put("secondary", colorScheme.secondary.toHexRgb())
        put("background", colorScheme.primaryContainer.toHexRgb())
        put("text", colorScheme.onPrimaryContainer.toHexRgb())
    }
    val rawCover = song?.albumArtUriString?.trim()
    val safeCover = if (rawCover != null && (rawCover.startsWith("https://") || rawCover.startsWith("http://") || rawCover.startsWith("data:"))) {
        rawCover
    } else {
        JSONObject.NULL
    }
    val duration = when {
        totalDurationMs > 0L -> totalDurationMs
        (song?.duration ?: 0L) > 0L -> song!!.duration
        else -> 0L
    }
    return JSONObject().apply {
        put("id", song?.id ?: "")
        put("title", song?.title ?: "")
        put("artist", song?.artist ?: "")
        put("album", song?.album ?: "")
        put("coverUrl", safeCover)
        put("durationMs", duration)
        put("seed", song?.id?.ifBlank { song.title } ?: "spotifeur")
        put("palette", palette)
    }.toString()
}

private fun buildLyricsPayloadJson(
    lyrics: Lyrics?,
    showTranslation: Boolean,
    showRomanization: Boolean,
): String {
    val root = JSONObject().apply {
        put("showTranslation", showTranslation)
        put("showRomanization", showRomanization)
    }
    val syncedArray = JSONArray()
    lyrics?.synced?.forEach { line ->
        val obj = JSONObject().apply {
            put("timeMs", line.time)
            put("line", line.line)
            if (!line.translation.isNullOrBlank()) {
                put("translation", line.translation)
            }
            if (!line.romanization.isNullOrBlank()) {
                put("romanization", line.romanization)
            }
            val words = line.words
            if (!words.isNullOrEmpty()) {
                val wordsArray = JSONArray()
                words.forEach { w ->
                    wordsArray.put(
                        JSONObject().apply {
                            put("timeMs", w.time)
                            put("word", w.word)
                            put("startsNewWord", w.startsNewWord)
                        }
                    )
                }
                put("words", wordsArray)
            }
        }
        syncedArray.put(obj)
    }
    root.put("synced", syncedArray)

    val plainArray = JSONArray()
    lyrics?.plain?.forEach { plainArray.put(it) }
    root.put("plain", plainArray)

    return root.toString()
}

private class FoliaJsBridge(
    private val webViewProvider: () -> WebView?,
    private val onReadyCallback: () -> Unit,
    private val onSeekCallback: (Long) -> Unit,
    private val onToggleChromeCallback: () -> Unit,
) {
    @JavascriptInterface
    fun onReady() {
        webViewProvider()?.post { onReadyCallback() }
    }

    @JavascriptInterface
    fun onSeekTo(timeMs: Double) {
        val target = timeMs.toLong().coerceAtLeast(0L)
        webViewProvider()?.post { onSeekCallback(target) }
    }

    @JavascriptInterface
    fun onToggleChrome() {
        webViewProvider()?.post { onToggleChromeCallback() }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun FoliaLyricsWebView(
    song: Song?,
    lyrics: Lyrics?,
    totalDurationMs: Long,
    isPlaying: Boolean,
    playbackPositionFlow: StateFlow<Long>,
    positionOverrideMs: Long?,
    lyricsSyncOffsetMs: Int,
    colorScheme: ColorScheme,
    visualizerMode: String,
    backgroundMode: String,
    showTranslation: Boolean,
    showRomanization: Boolean,
    onSeekTo: (Long) -> Unit,
    onToggleChrome: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current

    val currentOnSeekTo by rememberUpdatedState(onSeekTo)
    val currentOnToggleChrome by rememberUpdatedState(onToggleChrome)

    var webViewRef by remember { mutableStateOf<WebView?>(null) }
    var readyTick by remember { mutableIntStateOf(0) }

    val assetLoader = remember(context) {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context))
            .build()
    }

    fun pushJs(view: WebView?, script: String) {
        if (view == null) return
        view.post {
            view.evaluateJavascript(
                "if(window.__SPOTIFEUR_FOLIA__){$script}",
                null
            )
        }
    }

    val trackJson = remember(song, totalDurationMs, colorScheme) {
        buildTrackPayloadJson(song, totalDurationMs, colorScheme)
    }
    val lyricsJson = remember(lyrics, showTranslation, showRomanization) {
        buildLyricsPayloadJson(lyrics, showTranslation, showRomanization)
    }
    val displayOptionsJson = remember(showTranslation, showRomanization) {
        JSONObject().apply {
            put("showTranslation", showTranslation)
            put("showRomanization", showRomanization)
        }.toString()
    }

    // Push track & palette whenever ready or changed.
    LaunchedEffect(webViewRef, readyTick, trackJson) {
        if (readyTick == 0) return@LaunchedEffect
        val quoted = JSONObject.quote(trackJson)
        pushJs(webViewRef, "window.__SPOTIFEUR_FOLIA__.setTrack($quoted);")
    }

    // Push lyrics whenever ready or changed.
    LaunchedEffect(webViewRef, readyTick, lyricsJson) {
        if (readyTick == 0) return@LaunchedEffect
        val quoted = JSONObject.quote(lyricsJson)
        pushJs(webViewRef, "window.__SPOTIFEUR_FOLIA__.setLyrics($quoted);")
    }

    // Push visualizer mode whenever ready or changed.
    LaunchedEffect(webViewRef, readyTick, visualizerMode) {
        if (readyTick == 0) return@LaunchedEffect
        val quoted = JSONObject.quote(visualizerMode)
        pushJs(webViewRef, "window.__SPOTIFEUR_FOLIA__.setMode($quoted);")
    }

    // Push background mode whenever ready or changed.
    LaunchedEffect(webViewRef, readyTick, backgroundMode) {
        if (readyTick == 0) return@LaunchedEffect
        val quoted = JSONObject.quote(backgroundMode)
        pushJs(webViewRef, "window.__SPOTIFEUR_FOLIA__.setBackgroundMode($quoted);")
    }

    // Push display options whenever ready or changed.
    LaunchedEffect(webViewRef, readyTick, displayOptionsJson) {
        if (readyTick == 0) return@LaunchedEffect
        val quoted = JSONObject.quote(displayOptionsJson)
        pushJs(webViewRef, "window.__SPOTIFEUR_FOLIA__.setDisplayOptions($quoted);")
    }

    // Smart clock sync: immediate update on discrete changes + periodic drift correction while playing.
    LaunchedEffect(webViewRef, readyTick, isPlaying, lyricsSyncOffsetMs, positionOverrideMs, song?.id) {
        if (readyTick == 0) return@LaunchedEffect
        val effectivePos = positionOverrideMs ?: playbackPositionFlow.value
        val activePlaying = isPlaying && positionOverrideMs == null
        pushJs(
            webViewRef,
            "window.__SPOTIFEUR_FOLIA__.setClock($effectivePos, $activePlaying, $lyricsSyncOffsetMs);"
        )
        if (activePlaying) {
            while (true) {
                delay(900L)
                val pos = playbackPositionFlow.value
                pushJs(
                    webViewRef,
                    "window.__SPOTIFEUR_FOLIA__.setClock($pos, true, $lyricsSyncOffsetMs);"
                )
            }
        }
    }

    // Pause/resume WebView rendering with Android lifecycle to save battery.
    DisposableEffect(lifecycleOwner, webViewRef) {
        val view = webViewRef
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_PAUSE -> {
                    pushJs(view, "window.__SPOTIFEUR_FOLIA__.setPaused(true);")
                    view?.onPause()
                }
                Lifecycle.Event.ON_RESUME -> {
                    view?.onResume()
                    pushJs(view, "window.__SPOTIFEUR_FOLIA__.setPaused(false);")
                }
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            webViewRef?.apply {
                removeJavascriptInterface("SpotifeurBridge")
                stopLoading()
                destroy()
            }
            webViewRef = null
        }
    }

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            WebView(ctx).apply {
                setBackgroundColor(AndroidColor.TRANSPARENT)
                setLayerType(View.LAYER_TYPE_HARDWARE, null)
                overScrollMode = View.OVER_SCROLL_NEVER
                isVerticalScrollBarEnabled = false
                isHorizontalScrollBarEnabled = false

                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    allowFileAccess = false
                    allowContentAccess = false
                    loadWithOverviewMode = true
                    useWideViewPort = true
                    cacheMode = WebSettings.LOAD_DEFAULT
                    mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                }

                webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(
                        view: WebView,
                        request: WebResourceRequest
                    ): WebResourceResponse? {
                        return assetLoader.shouldInterceptRequest(request.url)
                    }
                }

                val bridge = FoliaJsBridge(
                    webViewProvider = { webViewRef },
                    onReadyCallback = { readyTick += 1 },
                    onSeekCallback = { ms -> currentOnSeekTo(ms) },
                    onToggleChromeCallback = { currentOnToggleChrome() },
                )
                addJavascriptInterface(bridge, "SpotifeurBridge")
                loadUrl(FOLIA_ENTRY_URL)
                webViewRef = this
            }
        },
        update = { view ->
            if (webViewRef !== view) {
                webViewRef = view
            }
        },
    )
}

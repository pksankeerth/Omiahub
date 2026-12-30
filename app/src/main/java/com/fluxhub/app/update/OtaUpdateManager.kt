package com.fluxhub.app.update

import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.fluxhub.app.BuildConfig
import com.fluxhub.app.model.AppReleaseInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import javax.net.ssl.HttpsURLConnection

/**
 * GitHub Release & Firebase version.json OTA Updater for FluxHub:
 * Checks /releases/latest and https://fluxhub-tv.web.app/version.json over HTTPS,
 * compares SemVer + buildNumber against BuildConfig, downloads fluxhub-release.apk
 * via DownloadManager or HTTPS stream, and launches the Android package installer.
 */
class OtaUpdateManager(private val context: Context) {

    fun parseSemverParts(versionString: String): List<Int> {
        val cleaned = versionString.trim()
            .removePrefix("web-v")
            .removePrefix("WEB-V")
            .removePrefix("v")
            .removePrefix("V")
            .substringBefore("-")
            .substringBefore("+")
        return cleaned.split(".")
            .mapNotNull { it.toIntOrNull() }
            .ifEmpty { listOf(0, 0, 0) }
    }

    fun isNewerVersion(remoteVersion: String, currentVersion: String = BuildConfig.VERSION_NAME): Boolean {
        val remote = parseSemverParts(remoteVersion)
        val local = parseSemverParts(currentVersion)
        val maxLen = maxOf(remote.size, local.size)
        for (i in 0 until maxLen) {
            val r = remote.getOrElse(i) { 0 }
            val l = local.getOrElse(i) { 0 }
            if (r > l) return true
            if (r < l) return false
        }
        return false
    }

    private fun fetchVersionJson(): Triple<String, Int, String>? {
        val ts = System.currentTimeMillis()
        val urls = listOf(
            "$VERSION_JSON_URL?t=$ts",
            "$FALLBACK_VERSION_JSON_URL?t=$ts"
        )
        for (target in urls) {
            val res = runCatching {
                val conn = (URL(target).openConnection() as HttpsURLConnection).apply {
                    connectTimeout = 8_000
                    readTimeout = 8_000
                    requestMethod = "GET"
                    useCaches = false
                    setRequestProperty("Accept", "application/json")
                    setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate")
                    setRequestProperty("Pragma", "no-cache")
                    setRequestProperty("User-Agent", "FluxHub-Android/${BuildConfig.VERSION_NAME}")
                }
                val code = conn.responseCode
                if (code != 200) {
                    conn.disconnect()
                    return@runCatching null
                }
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()
                val json = JSONObject(body)
                val version = json.optString("version", "").trim()
                val build = json.optInt("build", json.optInt("buildNumber", 0))
                val apkUrl = json.optString("apkUrl", DEFAULT_APK_URL)
                if (version.isBlank() && build <= 0) null else Triple(version, build, apkUrl)
            }.getOrNull()
            if (res != null) return res
        }
        return null
    }

    suspend fun checkLatestGitHubRelease(repoSlug: String = DEFAULT_REPO_SLUG): Result<AppReleaseInfo> = withContext(Dispatchers.IO) {
        val cleanSlug = repoSlug.trim()
            .removePrefix("https://github.com/")
            .trim('/')
            .ifBlank { DEFAULT_REPO_SLUG }
        if (!cleanSlug.contains("/")) {
            return@withContext Result.failure(IllegalArgumentException("Enter repository as owner/repo (e.g. $DEFAULT_REPO_SLUG)"))
        }

        val versionJsonMeta = fetchVersionJson()

        // Prefer authoritative integer build number from cache-busted version.json first
        if (versionJsonMeta != null && versionJsonMeta.second > 0) {
            val (ver, build, apkUrl) = versionJsonMeta
            val isNewerByBuild = build > BuildConfig.VERSION_CODE
            if (isNewerByBuild) {
                val releaseNotes = runCatching {
                    val conn = (URL(LATEST_RELEASE_API).openConnection() as HttpsURLConnection).apply {
                        connectTimeout = 6_000
                        readTimeout = 6_000
                        requestMethod = "GET"
                        useCaches = false
                        setRequestProperty("Accept", "application/vnd.github+json")
                        setRequestProperty("User-Agent", "FluxHub-Android/${BuildConfig.VERSION_NAME}")
                    }
                    if (conn.responseCode == 200) {
                        val body = conn.inputStream.bufferedReader().use { it.readText() }
                        conn.disconnect()
                        JSONObject(body).optString("body", "").takeIf { it.isNotBlank() }
                    } else {
                        conn.disconnect()
                        null
                    }
                }.getOrNull() ?: "OmiaHub v$ver (Build $build) is ready to install."

                return@withContext Result.success(
                    AppReleaseInfo(
                        latestVersion = ver.ifBlank { "Build $build" },
                        releaseNotes = releaseNotes,
                        apkDownloadUrl = apkUrl.ifBlank { DEFAULT_APK_URL },
                        htmlReleaseUrl = "https://github.com/$cleanSlug/releases/latest",
                        isUpdateAvailable = true,
                        latestBuild = build
                    )
                )
            }
        }

        val githubResult = runCatching {
            val apiUrl = URL("https://api.github.com/repos/$cleanSlug/releases/latest")
            val conn = (apiUrl.openConnection() as HttpsURLConnection).apply {
                connectTimeout = 10_000
                readTimeout = 10_000
                requestMethod = "GET"
                useCaches = false
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("Cache-Control", "no-cache, no-store, must-revalidate")
                setRequestProperty("User-Agent", "FluxHub-Android/${BuildConfig.VERSION_NAME}")
            }
            val code = conn.responseCode
            if (code != 200) {
                conn.disconnect()
                throw IllegalStateException("GitHub Releases returned HTTP $code.")
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()

            val json = JSONObject(body)
            val tagName = json.optString("tag_name", BuildConfig.VERSION_NAME)
            val cleanTagVer = tagName.removePrefix("web-v").removePrefix("v").removePrefix("V")
            val releaseBody = json.optString("body", "Latest build of OmiaHub.")
            val htmlUrl = json.optString("html_url", "https://github.com/$cleanSlug/releases/latest")

            var apkUrl = "https://github.com/$cleanSlug/releases/latest/download/fluxhub-release.apk"
            val assets = json.optJSONArray("assets")
            if (assets != null) {
                for (i in 0 until assets.length()) {
                    val asset = assets.getJSONObject(i)
                    val name = asset.optString("name", "")
                    if (name.equals("fluxhub-release.apk", ignoreCase = true)) {
                        apkUrl = asset.optString("browser_download_url", apkUrl)
                        break
                    } else if (name.endsWith(".apk", ignoreCase = true)) {
                        apkUrl = asset.optString("browser_download_url", apkUrl)
                    }
                }
            }

            val remoteBuild = versionJsonMeta?.second ?: 0
            val isNewerByTag = isNewerVersion(tagName, BuildConfig.VERSION_NAME)
            val isNewerByBuild = remoteBuild > BuildConfig.VERSION_CODE

            val displayVersion = if (remoteBuild > BuildConfig.VERSION_CODE && !versionJsonMeta?.first.isNullOrBlank()) {
                versionJsonMeta!!.first
            } else {
                cleanTagVer
            }

            AppReleaseInfo(
                latestVersion = displayVersion,
                releaseNotes = releaseBody,
                apkDownloadUrl = apkUrl,
                htmlReleaseUrl = htmlUrl,
                isUpdateAvailable = isNewerByTag || isNewerByBuild,
                latestBuild = remoteBuild
            )
        }

        if (githubResult.isSuccess) {
            return@withContext githubResult
        }

        // Fallback to version.json if GitHub API is rate-limited or unreachable
        if (versionJsonMeta != null) {
            val (ver, build, apkUrl) = versionJsonMeta
            val isNewer = if (build > 0) {
                build > BuildConfig.VERSION_CODE
            } else {
                ver.isNotBlank() && isNewerVersion(ver, BuildConfig.VERSION_NAME)
            }
            return@withContext Result.success(
                AppReleaseInfo(
                    latestVersion = ver.ifBlank { "Build $build" },
                    releaseNotes = "OmiaHub v$ver (Build $build) is ready to install.",
                    apkDownloadUrl = apkUrl.ifBlank { DEFAULT_APK_URL },
                    htmlReleaseUrl = "https://github.com/$cleanSlug/releases/latest",
                    isUpdateAvailable = isNewer,
                    latestBuild = build
                )
            )
        }

        githubResult
    }

    private fun showToast(message: String, duration: Int = Toast.LENGTH_LONG) {
        Handler(Looper.getMainLooper()).post {
            runCatching { Toast.makeText(context, message, duration).show() }
        }
    }

    internal fun isValidApkFile(file: File): Boolean {
        if (!file.exists() || file.length() < 4L) return false
        return runCatching {
            FileInputStream(file).use { input ->
                val header = ByteArray(2)
                input.read(header) == 2 &&
                    header[0] == 0x50.toByte() &&
                    header[1] == 0x4B.toByte()
            }
        }.getOrDefault(false)
    }

    fun downloadWithDownloadManager(
        apkUrl: String,
        onComplete: (File) -> Unit,
        onError: (String) -> Unit
    ) {
        try {
            val updatesDir = File(context.getExternalFilesDir(null), "updates").apply { mkdirs() }
            val outFile = File(updatesDir, "fluxhub-release.apk")
            if (outFile.exists()) outFile.delete()

            val dm = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val req = DownloadManager.Request(Uri.parse(apkUrl))
                .setTitle("OmiaHub Update")
                .setDescription("Downloading fluxhub-release.apk")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalFilesDir(context, null, "updates/fluxhub-release.apk")
                .setAllowedOverMetered(true)
                .setAllowedOverRoaming(true)

            val downloadId = dm.enqueue(req)
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(ctx: Context?, intent: Intent?) {
                    val id = intent?.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) ?: -1L
                    if (id != downloadId) return
                    runCatching { context.unregisterReceiver(this) }

                    var status = -1
                    var reason = -1
                    runCatching {
                        dm.query(DownloadManager.Query().setFilterById(downloadId))?.use { cursor ->
                            if (cursor.moveToFirst()) {
                                val statusIdx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS)
                                val reasonIdx = cursor.getColumnIndex(DownloadManager.COLUMN_REASON)
                                if (statusIdx >= 0) status = cursor.getInt(statusIdx)
                                if (reasonIdx >= 0) reason = cursor.getInt(reasonIdx)
                            }
                        }
                    }

                    if (status != DownloadManager.STATUS_SUCCESSFUL) {
                        runCatching { if (outFile.exists()) outFile.delete() }
                        val msg = "APK download failed (status=$status, reason=$reason)."
                        showToast(msg)
                        onError(msg)
                        return
                    }

                    if (!isValidApkFile(outFile)) {
                        runCatching { if (outFile.exists()) outFile.delete() }
                        val msg = "Downloaded file is not a valid APK (possible error page or 404)."
                        showToast(msg)
                        onError(msg)
                        return
                    }

                    onComplete(outFile)
                }
            }
            ContextCompat.registerReceiver(
                context,
                receiver,
                IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                ContextCompat.RECEIVER_EXPORTED
            )
        } catch (e: Exception) {
            val msg = e.message ?: "DownloadManager failed"
            showToast(msg)
            onError(msg)
        }
    }

    suspend fun downloadApk(
        apkUrl: String,
        onProgress: (Float) -> Unit
    ): Result<File> = withContext(Dispatchers.IO) {
        if (!apkUrl.startsWith("https://", ignoreCase = true)) {
            return@withContext Result.failure(IllegalArgumentException("HTTPS required for APK downloads."))
        }
        runCatching {
            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val outFile = File(updatesDir, "fluxhub-release.apk")
            if (outFile.exists()) outFile.delete()

            var currentUrl = apkUrl
            var activeConn: HttpsURLConnection? = null
            try {
                var redirects = 0
                while (true) {
                    if (!currentUrl.startsWith("https://", ignoreCase = true)) {
                        val msg = "HTTPS required for APK download."
                        showToast(msg)
                        throw IllegalStateException(msg)
                    }
                    activeConn?.disconnect()
                    val connection = (URL(currentUrl).openConnection() as HttpsURLConnection).apply {
                        connectTimeout = 15_000
                        readTimeout = 30_000
                        instanceFollowRedirects = false
                        setRequestProperty("User-Agent", "FluxHub-Android/${BuildConfig.VERSION_NAME}")
                    }
                    activeConn = connection

                    val code = connection.responseCode
                    if (code in listOf(
                            HttpURLConnection.HTTP_MOVED_PERM,
                            HttpURLConnection.HTTP_MOVED_TEMP,
                            HttpURLConnection.HTTP_SEE_OTHER,
                            307,
                            308
                        )
                    ) {
                        val location = connection.getHeaderField("Location")
                        if (location.isNullOrBlank() || redirects >= 5) {
                            val msg = "APK download redirect failed (HTTP $code)."
                            showToast(msg)
                            throw IllegalStateException(msg)
                        }
                        currentUrl = URL(URL(currentUrl), location).toString()
                        redirects++
                        continue
                    }

                    if (code !in 200..299) {
                        val msg = "APK download failed (HTTP $code)."
                        showToast(msg)
                        throw IllegalStateException(msg)
                    }
                    break
                }

                val conn = activeConn ?: throw IllegalStateException("APK download connection failed.")
                val totalBytes = conn.contentLengthLong
                conn.inputStream.use { input ->
                    FileOutputStream(outFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        var downloaded = 0L
                        while (true) {
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloaded += read
                            if (totalBytes > 0) {
                                onProgress((downloaded.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f))
                            }
                        }
                    }
                }
            } finally {
                activeConn?.disconnect()
            }

            if (!isValidApkFile(outFile)) {
                runCatching { outFile.delete() }
                val msg = "Downloaded file is not a valid APK (possible error page or 404)."
                showToast(msg)
                throw IllegalStateException(msg)
            }

            onProgress(1f)
            outFile
        }
    }

    fun promptInstallApk(apkFile: File): Boolean {
        if (!isValidApkFile(apkFile)) {
            runCatching { if (apkFile.exists()) apkFile.delete() }
            showToast("Downloaded file is not a valid APK (possible error page or 404).")
            return false
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            showToast("Allow OmiaHub to install unknown apps, then tap Update again")
            val permIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return runCatching {
                context.startActivity(permIntent)
                false
            }.getOrElse {
                showToast("Open Fire TV Settings to allow OmiaHub to install unknown apps, then tap Update again.")
                false
            }
        }

        return runCatching {
            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                apkFile
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(installIntent)
            true
        }.getOrElse { err ->
            showToast("Unable to launch installer: ${err.message ?: "unknown error"}")
            false
        }
    }

    companion object {
        const val DEFAULT_REPO_SLUG = "pksankeerth/fluxhub"
        const val LATEST_RELEASE_API = "https://api.github.com/repos/$DEFAULT_REPO_SLUG/releases/latest"
        const val VERSION_JSON_URL = "https://hub.omiahub.com/version.json"
        const val FALLBACK_VERSION_JSON_URL = "https://fluxhub-tv.web.app/version.json"
        const val DEFAULT_APK_URL = "https://github.com/$DEFAULT_REPO_SLUG/releases/latest/download/fluxhub-release.apk"
    }
}

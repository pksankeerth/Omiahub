package com.fluxhub.app.update

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.Toast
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
 * Checks GitHub Releases (/releases/latest) for newer versions of FluxHub,
 * downloads FluxHub-latest.apk securely over HTTPS, and launches the Android system installer.
 */
class AppUpdateManager(private val context: Context) {

    fun parseSemverParts(versionString: String): List<Int> {
        val cleaned = versionString.trim()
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

    suspend fun checkLatestGitHubRelease(repoSlug: String): Result<AppReleaseInfo> = withContext(Dispatchers.IO) {
        val cleanSlug = repoSlug.trim().removePrefix("https://github.com/").trim('/')
        if (!cleanSlug.contains("/")) {
            return@withContext Result.failure(IllegalArgumentException("Enter repository as owner/repo (e.g. username/FluxHub-Android)"))
        }

        runCatching {
            val apiUrl = URL("https://api.github.com/repos/$cleanSlug/releases/latest")
            val conn = (apiUrl.openConnection() as HttpsURLConnection).apply {
                connectTimeout = 10_000
                readTimeout = 10_000
                requestMethod = "GET"
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", "FluxHub-Android/${BuildConfig.VERSION_NAME}")
            }
            val code = conn.responseCode
            if (code != 200) {
                conn.disconnect()
                throw IllegalStateException("GitHub Releases returned HTTP $code. Ensure a public release is published.")
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()

            val json = JSONObject(body)
            val tagName = json.optString("tag_name", BuildConfig.VERSION_NAME)
            val releaseBody = json.optString("body", "Latest build of FluxHub.")
            val htmlUrl = json.optString("html_url", "https://github.com/$cleanSlug/releases/latest")

            var apkUrl = "https://github.com/$cleanSlug/releases/latest/download/FluxHub-latest.apk"
            val assets = json.optJSONArray("assets")
            if (assets != null) {
                for (i in 0 until assets.length()) {
                    val asset = assets.getJSONObject(i)
                    val name = asset.optString("name", "")
                    if (name.endsWith(".apk", ignoreCase = true)) {
                        apkUrl = asset.optString("browser_download_url", apkUrl)
                        break
                    }
                }
            }

            AppReleaseInfo(
                latestVersion = tagName.removePrefix("v"),
                releaseNotes = releaseBody,
                apkDownloadUrl = apkUrl,
                htmlReleaseUrl = htmlUrl,
                isUpdateAvailable = isNewerVersion(tagName, BuildConfig.VERSION_NAME)
            )
        }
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
}

package com.fluxhub.app.setup

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.net.URLDecoder
import java.security.SecureRandom

/**
 * Local LAN Bubble Sync & Ephemeral Browser QR Backup/Restore Server.
 * - TCP Port 47833: Bubble Sync (/status, /pull, /push) + Ephemeral Backup QR (/backup, /backup/download, /backup/upload)
 * - UDP Port 47834: Wi-Fi LAN peer discovery beacon
 */
object LanBubbleSyncServer {
    const val SYNC_PORT = 47833
    const val DISCOVERY_PORT = 47834

    private var tcpSocket: ServerSocket? = null
    private var udpSocket: DatagramSocket? = null
    private var scope: CoroutineScope? = null
    private var tcpJob: Job? = null
    private var udpJob: Job? = null

    @Volatile var deviceName: String = "OmiaHub TV"
    @Volatile var pairingCode: String = generateSixDigitCode()
    @Volatile var bubblePayloadJson: String = "{}"
    @Volatile var lanIp: String = "127.0.0.1"
        private set
    @Volatile var boundPort: Int = SYNC_PORT
        private set
    @Volatile var isRunning: Boolean = false
        private set

    // Ephemeral one-time token for Browser QR Backup/Restore
    @Volatile private var backupToken: String = generateOneTimeToken()
    @Volatile private var backupJsonPayload: String = "{}"

    private var onSyncPayloadReceived: ((String) -> Unit)? = null
    private var onBackupUploaded: ((String) -> Unit)? = null

    private fun generateSixDigitCode(): String =
        (100_000 + SecureRandom().nextInt(900_000)).toString()

    private fun generateOneTimeToken(): String {
        val bytes = ByteArray(12)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    fun start(
        name: String,
        initialPayloadJson: String,
        enableDiscovery: Boolean,
        onSyncReceived: (String) -> Unit,
        onBackupReceived: (String) -> Unit
    ): Result<JSONObject> = runCatching {
        stop()
        deviceName = name.ifBlank { "OmiaHub TV" }
        bubblePayloadJson = initialPayloadJson.ifBlank { "{}" }
        pairingCode = generateSixDigitCode()
        onSyncPayloadReceived = onSyncReceived
        onBackupUploaded = onBackupReceived

        val lanAddr = findLanIpv4Address() ?: InetAddress.getLocalHost()
        lanIp = lanAddr.hostAddress ?: "127.0.0.1"

        val socket = runCatching { ServerSocket(SYNC_PORT, 12, InetAddress.getByName("0.0.0.0")) }
            .getOrElse { ServerSocket(0, 12, InetAddress.getByName("0.0.0.0")) }
        tcpSocket = socket
        boundPort = socket.localPort
        isRunning = true

        val newScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        scope = newScope

        tcpJob = newScope.launch {
            while (isActive && !socket.isClosed) {
                val client = runCatching { socket.accept() }.getOrNull() ?: break
                launch { handleTcpClient(client) }
            }
        }

        if (enableDiscovery) {
            startUdpDiscovery(newScope)
        }

        buildStatusJson()
    }

    fun startBackupQr(
        backupJson: String,
        onBackupReceived: (String) -> Unit
    ): Result<JSONObject> = runCatching {
        backupJsonPayload = backupJson.ifBlank { "{}" }
        backupToken = generateOneTimeToken()
        onBackupUploaded = onBackupReceived

        if (!isRunning || tcpSocket == null || tcpSocket?.isClosed == true) {
            start(
                name = deviceName,
                initialPayloadJson = bubblePayloadJson,
                enableDiscovery = false,
                onSyncReceived = onSyncPayloadReceived ?: {},
                onBackupReceived = onBackupReceived
            ).getOrThrow()
        }

        JSONObject().apply {
            put("url", "http://$lanIp:$boundPort/backup?token=$backupToken")
            put("token", backupToken)
            put("lanIp", lanIp)
            put("port", boundPort)
        }
    }

    fun stop() {
        isRunning = false
        runCatching { tcpSocket?.close() }
        runCatching { udpSocket?.close() }
        tcpSocket = null
        udpSocket = null
        tcpJob?.cancel()
        udpJob?.cancel()
        scope?.cancel()
        scope = null
    }

    fun buildStatusJson(): JSONObject = JSONObject().apply {
        put("running", isRunning)
        put("deviceName", deviceName)
        put("lanIp", lanIp)
        put("port", boundPort)
        put("discoveryPort", DISCOVERY_PORT)
        put("code", pairingCode)
        put("deepLink", "omiahub://bubble?host=$lanIp:$boundPort&code=$pairingCode")
    }

    fun discoverPeers(): String {
        val results = JSONArray()
        val seen = HashSet<String>()
        runCatching {
            DatagramSocket().use { sock ->
                sock.broadcast = true
                sock.soTimeout = 1100
                val query = "OMIAHUB_DISCOVER".toByteArray(Charsets.UTF_8)
                val packet = DatagramPacket(
                    query,
                    query.size,
                    InetAddress.getByName("255.255.255.255"),
                    DISCOVERY_PORT
                )
                sock.send(packet)
                val buf = ByteArray(2048)
                val deadline = System.currentTimeMillis() + 1100
                while (System.currentTimeMillis() < deadline) {
                    val resp = DatagramPacket(buf, buf.size)
                    val ok = runCatching { sock.receive(resp); true }.getOrDefault(false)
                    if (!ok) break
                    val text = String(resp.data, 0, resp.length, Charsets.UTF_8).trim()
                    val obj = runCatching { JSONObject(text) }.getOrNull() ?: continue
                    val ip = resp.address?.hostAddress ?: obj.optString("lanIp")
                    if (ip.isNotBlank() && ip != lanIp && seen.add(ip)) {
                        obj.put("lanIp", ip)
                        results.put(obj)
                    }
                }
            }
        }
        return results.toString()
    }

    fun pushToHost(hostPort: String, code: String, payloadJson: String): Result<String> = runCatching {
        val cleanHost = hostPort.trim().removePrefix("http://").removePrefix("https://").trimEnd('/')
        val targetUrl = if (cleanHost.contains(":")) {
            "http://$cleanHost/push?code=$code"
        } else {
            "http://$cleanHost:$SYNC_PORT/push?code=$code"
        }
        val conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 5000
            readTimeout = 8000
            doOutput = true
            setRequestProperty("Content-Type", "application/json; charset=utf-8")
        }
        conn.outputStream.use { it.write(payloadJson.toByteArray(Charsets.UTF_8)) }
        val status = conn.responseCode
        val body = (if (status in 200..299) conn.inputStream else conn.errorStream)
            ?.bufferedReader()?.readText().orEmpty()
        if (status !in 200..299) {
            error("HTTP $status: $body")
        }
        body
    }

    private fun startUdpDiscovery(targetScope: CoroutineScope) {
        udpJob = targetScope.launch {
            val sock = runCatching { DatagramSocket(DISCOVERY_PORT) }.getOrNull() ?: return@launch
            udpSocket = sock
            val buf = ByteArray(1024)
            while (isActive && !sock.isClosed) {
                val pkt = DatagramPacket(buf, buf.size)
                val ok = runCatching { sock.receive(pkt); true }.getOrDefault(false)
                if (!ok) break
                val msg = String(pkt.data, 0, pkt.length, Charsets.UTF_8).trim()
                if (msg == "OMIAHUB_DISCOVER") {
                    val reply = buildStatusJson().toString().toByteArray(Charsets.UTF_8)
                    val resp = DatagramPacket(reply, reply.size, pkt.address, pkt.port)
                    runCatching { sock.send(resp) }
                }
            }
        }
    }

    private fun handleTcpClient(client: Socket) {
        client.use { sock ->
            sock.soTimeout = 10_000
            val input = BufferedInputStream(sock.getInputStream())
            val headerBytes = ByteArrayOutputStream()
            var prev = 0
            var cur: Int
            var count = 0
            while (input.read().also { cur = it } != -1) {
                headerBytes.write(cur)
                if ((prev == '\r'.code && cur == '\n'.code) || cur == '\n'.code) {
                    if (headerBytes.toString("UTF-8").endsWith("\r\n\r\n")) break
                }
                prev = cur
                count++
                if (count > 32_768) break
            }

            val headerText = headerBytes.toString("UTF-8")
            val requestLine = headerText.lineSequence().firstOrNull().orEmpty()
            val parts = requestLine.split(" ")
            val method = parts.getOrNull(0).orEmpty()
            val pathAndQuery = parts.getOrNull(1).orEmpty()
            val path = pathAndQuery.substringBefore("?")
            val query = pathAndQuery.substringAfter("?", "")

            if (method == "OPTIONS") {
                writeHttpResponse(sock, 204, "text/plain", "")
                return
            }

            if (method == "GET" && path == "/status") {
                writeHttpResponse(sock, 200, "application/json; charset=utf-8", buildStatusJson().toString())
                return
            }

            if (path == "/pull" && method == "GET") {
                val code = parseQueryParam(query, "code")
                if (code != pairingCode) {
                    writeHttpResponse(sock, 403, "application/json", """{"error":"Invalid pairing code"}""")
                    return
                }
                writeHttpResponse(sock, 200, "application/json; charset=utf-8", bubblePayloadJson)
                return
            }

            if (path == "/push" && method == "POST") {
                val code = parseQueryParam(query, "code")
                if (code != pairingCode) {
                    writeHttpResponse(sock, 403, "application/json", """{"error":"Invalid pairing code"}""")
                    return
                }
                val body = readRequestBody(input, headerText)
                if (body.isNotBlank()) {
                    bubblePayloadJson = body
                    onSyncPayloadReceived?.invoke(body)
                }
                writeHttpResponse(sock, 200, "application/json", """{"ok":true}""")
                return
            }

            if (path.startsWith("/backup")) {
                val token = parseQueryParam(query, "token")
                if (token != backupToken || token.isBlank()) {
                    writeHttpResponse(sock, 403, "text/html; charset=utf-8", "<h3>Invalid or expired backup token.</h3>")
                    return
                }
                if (method == "GET" && path == "/backup") {
                    writeHttpResponse(sock, 200, "text/html; charset=utf-8", backupBrowserHtml(token))
                    return
                }
                if (method == "GET" && path == "/backup/download") {
                    writeHttpResponse(
                        sock,
                        200,
                        "application/json; charset=utf-8",
                        backupJsonPayload,
                        extraHeaders = "Content-Disposition: attachment; filename=\"omiahub_backup.json\"\r\n"
                    )
                    return
                }
                if (method == "POST" && path == "/backup/upload") {
                    val body = readRequestBody(input, headerText)
                    if (body.isNotBlank()) {
                        onBackupUploaded?.invoke(body)
                    }
                    writeHttpResponse(sock, 200, "application/json", """{"ok":true}""")
                    return
                }
            }

            writeHttpResponse(sock, 404, "text/plain", "Not Found")
        }
    }

    private fun readRequestBody(input: BufferedInputStream, headerText: String): String {
        val contentLength = headerText.lineSequence()
            .firstOrNull { it.startsWith("Content-Length:", ignoreCase = true) }
            ?.substringAfter(":")
            ?.trim()
            ?.toIntOrNull()
            ?.coerceIn(0, 2_097_152) ?: 0
        if (contentLength == 0) return ""
        val buf = ByteArray(contentLength)
        var readTotal = 0
        while (readTotal < contentLength) {
            val r = input.read(buf, readTotal, contentLength - readTotal)
            if (r == -1) break
            readTotal += r
        }
        return String(buf, 0, readTotal, Charsets.UTF_8)
    }

    private fun parseQueryParam(query: String, key: String): String {
        if (query.isBlank()) return ""
        return query.split("&").mapNotNull { pair ->
            val idx = pair.indexOf('=')
            if (idx <= 0) null
            else URLDecoder.decode(pair.substring(0, idx), "UTF-8") to
                URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
        }.firstOrNull { it.first == key }?.second.orEmpty()
    }

    private fun writeHttpResponse(
        sock: Socket,
        status: Int,
        contentType: String,
        body: String,
        extraHeaders: String = ""
    ) {
        val statusText = when (status) {
            200 -> "OK"
            204 -> "No Content"
            403 -> "Forbidden"
            else -> "Not Found"
        }
        val bodyBytes = body.toByteArray(Charsets.UTF_8)
        val headers = buildString {
            append("HTTP/1.1 $status $statusText\r\n")
            append("Content-Type: $contentType\r\n")
            append("Content-Length: ${bodyBytes.size}\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: Content-Type\r\n")
            append(extraHeaders)
            append("Connection: close\r\n\r\n")
        }
        val out = sock.getOutputStream()
        out.write(headers.toByteArray(Charsets.UTF_8))
        out.write(bodyBytes)
        out.flush()
    }

    private fun findLanIpv4Address(): InetAddress? {
        return runCatching {
            NetworkInterface.getNetworkInterfaces().toList()
                .filter { it.isUp && !it.isLoopback }
                .flatMap { it.inetAddresses.toList() }
                .firstOrNull { it is Inet4Address && !it.isLoopbackAddress && it.isSiteLocalAddress }
        }.getOrNull()
    }

    private fun backupBrowserHtml(token: String): String = """
        <!doctype html>
        <html lang="en">
        <head>
          <meta charset="utf-8"/>
          <meta name="viewport" content="width=device-width,initial-scale=1"/>
          <title>OmiaHub · Browser QR Backup & Restore</title>
          <style>
            body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#070B14; color:#F8FAFC; padding:24px; }
            .card { max-width:520px; margin:0 auto; background:rgba(15,23,42,.92); border:1px solid rgba(0,212,255,.35); border-radius:20px; padding:24px; }
            h1 { margin:0 0 8px; font-size:20px; color:#00D4FF; }
            p { color:#94A3B8; font-size:13px; line-height:1.5; }
            .btn { display:inline-block; margin-top:12px; padding:12px 18px; border-radius:12px; font-weight:700; font-size:14px; text-decoration:none; border:none; cursor:pointer; }
            .primary { background:#00D4FF; color:#06121E; }
            .secondary { background:rgba(255,255,255,.08); color:#F8FAFC; border:1px solid rgba(255,255,255,.15); }
            input[type=file] { margin-top:14px; display:block; color:#CBD5E1; font-size:13px; }
            #status { margin-top:12px; font-size:13px; color:#38E8FF; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>OmiaHub · Wi-Fi Backup & Restore</h1>
            <p>Download the current TV backup JSON to your device, or upload a saved <code>.json</code> backup directly to your TV.</p>
            <a class="btn primary" href="/backup/download?token=$token">Download Backup (.json)</a>
            <hr style="border-color:rgba(255,255,255,.1);margin:20px 0;"/>
            <p><strong>Restore to TV:</strong> Choose a backup <code>.json</code> file below to send it to OmiaHub.</p>
            <input id="fileInput" type="file" accept=".json,application/json"/>
            <button class="btn secondary" onclick="uploadBackup()">Upload & Send to TV</button>
            <div id="status"></div>
          </div>
          <script>
            async function uploadBackup() {
              const f = document.getElementById('fileInput').files[0];
              const st = document.getElementById('status');
              if (!f) { st.textContent = 'Please select a .json backup file first.'; return; }
              const text = await f.text();
              const res = await fetch('/backup/upload?token=$token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: text
              });
              st.textContent = res.ok ? 'Backup sent to TV! Check your TV screen to preview and apply.' : 'Upload failed.';
            }
          </script>
        </body>
        </html>
    """.trimIndent()
}

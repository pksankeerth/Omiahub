# FluxHub (`com.fluxhub.app`) Wave Engineering & Release Policy

1. **One Wave = One Focused Scope:**
   - Implement features and fixes strictly in isolated waves.
   - Never alter or regress previously verified modules outside the active wave's scope.
   - Always inspect target files from disk before editing.

2. **Mandatory Incremental Versioning (Every Wave):**
   - Every wave MUST increment `versionCode` by `+1` and bump `versionName` (`MAJOR.MINOR.PATCH`) cleanly in `app/build.gradle.kts`.
   - `SettingsAboutPane.kt` reads `BuildConfig.VERSION_NAME` and `BuildConfig.VERSION_CODE` directly so the About screen and OTA updater stay synchronized automatically.

3. **Verify Before Tagging & Pushing:**
   - Run `.\gradlew.bat testDebugUnitTest assembleDebug --stacktrace` in `D:\FluxHub\FluxHub\` and confirm `BUILD SUCCESSFUL` with zero test or compilation errors.
   - Deploy to the Fire TV Stick (`adb connect 192.168.88.4:5555` -> `adb -s 192.168.88.4:5555 install -r app/build/outputs/apk/debug/app-debug.apk`), launch `com.fluxhub.app/.MainActivity`, and verify zero startup crashes via `adb -s 192.168.88.4:5555 logcat -d -s AndroidRuntime:E`.
   - Only commit and tag the wave (e.g., `wave-1-vX.Y.Z`) once unit tests, APK build, and Fire TV verification pass.

4. **Security & Fire TV Stability:**
   - Never hardcode or log user API tokens, Debrid keys, Firebase credentials, or stream URLs.
   - Keep all user secrets encrypted in `CredentialVault` (Android Keystore AES-GCM) and Jetpack Preferences DataStore (`context.filesDir/datastore`).
   - Bound Coil image decoding sizes (`Size(360, 540)` for 2:3 posters, `Size(1280, 720)` for hero backdrops) to prevent OOM crashes on 1.5GB–2GB Fire TV sticks.

5. **Global Fire TV D-Pad, On-Demand Keyboard, Visible Scrollbar & Sticky Modal Footer (Web + WebView):**
   - **Sequential Cursor Movement Only:** D-pad Up / Down / Left / Right must move cleanly one adjacent visual control at a time (row/column-aware, never skipping intermediate rows or jumping across sections) with zero conflicting positive `tabIndex` values.
   - **On-Demand Keyboard ONLY on Explicit OK / Enter:** All `<input>`, `<textarea>`, and search boxes stay `readOnly` (`inputmode="none"`, `data-tv-editing="false"`) when navigated over via D-pad arrows so focus never traps arrows or auto-opens the keyboard. Only pressing **OK / Select / Enter** (`Enter`, `keyCode 23` / `13`) or pointer tap removes `readOnly`, moves caret to end, and invokes `window.AndroidBridge?.showKeyboard?.()`. **Back / Escape / Done** re-enables `readOnly`, calls `window.AndroidBridge?.hideKeyboard?.()`, and keeps focus cleanly on that input.
   - **Global Visible Scrollbar:** Main screens, vertical lists, and modal bodies must use `overflow-y: auto` with `overscroll-behavior: contain`, display a clearly visible thin `#00D4FF` cyan scrollbar (`scrollbar-width: thin`), and call `scrollIntoView({ block: 'nearest', behavior: 'instant' })` on D-pad focus changes.
   - **Uniform Focus & Contrast:** Keep *selected* state subtle (muted cyan border/tint, light cyan text, no glow) and strictly distinct from *D-pad focused* state (solid `#00D4FF` fill with bright glow strictly on `:focus` / `:focus-visible`). Every solid `#00D4FF` slanted pill must use dark `#06121E` text and icons (never white text on cyan).
   - **Sticky Modal Header & Footer:** Scrollable modals (such as `Edit Main Profile`) must use `flex flex-col max-h-[90vh] overflow-hidden` with a sticky header, `flex-1 overflow-y-auto` scrollable body (visible cyan scrollbar), and sticky footer keeping `Cancel` and primary `Save` pills always visible without scrolling.
   - **Native Android WebView Bridge:** Keep `webView.isFocusable = true`, `webView.isFocusableInTouchMode = true`, `SOFT_INPUT_ADJUST_RESIZE`, and expose `showKeyboard()` / `hideKeyboard()` on `AndroidBridge` via `InputMethodManager` without swallowing `KEYCODE_DPAD_CENTER` / `KEYCODE_ENTER` before it reaches WebView.

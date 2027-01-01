const WELCOME_TOGGLE_KEY = 'omiahub_omai_welcome_tts_v1';
const greetedProfilesThisSession = new Set<string>();

interface TtsBridge {
  speak?: (text: string) => void;
  stopSpeaking?: () => void;
}

function getTtsBridge(): TtsBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as unknown as {
    AndroidBridge?: TtsBridge;
    FluxHubAndroid?: TtsBridge;
  };
  return win.AndroidBridge || win.FluxHubAndroid;
}

export function isOmAiWelcomeEnabled(): boolean {
  try {
    const raw = localStorage.getItem(WELCOME_TOGGLE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setOmAiWelcomeEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(WELCOME_TOGGLE_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
}

export function stopOmAiSpeaking(): void {
  try {
    const bridge = getTtsBridge();
    if (typeof bridge?.stopSpeaking === 'function') {
      bridge.stopSpeaking();
    }
  } catch {
    // ignore bridge error
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore speechSynthesis error
  }
}

export function speakOmAi(text: string): Promise<void> {
  const clean = text.trim();
  if (!clean || typeof window === 'undefined') return Promise.resolve();

  stopOmAiSpeaking();

  const bridge = getTtsBridge();
  if (typeof bridge?.speak === 'function') {
    try {
      bridge.speak(clean);
      return Promise.resolve();
    } catch {
      // fall through to Web Speech API
    }
  }

  return new Promise<void>((resolve) => {
    try {
      if (!('speechSynthesis' in window)) {
        resolve();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = 'en-US';
      utterance.rate = 1.02;
      utterance.pitch = 1.0;
      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve();
    }
  });
}

export function maybeSpeakHomeWelcome(profileId: string, profileName: string): void {
  if (!isOmAiWelcomeEnabled()) return;
  if (!profileId || greetedProfilesThisSession.has(profileId)) return;
  greetedProfilesThisSession.add(profileId);
  const safeName = profileName?.trim() || 'there';
  void speakOmAi(
    `Welcome back, ${safeName}. Say or tap OM AI anytime for hands-free discovery.`
  );
}

export function resetWelcomeSessionMemory(): void {
  greetedProfilesThisSession.clear();
}

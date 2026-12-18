import { getChatPreferences } from "@/lib/chat/preferences";

let audioContext: AudioContext | null = null;
let soundUnlocked = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;

  try {
    if (!audioContext) {
      const AudioContextClass =
        window.AudioContext ||
        (window as typeof window & {
          webkitAudioContext?: typeof AudioContext;
        }).webkitAudioContext;
      if (!AudioContextClass) return null;
      audioContext = new AudioContextClass();
    }
    return audioContext;
  } catch (error) {
    console.error("Chat audio is unavailable:", error);
    return null;
  }
}

export async function unlockChatSounds(): Promise<void> {
  const context = getAudioContext();
  if (!context) return;

  try {
    if (context.state === "suspended") await context.resume();
    soundUnlocked = context.state === "running";
  } catch (error) {
    console.error("Could not enable chat audio:", error);
    soundUnlocked = false;
  }
}

function playTone(
  frequency: number,
  startTime: number,
  duration: number,
  volume: number,
): void {
  const context = getAudioContext();
  if (!context || !soundUnlocked || context.state !== "running") return;

  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, startTime);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(volume * 0.9, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startTime);
  oscillator.stop(startTime + duration + 0.02);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
}

export function playSendSound(): void {
  if (!getChatPreferences().sendSound) return;
  const context = getAudioContext();
  if (!context || !soundUnlocked || context.state !== "running") return;
  const now = context.currentTime;
  playTone(620, now, 0.12, 0.85);
  playTone(880, now + 0.07, 0.18, 0.9);
}

export function playReceiveSound(): void {
  if (!getChatPreferences().receiveSound) return;
  const context = getAudioContext();
  if (!context || !soundUnlocked || context.state !== "running") return;
  const now = context.currentTime;
  playTone(880, now, 0.18, 0.9);
  playTone(1100, now + 0.12, 0.24, 0.9);
}

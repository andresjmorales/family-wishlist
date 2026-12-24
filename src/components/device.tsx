"use client";

import { useEffect, useState } from "react";
import { call, useFamily } from "./family";

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
}
let installPrompt: InstallPrompt | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e as InstallPrompt;
    window.dispatchEvent(new Event("fw-installable"));
  });
}

const isApple = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function toBytes(key: string): Uint8Array<ArrayBuffer> {
  const raw = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Forget this device's notifications before someone else uses it. */
export async function dropPush() {
  if (!canPush()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}

async function leave(stay: boolean) {
  await dropPush().catch(() => {});
  await call("/api/leave", { stay }).catch(() => {});
  location.href = stay ? "/" : "/welcome";
}
/** Back to "which one are you?" */
export const switchPerson = () => leave(true);
/** Out of the family, to the home page. */
export const signOut = () => leave(false);

export function ThisDevice() {
  const { say } = useFamily();
  const [info, setInfo] = useState<{ key: string; on: boolean } | null>(null);
  const [env, setEnv] = useState<{ push: boolean; apple: boolean; installed: boolean } | null>(null);
  const [installable, setInstallable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEnv({ push: canPush(), apple: isApple(), installed: isInstalled() });
    setInstallable(!!installPrompt);
    const ready = () => setInstallable(true);
    window.addEventListener("fw-installable", ready);
    call<{ key: string; on: boolean }>("/api/push").then(setInfo).catch(() => {});
    return () => window.removeEventListener("fw-installable", ready);
  }, []);

  async function turnOn() {
    setBusy(true);
    try {
      // Asked first, straight from the tap: Safari ignores it otherwise.
      if ((await Notification.requestPermission()) !== "granted") {
        say("Notifications are blocked. You can allow them in your browser or phone settings.");
        return;
      }
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(info!.key) });
      await call("/api/push", { subscription: sub.toJSON() });
      setInfo({ ...info!, on: true });
    } catch (e) {
      say((e as { status?: number }).status ? (e as Error).message : "Your browser wouldn't turn on notifications. Try again, or try another browser.");
    } finally {
      setBusy(false);
    }
  }
  async function turnOff() {
    setBusy(true);
    try {
      await call("/api/push", { subscription: null });
      setInfo({ ...info!, on: false });
      await dropPush().catch(() => {});
    } catch (e) {
      say((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const needsHomeScreen = env?.apple && !env.installed;
  return (
    <section id="device" className="card stack">
      <h2>On this device</h2>
      {needsHomeScreen ? (
        <p>To use this like an app and get notifications, tap <b>Share</b>, then <b>Add to Home Screen</b>. Open it from there and come back to this page.</p>
      ) : installable && !env?.installed && (
        <div className="spread">
          <p className="grow">Put it on your home screen and open it like any other app.</p>
          <button className="btn" onClick={async () => { await installPrompt?.prompt(); installPrompt = null; setInstallable(false); }}>Install the app</button>
        </div>
      )}
      {env && !env.push && !needsHomeScreen && <p className="muted">This browser can&apos;t show notifications.</p>}
      {env?.push && !needsHomeScreen && info && (
        <div className="spread">
          <p className="grow">{info.on ? "Notifications are on." : "Get a notification for messages, joint gifts and the store."} <span className="muted">They never name the gift, in case someone sees your screen.</span></p>
          <button className={`btn${info.on ? "" : " primary"}`} disabled={busy} onClick={info.on ? turnOff : turnOn}>{info.on ? "Turn off" : "Turn on notifications"}</button>
        </div>
      )}
    </section>
  );
}

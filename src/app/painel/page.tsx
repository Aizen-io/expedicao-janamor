"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  BellRing,
  Box,
  Clock3,
  Lock,
  Maximize2,
  PackageCheck,
  PackagePlus,
  StickyNote,
  UserRound,
  Volume2,
  VolumeX,
} from "lucide-react";
import { DueIndicator } from "@/components/due-indicator";
import { AlertFeed } from "@/components/alert-feed";
import { AuthGate } from "@/components/auth-gate";
import { LanguageToggle } from "@/components/language-toggle";
import { ScreenUnlockModal } from "@/components/screen-unlock-modal";
import { StatusPill } from "@/components/status-pill";
import { useNow } from "@/hooks/use-now";
import { useAlerts } from "@/hooks/use-alerts";
import { useRequests } from "@/hooks/use-requests";
import { formatDateTime, labelFor } from "@/lib/i18n";
import { defaultStoreScreenSettings, type StoreScreenPublicSettings } from "@/lib/screen-settings";
import { supabase } from "@/lib/supabase/client";
import { formatSaoPauloClockDate, formatSaoPauloClockTime } from "@/lib/timezone";
import { getUrgency } from "@/lib/urgency";
import type { Language, ShippingRequest } from "@/lib/types";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

const urgencyOrder = { overdue: 0, soon: 1, normal: 2, ready: 3, completed: 4 };

export default function StoreScreenPage() {
  return (
    <AuthGate allowedRoles={["screen", "admin", "employee"]}>
      <StoreScreenContent />
    </AuthGate>
  );
}

function StoreScreenContent() {
  const router = useRouter();
  const { profile } = useAuth();
  const { language, t } = useLanguage();
  const now = useNow(15_000);
  const { requests, loading } = useRequests({ activeOnly: true });
  const { alerts } = useAlerts("screen");
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [screenSettings, setScreenSettings] = useState<StoreScreenPublicSettings>(defaultStoreScreenSettings);
  const [newRequest, setNewRequest] = useState<ShippingRequest | null>(null);
  const [removedRequest, setRemovedRequest] = useState<ShippingRequest | null>(null);
  const [acknowledgedAttentionIds, setAcknowledgedAttentionIds] = useState<string[]>([]);
  const [highlightedRequestId, setHighlightedRequestId] = useState<string | null>(null);
  const previousRequests = useRef<Map<string, ShippingRequest> | null>(null);
  const newRequestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const removedRequestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alarmInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  const previousAttentionIds = useRef<Set<string>>(new Set());

  // Trap browser Back / touchscreen swipe-back and open the Passcode Unlock Modal instead.
  useEffect(() => {
    window.history.pushState({ kioskLock: true }, "", window.location.href);
    const onPopState = () => {
      window.history.pushState({ kioskLock: true }, "", window.location.href);
      setUnlockOpen(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadScreenSettings() {
      try {
        const response = await fetch("/api/screen/settings", { cache: "no-store" });
        if (!response.ok || !active) return;
        const data = (await response.json()) as StoreScreenPublicSettings;
        if (active) setScreenSettings(data);
      } catch {
        // Keep current defaults when offline.
      }
    }
    void loadScreenSettings();
    const interval = window.setInterval(() => void loadScreenSettings(), 60_000);
    const onFocus = () => void loadScreenSettings();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const ordered = useMemo(
    () => [...requests].sort((a, b) => {
      const urgencyDifference = urgencyOrder[getUrgency(a.delivery_at, a.status, now, screenSettings.warningMinutes)]
        - urgencyOrder[getUrgency(b.delivery_at, b.status, now, screenSettings.warningMinutes)];
      return urgencyDifference || new Date(a.delivery_at).getTime() - new Date(b.delivery_at).getTime();
    }),
    [now, requests, screenSettings.warningMinutes],
  );
  const attentionIds = [
    ...ordered
      .filter((item) => ["soon", "overdue"].includes(getUrgency(item.delivery_at, item.status, now, screenSettings.warningMinutes)))
      .map((item) => `request:${item.id}`),
    ...alerts
      .filter((alert) => alert.severity === "critical")
      .map((alert) => `alert:${alert.id}`),
  ];
  const attentionSignature = attentionIds.join("|");
  const attentionCount = attentionIds.length;
  const hasUnacknowledgedAttention = attentionIds.some((id) => !acknowledgedAttentionIds.includes(id));

  useEffect(() => {
    const currentIds = new Set(attentionSignature ? attentionSignature.split("|") : []);
    const hasNewAttention = [...currentIds].some((id) => !previousAttentionIds.current.has(id));
    if (soundEnabled && hasNewAttention) playAlert();
    previousAttentionIds.current = currentIds;
  }, [attentionSignature, soundEnabled]);

  useEffect(() => {
    if (alarmInterval.current) {
      clearInterval(alarmInterval.current);
      alarmInterval.current = null;
    }

    if (soundEnabled && hasUnacknowledgedAttention) {
      alarmInterval.current = setInterval(() => playAlert(0.16), 3000);
    }

    return () => {
      if (alarmInterval.current) clearInterval(alarmInterval.current);
    };
  }, [hasUnacknowledgedAttention, soundEnabled]);

  useEffect(() => {
    if (loading) return;

    const currentRequests = new Map(requests.map((request) => [request.id, request]));
    if (previousRequests.current === null) {
      previousRequests.current = currentRequests;
      return;
    }

    const arrivingRequest = requests.find((request) => !previousRequests.current?.has(request.id));
    const removedRequestItem = [...previousRequests.current.values()]
      .find((request) => !currentRequests.has(request.id));
    previousRequests.current = currentRequests;

    if (removedRequestItem) {
      if (removedRequestTimer.current) clearTimeout(removedRequestTimer.current);
      setRemovedRequest(removedRequestItem);
      removedRequestTimer.current = setTimeout(() => {
        setRemovedRequest(null);
        removedRequestTimer.current = null;
      }, 4000);
    }

    if (!arrivingRequest) return;

    if (newRequestTimer.current) clearTimeout(newRequestTimer.current);
    setNewRequest(arrivingRequest);
    setHighlightedRequestId(arrivingRequest.id);
    newRequestTimer.current = setTimeout(() => {
      setNewRequest(null);
      setHighlightedRequestId(null);
      newRequestTimer.current = null;
    }, 1800);
  }, [loading, requests]);

  useEffect(() => () => {
    if (newRequestTimer.current) clearTimeout(newRequestTimer.current);
    if (removedRequestTimer.current) clearTimeout(removedRequestTimer.current);
    if (alarmInterval.current) clearInterval(alarmInterval.current);
  }, []);

  function toggleSound() {
    if (soundEnabled) {
      setSoundEnabled(false);
      if (alarmInterval.current) {
        clearInterval(alarmInterval.current);
        alarmInterval.current = null;
      }
      return;
    }
    playAlert(0.16);
    setSoundEnabled(true);
  }

  function acknowledgeAlarm() {
    setAcknowledgedAttentionIds((current) => [...new Set([...current, ...attentionIds])]);
    if (alarmInterval.current) {
      clearInterval(alarmInterval.current);
      alarmInterval.current = null;
    }
  }

  function fullscreen() {
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen();
    else void document.exitFullscreen();
  }

  return (
    <main className="store-screen">
      <header className="screen-header">
        <button
          type="button"
          className="screen-brand"
          onClick={() => setUnlockOpen(true)}
          title={language === "pt" ? "Sair do painel da loja" : "Exit store screen"}
        >
          <span className="brand-mark"><PackageCheck size={24} /></span>
          <span><strong>Expedição</strong><small>JANAMOR</small></span>
          <span className="screen-mobile-count" aria-label={t("liveSubtitle")}>{requests.length}</span>
        </button>
        <div className="screen-title">
          <span className="live-dot" />
          <div>
            <h1>{screenSettings.screenTitle || t("liveTitle")}</h1>
            <p>{t("liveSubtitle")} · <strong>{requests.length}</strong></p>
          </div>
        </div>
        <div className="screen-tools">
          <button className={soundEnabled ? "screen-tool active" : "screen-tool"} type="button" onClick={toggleSound} aria-label={soundEnabled ? t("soundEnabled") : t("enableSound")}>{soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}<span>{soundEnabled ? t("soundEnabled") : t("enableSound")}</span></button>
          <LanguageToggle />
          <button className="screen-tool" type="button" onClick={fullscreen} aria-label={t("fullscreen")}><Maximize2 size={18} /><span>{t("fullscreen")}</span></button>
          <button className="screen-tool" type="button" onClick={() => setUnlockOpen(true)} aria-label={language === "pt" ? "Sair do painel" : "Exit screen"}><Lock size={17} /><span>{t("signOut")}</span></button>
          <StoreClock language={language} />
        </div>
      </header>

      <AlertFeed alerts={alerts} mode="screen" />

      {!soundEnabled && (
        <button
          type="button"
          className="sound-reminder-bar"
          onClick={toggleSound}
        >
          <VolumeX size={16} />
          <span>
            {language === "pt"
              ? "Som dos alertas desativado — toque aqui para ativar"
              : "Alert sound is muted — tap here to enable"}
          </span>
        </button>
      )}

      {attentionCount > 0 && (
        <div className={`urgent-banner${soundEnabled && hasUnacknowledgedAttention ? " ringing" : ""}`}>
          <span className="urgent-banner-icon"><BellRing size={22} /></span>
          <strong>{attentionCount}</strong>
          <span>{attentionLabel(attentionCount, language)}</span>
          {soundEnabled && hasUnacknowledgedAttention && <button type="button" onClick={acknowledgeAlarm}>{language === "pt" ? "OK, reconheço" : "OK, acknowledge"}</button>}
        </div>
      )}

      {removedRequest && (
        <div className="removed-request-toast" role="status" aria-live="polite">
          <span>{language === "pt" ? "Solicitação removida da fila" : "Request removed from queue"}</span>
          <strong>{removedRequest.reference_number} · {removedRequest.customer_name}</strong>
        </div>
      )}

      {newRequest && (
        <div className="new-request-toast" role="status" aria-live="polite">
          <span className="new-request-toast-icon"><PackagePlus size={20} /></span>
          <div><strong>{language === "pt" ? "Nova solicitação" : "New request"}</strong><span>{newRequest.reference_number} · {newRequest.customer_name}</span></div>
        </div>
      )}

      <section className="screen-grid">
        {loading
          ? [0, 1, 2, 3, 4, 5].map((i) => (
              <article className="screen-card skeleton-card" key={i} aria-hidden="true">
                <div className="skeleton-line" style={{ width: "45%", height: 14 }} />
                <div className="skeleton-line" style={{ width: "75%", height: 26, marginTop: 16 }} />
                <div className="skeleton-line" style={{ width: "60%", height: 16, marginTop: 14 }} />
                <div className="skeleton-line" style={{ width: "100%", height: 48, marginTop: 24 }} />
              </article>
            ))
          : ordered.map((request) => (
              <ScreenCard
                request={request}
                now={now}
                isNew={highlightedRequestId === request.id}
                warningMinutes={screenSettings.warningMinutes}
                showNotes={screenSettings.showNotes}
                key={request.id}
              />
            ))}
      </section>

      {!loading && ordered.length === 0 && <div className="screen-empty"><span className="screen-empty-icon"><PackageCheck size={30} /></span><h2>{t("emptyRequests")}</h2><p>{language === "pt" ? "A fila está limpa. Novos pedidos aparecerão automaticamente." : "The queue is clear. New orders will appear automatically."}</p></div>}

      <footer className="screen-footer">
        <span><span className="live-dot" />{t("updatedNow")}</span>
        <span>
          {language === "pt"
            ? `Alertas são exibidos ${screenSettings.warningMinutes} minutos antes do prazo`
            : `Alerts appear ${screenSettings.warningMinutes} minutes before the deadline`}
        </span>
      </footer>

      <ScreenUnlockModal
        open={unlockOpen}
        onClose={() => setUnlockOpen(false)}
        onUnlocked={async () => {
          setUnlockOpen(false);
          if (profile?.role === "screen") {
            await supabase?.auth.signOut();
            router.replace("/login");
          } else if (profile?.role === "admin") {
            router.push("/administracao");
          } else {
            router.push("/funcionario");
          }
        }}
      />
    </main>
  );
}

function StoreClock({ language }: { language: Language }) {
  const now = useNow(1_000);
  const clock = formatSaoPauloClockTime(now, language);
  const date = formatSaoPauloClockDate(now, language);

  return (
    <div className="screen-clock">
      <strong>{clock}</strong>
      <small>{date}</small>
    </div>
  );
}

function ScreenCard({
  request,
  now,
  isNew,
  warningMinutes,
  showNotes,
}: {
  request: ShippingRequest;
  now: number;
  isNew: boolean;
  warningMinutes: number;
  showNotes: boolean;
}) {
  const { language, t } = useLanguage();
  const urgency = getUrgency(request.delivery_at, request.status, now, warningMinutes);

  return (
    <article className={`screen-card screen-${urgency}${isNew ? " is-new-request" : ""}`}>
      <div className="screen-card-accent" />
      <div className="screen-card-head">
        <div><small>{t("reference")}</small><strong>{request.reference_number}</strong></div>
        <StatusPill status={request.status} />
      </div>
      <h2>{request.customer_name}</h2>
      <div className="screen-card-tags">
        <span className={`type-tag type-${request.delivery_type}`}><Box size={15} />{labelFor(language, request.delivery_type)}</span>
        <span><Banknote size={15} />{labelFor(language, request.payment_method)}</span>
      </div>
      {showNotes && request.notes && (
        <div className="screen-card-note">
          <StickyNote size={15} />
          <span>{request.notes}</span>
        </div>
      )}
      <div className="screen-card-info">
        <span><UserRound size={17} /><small>{t("requester")}</small><strong>{request.requester_name}</strong></span>
        <span><Clock3 size={17} /><small>{t("requestedAt")}</small><strong>{formatDateTime(request.requested_at, language)}</strong></span>
      </div>
      <DueIndicator deliveryAt={request.delivery_at} status={request.status} now={now} warningMinutes={warningMinutes} showTime />
    </article>
  );
}

function attentionLabel(count: number, language: "pt" | "en") {
  if (language === "pt") return count === 1 ? "item precisa de atenção agora" : "itens precisam de atenção agora";
  return count === 1 ? "item needs attention now" : "items need attention now";
}

function playAlert(volume = 0.13) {
  try {
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new AudioContextClass();
    const gain = context.createGain();
    gain.gain.value = volume;
    gain.connect(context.destination);
    [0, 0.18].forEach((delay) => {
      const oscillator = context.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = 740;
      oscillator.connect(gain);
      oscillator.start(context.currentTime + delay);
      oscillator.stop(context.currentTime + delay + 0.12);
    });
    window.setTimeout(() => void context.close(), 500);
  } catch {
    // Browsers may block audio until the screen is interacted with.
  }
}

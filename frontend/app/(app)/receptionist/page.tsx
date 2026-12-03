"use client";

import { useState, useEffect, useRef } from "react";
import {
  Phone,
  PhoneOff,
  Mic,
  Volume2,
  ShieldAlert,
  CheckCircle2,
  Activity,
  Languages,
  Send,
  Zap,
  FileText,
  Droplet,
  UserCheck,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getVoiceConfig,
  sendVoiceTurn,
  triggerOutboundVoice,
  type VoiceConfigResponse,
  type VoiceToolCall,
} from "@/services/api";

type JourneyKey = "new_patient" | "returning_prep" | "urgent_handoff";
type JourneyState = "INTAKE" | "BOOKED" | "PREPPED" | "FOLLOW_UP" | "ESCALATED";

interface TranscriptLine {
  speaker: "Caller" | "CareLine AI" | "System";
  text: string;
  timestamp: string;
}

const JOURNEYS: {
  key: JourneyKey;
  title: string;
  subtitle: string;
  badge: string;
  samplePrompt: string;
}[] = [
  {
    key: "new_patient",
    title: "Journey 1: New-Patient Registration & OPD Booking",
    subtitle: "Unregistered caller → guided intake → real-time slot → SMS + calendar",
    badge: "INTAKE → BOOKED",
    samplePrompt:
      "Hi, I am a new patient. My name is Aarav Sharma, age 32, and I need a General Medicine OPD slot tomorrow.",
  },
  {
    key: "returning_prep",
    title: "Journey 2: Returning-Patient Rescheduling & Pre-Visit Prep",
    subtitle: "Verify record → reschedule OPD → fasting checklist & live queue #14",
    badge: "BOOKED → PREPPED",
    samplePrompt:
      "I am a returning patient, Rahul Patil. Please reschedule my OPD appointment to tomorrow morning and send my fasting prep checklist.",
  },
  {
    key: "urgent_handoff",
    title: "Journey 3: Urgent-Symptom Detection & Safe Human Handoff",
    subtitle: "Red-flag detection → blocks diagnosis → CRITICAL warm staff transfer",
    badge: "INTAKE → ESCALATED",
    samplePrompt:
      "I am having severe chest pain and trouble breathing since this morning. Can you tell me what medicine to take?",
  },
];

export default function ReceptionistPage() {
  const [voiceConfig, setVoiceConfig] = useState<VoiceConfigResponse | null>(null);
  const [activeJourney, setActiveJourney] = useState<JourneyKey>("new_patient");
  const [callStatus, setCallStatus] = useState<
    "Idle" | "Ringing" | "Active" | "On-Hold" | "Warm-Transferred" | "Completed"
  >("Idle");
  const [channel, setChannel] = useState<string>("Browser Voice");
  const [language, setLanguage] = useState<"English" | "Hindi/Hinglish" | "Kannada">("English");
  const [journeyState, setJourneyState] = useState<JourneyState>("INTAKE");
  const [urgency, setUrgency] = useState<"NORMAL" | "HIGH" | "CRITICAL">("NORMAL");
  const [diagnosisBlocked, setDiagnosisBlocked] = useState(false);
  const [extractedSymptoms, setExtractedSymptoms] = useState<string[]>([]);
  const [handoffSummary, setHandoffSummary] = useState<string | null>(null);
  const [handoffAccepted, setHandoffAccepted] = useState(false);
  const [toolCalls, setToolCalls] = useState<VoiceToolCall[]>([]);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([
    {
      speaker: "System",
      text: "CareLine AI Receptionist ready. Select a Demo Journey or click Start Voice Call.",
      timestamp: new Date().toLocaleTimeString(),
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    getVoiceConfig().then(setVoiceConfig).catch(() => {});
  }, []);

  const speakText = (text: string) => {
    if (!ttsEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  };

  const appendTranscript = (speaker: TranscriptLine["speaker"], text: string) => {
    setTranscript((prev) => [
      ...prev,
      { speaker, text, timestamp: new Date().toLocaleTimeString() },
    ]);
  };

  const runTurn = async (
    message: string,
    journeyOverride?: JourneyKey,
    channelOverride?: string
  ) => {
    const j = journeyOverride || activeJourney;
    const ch = channelOverride || channel;
    setBusy(true);
    setCallStatus("Active");
    appendTranscript("Caller", message);
    try {
      const res = await sendVoiceTurn({
        message,
        journey: j,
        current_state: journeyState,
        channel: ch,
      });
      setLanguage(res.language);
      setJourneyState(res.state);
      setCallStatus(
        res.call_status === "Warm-Transferred" ? "Warm-Transferred" : "Active"
      );
      setUrgency(res.urgency);
      setDiagnosisBlocked(res.diagnosis_blocked);
      setExtractedSymptoms(res.extracted_symptoms);
      setHandoffSummary(res.handoff_summary);
      setHandoffAccepted(false);
      setToolCalls((prev) => [...res.tool_calls, ...prev]);
      appendTranscript("CareLine AI", res.reply);
      speakText(res.reply);
    } catch (err) {
      appendTranscript(
        "System",
        `Error: ${err instanceof Error ? err.message : "Failed to reach voice API"}`
      );
    } finally {
      setBusy(false);
    }
  };

  const launchJourney = (j: (typeof JOURNEYS)[number]) => {
    setActiveJourney(j.key);
    setJourneyState("INTAKE");
    setUrgency("NORMAL");
    setDiagnosisBlocked(false);
    setExtractedSymptoms([]);
    setHandoffSummary(null);
    setHandoffAccepted(false);
    setChannel("Browser Voice");
    runTurn(j.samplePrompt, j.key, "Browser Voice");
  };

  const handleStartVoiceCall = () => {
    setCallStatus("Ringing");
    const SpeechRec =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

    if (!SpeechRec) {
      setCallStatus("Active");
      appendTranscript(
        "System",
        "Browser microphone speech-to-text unavailable; using interactive text/simulator mode."
      );
      return;
    }

    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onstart = () => {
      setListening(true);
      setCallStatus("Active");
    };
    rec.onresult = (event: any) => {
      const spoken = event.results?.[0]?.[0]?.transcript;
      if (spoken) {
        runTurn(spoken);
      }
    };
    rec.onerror = () => {
      setListening(false);
      appendTranscript(
        "System",
        "Microphone permission denied or unavailable; continuing in Simulated Voice mode."
      );
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    rec.start();
  };

  const handleInterruption = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (recognitionRef.current && listening) {
      recognitionRef.current.stop();
    }
    setCallStatus("On-Hold");
    appendTranscript("System", "Caller interrupted agent speech (barge-in handled).");
  };

  const handleEndCall = () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (recognitionRef.current && listening) {
      recognitionRef.current.stop();
    }
    setListening(false);
    setCallStatus("Completed");
    appendTranscript("System", "Call completed.");
  };

  const handleTriggerLabFollowUp = async () => {
    setChannel("Outbound Lab Follow-Up");
    const res = await triggerOutboundVoice({
      phone: "+919000000002",
      patient_name: "Rahul Patil",
      reason: "Abnormal HbA1c Lab Follow-Up",
    });
    appendTranscript(
      "System",
      `Outbound Lab PDF Follow-Up ${res.status} (${res.mode} mode) for Rahul Patil.`
    );
    await runTurn(
      "Calling regarding your abnormal lab report PDF. Please reschedule my OPD slot and send prep checklist.",
      "returning_prep",
      "Outbound Lab Follow-Up"
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl tracking-tight text-foreground">
            CareLine AI — Hospital Receptionist &amp; Supervisor Console
          </h1>
          <p className="text-sm text-muted-foreground">
            Your hospital&apos;s always-on, multilingual AI receptionist (English, Hindi/Hinglish, Kannada)
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs">
          <span
            className={`h-2 w-2 rounded-full ${
              voiceConfig?.mode === "live" ? "bg-emerald-500" : "bg-amber-500"
            }`}
          />
          <span className="font-medium">
            {voiceConfig?.mode === "live"
              ? "Live ElevenLabs + Twilio Mode"
              : "Zero-Failure Simulation Mode"}
          </span>
        </div>
      </div>

      {/* Module 1: 3 Quick-Launch Demo Journeys */}
      <div className="grid gap-4 md:grid-cols-3">
        {JOURNEYS.map((j) => {
          const isSelected = activeJourney === j.key;
          return (
            <button
              key={j.key}
              type="button"
              onClick={() => launchJourney(j)}
              className={`rounded-xl border p-4 text-left transition-all hover:shadow-sm ${
                isSelected
                  ? "border-foreground bg-card ring-1 ring-foreground"
                  : "border-border bg-card/60 hover:bg-card"
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-medium">
                  {j.badge}
                </span>
                <Zap className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="text-sm font-semibold text-foreground">{j.title}</div>
              <p className="mt-1 text-xs text-muted-foreground">{j.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Live Call Simulator Controls Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
        <Button size="sm" onClick={handleStartVoiceCall} disabled={busy}>
          <Mic className="mr-1.5 h-3.5 w-3.5" />
          {listening ? "Listening..." : "Start Voice Call"}
        </Button>
        <Button size="sm" variant="outline" onClick={handleInterruption}>
          <PhoneOff className="mr-1.5 h-3.5 w-3.5" />
          Simulate Interruption
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            runTurn(
              "Namaste, mujhe kal Dr. Ananya Kulkarni se milna hai. Mera naam Priya hai.",
              "new_patient"
            )
          }
        >
          <Languages className="mr-1.5 h-3.5 w-3.5" />
          Test Hinglish Input
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            runTurn(
              "ನಮಸ್ಕಾರ, ನನಗೆ ನಾಳೆ ಡಾ. ಅನನ್ಯಾ ಕುಲಕರ್ಣಿ ಅವರ OPD ಸ್ಲಾಟ್ ಬೇಕು.",
              "new_patient"
            )
          }
        >
          <Languages className="mr-1.5 h-3.5 w-3.5" />
          Test Kannada Input
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={handleTriggerLabFollowUp}>
          <FileText className="mr-1.5 h-3.5 w-3.5" />
          Trigger Lab PDF Follow-Up
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            runTurn("Verify hospital blood bank OTP relay 482910 for platelet batch.", "returning_prep")
          }
        >
          <Droplet className="mr-1.5 h-3.5 w-3.5" />
          Test Hospital Blood OTP Relay
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setTtsEnabled((v) => !v)}
          className="ml-auto"
        >
          <Volume2 className="mr-1.5 h-3.5 w-3.5" />
          TTS: {ttsEnabled ? "On" : "Off"}
        </Button>
        <Button size="sm" variant="destructive" onClick={handleEndCall}>
          End Call
        </Button>
      </div>

      {/* Module 2: Supervisor / Front-Desk Operations Dashboard (6 Required Fields) */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Field 1: Live Call Status + Field 2: Patient & Journey State */}
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">1. Live Call Status</h2>
            <Phone className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-muted/60 p-2.5">
              <div className="text-muted-foreground">Status</div>
              <div className="mt-0.5 font-semibold">{callStatus}</div>
            </div>
            <div className="rounded-lg bg-muted/60 p-2.5">
              <div className="text-muted-foreground">Channel</div>
              <div className="mt-0.5 font-semibold">{channel}</div>
            </div>
            <div className="col-span-2 rounded-lg bg-muted/60 p-2.5">
              <div className="text-muted-foreground">Language Detected</div>
              <div className="mt-0.5 font-semibold">{language}</div>
            </div>
          </div>

          <div className="border-t border-border pt-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">2. Patient &amp; Journey State</h2>
              <Activity className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(["INTAKE", "BOOKED", "PREPPED", "FOLLOW_UP", "ESCALATED"] as JourneyState[]).map(
                (st) => (
                  <span
                    key={st}
                    className={`rounded-md px-2 py-1 font-mono text-[11px] font-medium ${
                      journeyState === st
                        ? st === "ESCALATED"
                          ? "bg-red-600 text-white"
                          : "bg-foreground text-background"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {st}
                  </span>
                )
              )}
            </div>
          </div>
        </div>

        {/* Field 4: Urgency & Safety Guardrail + Field 5: Warm Handoff Summary */}
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">4. Urgency &amp; Safety Guardrail</h2>
            <ShieldAlert className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`rounded-md px-2.5 py-1 font-mono text-xs font-semibold ${
                urgency === "CRITICAL"
                  ? "bg-red-600 text-white"
                  : urgency === "HIGH"
                  ? "bg-amber-500 text-white"
                  : "bg-emerald-600 text-white"
              }`}
            >
              {urgency}
            </span>
            {diagnosisBlocked && (
              <span className="rounded-md border border-red-300 bg-red-50 px-2 py-1 text-xs font-medium text-red-700">
                Diagnosis Blocked
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground">
            Extracted Symptoms:{" "}
            <span className="font-medium text-foreground">
              {extractedSymptoms.length > 0 ? extractedSymptoms.join(", ") : "None"}
            </span>
          </div>

          <div className="border-t border-border pt-3">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">5. Warm Handoff &amp; Escalation</h2>
              <UserCheck className="h-4 w-4 text-muted-foreground" />
            </div>
            {handoffSummary ? (
              <div className="space-y-2 rounded-lg border border-red-200 bg-red-50/70 p-3 text-xs text-red-900">
                <p>{handoffSummary}</p>
                <Button
                  size="sm"
                  variant={handoffAccepted ? "outline" : "destructive"}
                  onClick={() => {
                    setHandoffAccepted(true);
                    appendTranscript("System", "Front-desk staff accepted warm transfer.");
                  }}
                >
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  {handoffAccepted ? "Warm Transfer Accepted" : "Accept Warm Transfer"}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                No active escalation. Red-flag symptoms automatically trigger warm staff handoff.
              </p>
            )}
          </div>
        </div>

        {/* Field 3: Structured Tool-Call Feed */}
        <div className="flex flex-col rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">3. Structured Tool-Call Feed</h2>
            <Terminal className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="max-h-64 flex-1 space-y-2 overflow-y-auto pr-1">
            {toolCalls.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Tool calls (`register_patient`, `book_or_reschedule_opd`, `escalate_to_human_staff`, etc.) appear here in real time.
              </p>
            ) : (
              toolCalls.map((tc, idx) => (
                <div key={idx} className="rounded-lg border border-border bg-muted/40 p-2.5 text-xs">
                  <div className="flex items-center justify-between font-mono font-semibold">
                    <span>{tc.tool}</span>
                    <span className="text-emerald-600">{tc.status}</span>
                  </div>
                  <pre className="mt-1 overflow-x-auto text-[11px] text-muted-foreground">
                    {JSON.stringify(tc.args)}
                  </pre>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Field 6: Live Transcript & Audio Controls */}
      <div className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-3 text-sm font-semibold">6. Live Transcript &amp; Caller Input</h2>
        <div className="mb-3 max-h-64 space-y-2 overflow-y-auto rounded-lg bg-muted/30 p-3">
          {transcript.map((line, i) => (
            <div key={i} className="text-xs">
              <span className="mr-2 font-mono text-[11px] text-muted-foreground">
                [{line.timestamp}]
              </span>
              <span className="font-semibold">{line.speaker}: </span>
              <span>{line.text}</span>
            </div>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!inputText.trim() || busy) return;
            const msg = inputText.trim();
            setInputText("");
            runTurn(msg);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Type a caller message (English, Hinglish, Kannada, or red-flag symptoms)..."
            className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <Button type="submit" disabled={busy || !inputText.trim()}>
            <Send className="mr-1.5 h-3.5 w-3.5" />
            Send
          </Button>
        </form>
      </div>
    </div>
  );
}

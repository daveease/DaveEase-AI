let sessionId = localStorage.getItem("daveease_session_id") || "";
const messagesEl = document.getElementById("messages");
const promptEl = document.getElementById("prompt");
const statusEl = document.getElementById("status");
const sendBtn = document.getElementById("send-btn");
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition || null;
let recognition = null;
let isRecording = false;
let voiceGenerationId = 0;

function setStatus(message) {
  statusEl.textContent = message;
}

function cancelSpeechQueue() {
  voiceGenerationId += 1;
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

function stopVoiceInput() {
  isRecording = false;
  const micBtn = document.getElementById("mic-btn");
  if (micBtn) micBtn.textContent = "🎤 Mic";
  if (recognition) {
    try { recognition.stop(); } catch (_) {}
  }
}

function speakVoiceReply(text) {
  const cleanText = (text || "").trim();
  if (!cleanText || !("speechSynthesis" in window)) return;
  cancelSpeechQueue();
  const currentGen = voiceGenerationId;
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.rate = 1;
  utterance.pitch = 1;
  utterance.onend = () => {
    if (currentGen !== voiceGenerationId) window.speechSynthesis.cancel();
  };
  window.speechSynthesis.speak(utterance);
}

function appendBubble(role, text) {
  const div = document.createElement("div");
  div.className = "msg " + role;
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return div;
}

async function sendMessage() {
  stopVoiceInput();
  cancelSpeechQueue();
  const text = promptEl.value.trim();
  if (!text || sendBtn.disabled) return;

  promptEl.value = "";
  appendBubble("user", text);
  const output = appendBubble("assistant", "");
  const mode = document.getElementById("mode").value;
  sendBtn.disabled = true;
  setStatus("Connecting...");

  try {
    const response = await fetch("/api/v1/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: text, sessionId: sessionId || undefined, mode })
    });

    if (!response.ok || !response.body) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `Request failed (${response.status})`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let full = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split("\n\n");
      buffer = events.pop() || "";

      for (const eventText of events) {
        const dataLine = eventText.split("\n").find(line => line.startsWith("data: "));
        if (!dataLine) continue;
        const event = JSON.parse(dataLine.slice(6));

        if (event.sessionId) {
          sessionId = event.sessionId;
          localStorage.setItem("daveease_session_id", sessionId);
        }
        if (event.type === "delta") {
          full += event.content || "";
          output.textContent = full;
          messagesEl.scrollTop = messagesEl.scrollHeight;
        }
        if (event.error) throw new Error(event.error);
      }
    }

    if (mode === "voice" && full) speakVoiceReply(full);
    setStatus("Ready");
  } catch (error) {
    output.textContent = "Error: " + (error.message || "Something went wrong.");
    setStatus("Request failed");
  } finally {
    sendBtn.disabled = false;
    promptEl.focus();
  }
}

document.getElementById("mic-btn").addEventListener("click", () => {
  if (!SpeechRecognitionAPI) {
    alert("Speech recognition is not supported in this browser.");
    return;
  }
  if (isRecording) {
    stopVoiceInput();
    return;
  }

  cancelSpeechQueue();
  recognition = new SpeechRecognitionAPI();
  recognition.lang = navigator.language || "en-US";
  recognition.interimResults = true;
  recognition.continuous = false;
  const baseText = promptEl.value.trim();

  recognition.onstart = () => {
    isRecording = true;
    document.getElementById("mic-btn").textContent = "🔴 Listening...";
    setStatus("Listening...");
  };
  recognition.onresult = (event) => {
    let transcript = "";
    for (let i = 0; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    const clean = transcript.trim();
    promptEl.value = baseText ? `${baseText} ${clean}` : clean;
  };
  recognition.onerror = () => {
    stopVoiceInput();
    setStatus("Microphone error");
  };
  recognition.onend = () => {
    stopVoiceInput();
    setStatus("Ready");
  };
  recognition.start();
});

document.getElementById("stop-voice-btn").addEventListener("click", () => {
  stopVoiceInput();
  cancelSpeechQueue();
  setStatus("Voice stopped");
});

document.getElementById("new-session-btn").addEventListener("click", () => {
  stopVoiceInput();
  cancelSpeechQueue();
  sessionId = "";
  localStorage.removeItem("daveease_session_id");
  messagesEl.replaceChildren();
  setStatus("New session started");
});

document.getElementById("export-btn").addEventListener("click", async () => {
  if (!sessionId) {
    alert("Start a conversation first.");
    return;
  }
  const format = document.getElementById("export-format").value;
  try {
    const response = await fetch(`/api/v1/sessions/${encodeURIComponent(sessionId)}/export?format=${encodeURIComponent(format)}`);
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || "Export failed.");
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `daveease-export.${format}`;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    alert(error.message || "Export failed.");
  }
});

sendBtn.addEventListener("click", sendMessage);
promptEl.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});

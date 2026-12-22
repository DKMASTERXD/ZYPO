const navButtons = document.querySelectorAll(".nav-btn");
const tabPanels = document.querySelectorAll(".tab-panel");

navButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    navButtons.forEach((b) => b.classList.remove("active"));
    tabPanels.forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

function normalizeEndpoint(raw) {
  let value = (raw || "").trim();
  if (!value) return "";

  // Corta cualquier resto de formato Markdown o basura pegada al final
  value = value.split(/[\]\)\s]/)[0];

  const match = value.match(/https?:\/\/zypo-zerver\.onrender\.com(?:\/[^\s\]\)]*)?/i);
  if (match) value = match[0];

  if (!/^https?:\/\//i.test(value)) {
    value = `https://${value.replace(/^\/+/, "")}`;
  }

  value = value.replace(/\/+$/, "");
  if (value === "https://zypo-zerver.onrender.com") {
    value = `${value}/api/zypo`;
  }

  return value;
}

const settingsPanel = document.getElementById("settings-panel");
const endpointInput = document.getElementById("endpoint-input");
const keyInput = document.getElementById("key-input");

const config = {
  endpoint: normalizeEndpoint(sessionStorage.getItem("zypo_endpoint") || ""),
  apiKey: sessionStorage.getItem("zypo_key") || "",
};

endpointInput.value = config.endpoint;
keyInput.value = config.apiKey;

document.getElementById("toggle-settings").addEventListener("click", () => {
  settingsPanel.classList.toggle("hidden");
});

document.getElementById("save-settings").addEventListener("click", () => {
  config.endpoint = normalizeEndpoint(endpointInput.value);
  config.apiKey = keyInput.value.trim();
  endpointInput.value = config.endpoint;
  sessionStorage.setItem("zypo_endpoint", config.endpoint);
  sessionStorage.setItem("zypo_key", config.apiKey);
  settingsPanel.classList.add("hidden");
  addMessage("chat", "bot", `Motor guardado en esta sesión: ${config.endpoint || "vacío"}`);
});

function addMessage(tab, role, text) {
  const container = document.getElementById(`messages-${tab}`);
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

async function sendToZypo({ tab, prompt, mode, imageBase64 = null }) {
  const targetUrl = normalizeEndpoint(config.endpoint);
  if (!targetUrl) {
    const info = imageBase64
      ? "Imagen/fotograma capturado en memoria. Conecta un endpoint en 'Motor IA' para analizarlo."
      : "Aún no hay un endpoint configurado. Abre 'Motor IA' para conectar tu backend o servidor local.";
    addMessage(tab, "bot", info);
    return info;
  }

  try {
    const res = await fetch(targetUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({ mode, prompt, imageBase64 }),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const reply = data.reply || JSON.stringify(data);
    addMessage(tab, "bot", reply);
    return reply;
  } catch (err) {
    const msg = `Error al conectar con ZYPO: ${err.message}`;
    addMessage(tab, "bot", msg);
    return msg;
  }
}

document.getElementById("form-chat").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("input-chat");
  const prompt = input.value.trim();
  if (!prompt) return;
  input.value = "";
  addMessage("chat", "user", prompt);
  await sendToZypo({ tab: "chat", mode: "chat", prompt });
});

const video = document.getElementById("preview");
const canvas = document.getElementById("capture-canvas");
const placeholder = document.getElementById("media-placeholder");
let activeStream = null;

async function startStream(mode) {
  stopStream();
  try {
    activeStream =
      mode === "screen"
        ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
        : await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
    video.srcObject = activeStream;
    placeholder.classList.add("hidden");
  } catch (err) {
    addMessage("vision", "bot", `No se pudo iniciar: ${err.message}`);
  }
}

function stopStream() {
  if (activeStream) {
    activeStream.getTracks().forEach((t) => t.stop());
    activeStream = null;
  }
  video.srcObject = null;
  placeholder.classList.remove("hidden");
}

function captureFrameBase64() {
  if (!activeStream || !video.videoWidth || !video.videoHeight) return null;
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.75);
}

document.getElementById("btn-screen").addEventListener("click", () => startStream("screen"));
document.getElementById("btn-camera").addEventListener("click", () => startStream("camera"));
document.getElementById("btn-stop").addEventListener("click", stopStream);

document.getElementById("form-vision").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("input-vision");
  const prompt = input.value.trim();
  if (!prompt) return;
  input.value = "";
  addMessage("vision", "user", prompt);
  await sendToZypo({ tab: "vision", mode: "vision", prompt, imageBase64: captureFrameBase64() });
});

const voiceStatus = document.getElementById("voice-status");
const autoSpeak = document.getElementById("auto-speak");
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "es-ES";
  recognition.interimResults = false;

  recognition.onstart = () => (voiceStatus.textContent = "Escuchando...");
  recognition.onend = () => (voiceStatus.textContent = "Listo para escuchar");
  recognition.onerror = (e) => (voiceStatus.textContent = `Error de micrófono: ${e.error}`);

  recognition.onresult = async (event) => {
    const transcript = event.results[0][0].transcript;
    addMessage("voice", "user", transcript);
    const reply = await sendToZypo({ tab: "voice", mode: "voice", prompt: transcript });
    if (autoSpeak.checked && "speechSynthesis" in window) {
      const utter = new SpeechSynthesisUtterance(reply);
      utter.lang = "es-ES";
      window.speechSynthesis.speak(utter);
    }
  };
}

document.getElementById("btn-voice-start").addEventListener("click", () => {
  if (!recognition) {
    voiceStatus.textContent = "Tu navegador no soporta reconocimiento de voz.";
    return;
  }
  recognition.start();
});

document.getElementById("btn-voice-stop").addEventListener("click", () => {
  if (recognition) recognition.stop();
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  voiceStatus.textContent = "Voz detenida";
});

document.getElementById("form-research").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("input-research");
  const topic = input.value.trim();
  if (!topic) return;
  input.value = "";
  addMessage("research", "user", topic);
  const prompt = `Investiga de forma detallada, estructurada y con fuentes verificables: ${topic}`;
  await sendToZypo({ tab: "research", mode: "research", prompt });
});

const photoInput = document.getElementById("photo-input");
const photoPreview = document.getElementById("photo-preview");
let uploadedPhotoBase64 = null;

photoInput.addEventListener("change", () => {
  const file = photoInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    uploadedPhotoBase64 = reader.result;
    photoPreview.src = uploadedPhotoBase64;
    photoPreview.classList.remove("hidden");
  };
  reader.readAsDataURL(file);
});

document.getElementById("form-photos").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("input-photos");
  const prompt = input.value.trim();
  if (!prompt) return;
  input.value = "";
  addMessage("photos", "user", prompt);
  await sendToZypo({ tab: "photos", mode: "photos", prompt, imageBase64: uploadedPhotoBase64 });
});

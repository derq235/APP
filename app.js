const runButton = document.getElementById("runPipeline");
const resetButton = document.getElementById("resetResults");
const resultsContainer = document.getElementById("results");
const template = document.getElementById("resultTemplate");
const statusText = document.getElementById("globalStatus");
const summaryList = document.getElementById("summaryList");
const copySummaryButton = document.getElementById("copySummary");

const setStatus = (message) => {
  statusText.textContent = message;
};

const summaryEntries = [];

const renderSummary = () => {
  summaryList.innerHTML = "";
  summaryEntries.forEach((entry) => {
    const item = document.createElement("li");
    item.className = "summary-item";
    item.innerHTML = `
      <strong>${entry.script}</strong>
      <div>Prompt: ${entry.prompt || "Pending"}</div>
      <div>Audio: ${entry.audio || "Pending"}</div>
      <div>Video: ${entry.video || "Pending"}</div>
    `;
    summaryList.appendChild(item);
  });
};

const createCard = (script) => {
  const fragment = template.content.cloneNode(true);
  const card = fragment.querySelector(".result-card");
  const scriptEl = fragment.querySelector(".result-script");
  const promptEl = fragment.querySelector(".result-prompt");
  const ttsEl = fragment.querySelector(".result-tts");
  const videoEl = fragment.querySelector(".result-video");
  const statusPill = fragment.querySelector(".status-pill");

  scriptEl.textContent = script;
  promptEl.textContent = "Pending...";
  ttsEl.textContent = "Pending...";
  videoEl.textContent = "Pending...";

  resultsContainer.appendChild(fragment);

  return {
    card,
    promptEl,
    ttsEl,
    videoEl,
    statusPill,
  };
};

const readSse = async (response, onMessage) => {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let latestPayload;

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    lines.forEach((line) => {
      if (!line.startsWith("data:")) {
        return;
      }
      const data = line.replace("data:", "").trim();
      if (!data || data === "[DONE]") {
        return;
      }
      try {
        latestPayload = JSON.parse(data);
        onMessage?.(latestPayload);
      } catch (error) {
        console.error("Failed to parse SSE payload", error);
      }
    });
  }

  return latestPayload;
};

const buildPrompt = async ({ apiKey, instruction, script }) => {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `${instruction}\n\nScript:\n${script}`,
              },
            ],
          },
        ],
      }),
    }
  );

  if (!response.ok) {
    throw new Error("Gemini request failed");
  }

  const data = await response.json();
  const candidate = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!candidate) {
    throw new Error("Gemini did not return a prompt");
  }

  return candidate.trim();
};

const createTtsTask = async ({ token, baseUrl, script, voiceId, voiceModel, callbackUrl }) => {
  const response = await fetch(`${baseUrl}/labs/task`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input: script,
      voice_id: voiceId,
      model_id: voiceModel,
      call_back_url: callbackUrl || undefined,
    }),
  });

  if (!response.ok) {
    throw new Error("GenAIPro TTS task failed");
  }

  const data = await response.json();
  return data.task_id;
};

const getTtsTask = async ({ token, baseUrl, taskId }) => {
  const response = await fetch(`${baseUrl}/labs/task/${taskId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    throw new Error("Unable to fetch TTS task status");
  }

  return response.json();
};

const waitForTtsCompletion = async ({ token, baseUrl, taskId, onUpdate }) => {
  const maxAttempts = 20;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const data = await getTtsTask({ token, baseUrl, taskId });
    onUpdate?.(data);
    if (data.status === "completed") {
      return data;
    }
    if (data.status === "failed") {
      throw new Error("TTS task failed");
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error("TTS task is still processing. Please check later.");
};

const createVideo = async ({ token, baseUrl, prompt, aspectRatio, numberOfVideos, onUpdate }) => {
  const response = await fetch(`${baseUrl}/veo/text-to-video`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      prompt,
      aspect_ratio: aspectRatio,
      number_of_videos: numberOfVideos,
    }),
  });

  if (!response.ok) {
    throw new Error("GenAIPro video generation failed");
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("text/event-stream")) {
    return readSse(response, onUpdate);
  }

  const payload = await response.json();
  onUpdate?.(payload);
  return payload;
};

const validateInput = () => {
  const baseUrl = document.getElementById("genaiBaseUrl").value.trim();
  const token = document.getElementById("genaiToken").value.trim();
  const geminiKey = document.getElementById("geminiKey").value.trim();
  const voiceId = document.getElementById("voiceId").value.trim();
  const voiceModel = document.getElementById("voiceModel").value;
  const callbackUrl = document.getElementById("callbackUrl").value.trim();
  const aspectRatio = document.getElementById("aspectRatio").value;
  const videoCount = Number.parseInt(document.getElementById("videoCount").value, 10);
  const scripts = document
    .getElementById("scripts")
    .value.split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const instruction = document.getElementById("promptInstruction").value.trim();

  if (!baseUrl || !token || !geminiKey || !voiceId || !scripts.length) {
    throw new Error("Please fill out base URL, token, Gemini key, voice ID, and at least one script.");
  }

  return {
    baseUrl,
    token,
    geminiKey,
    voiceId,
    voiceModel,
    callbackUrl,
    aspectRatio,
    videoCount: Number.isNaN(videoCount) ? 1 : videoCount,
    scripts,
    instruction,
  };
};

const setPillStatus = (pill, label, status) => {
  pill.textContent = label;
  pill.classList.remove("success", "error");
  if (status) {
    pill.classList.add(status);
  }
};

const runPipeline = async () => {
  resultsContainer.innerHTML = "";
  summaryEntries.length = 0;
  renderSummary();

  let config;
  try {
    config = validateInput();
  } catch (error) {
    setStatus(error.message);
    return;
  }

  setStatus("Working through scripts...");

  for (const script of config.scripts) {
    const card = createCard(script);
    const summaryEntry = {
      script,
      prompt: null,
      audio: null,
      video: null,
    };
    summaryEntries.push(summaryEntry);
    renderSummary();
    try {
      setPillStatus(card.statusPill, "Prompting", null);
      const prompt = await buildPrompt({
        apiKey: config.geminiKey,
        instruction: config.instruction,
        script,
      });
      card.promptEl.textContent = prompt;
      summaryEntry.prompt = prompt;
      renderSummary();

      setPillStatus(card.statusPill, "Creating voice", null);
      const taskId = await createTtsTask({
        token: config.token,
        baseUrl: config.baseUrl,
        script,
        voiceId: config.voiceId,
        voiceModel: config.voiceModel,
        callbackUrl: config.callbackUrl,
      });
      card.ttsEl.textContent = `TTS task created: ${taskId} (waiting...)`;

      const ttsResult = await waitForTtsCompletion({
        token: config.token,
        baseUrl: config.baseUrl,
        taskId,
        onUpdate: (data) => {
          card.ttsEl.textContent = `TTS status: ${data.status}`;
        },
      });

      card.ttsEl.textContent = ttsResult.result
        ? `Audio: ${ttsResult.result}`
        : `TTS status: ${ttsResult.status}`;
      summaryEntry.audio = ttsResult.result || `Status: ${ttsResult.status}`;
      renderSummary();

      setPillStatus(card.statusPill, "Generating video", null);
      const videoResponse = await createVideo({
        token: config.token,
        baseUrl: config.baseUrl,
        prompt,
        aspectRatio: config.aspectRatio,
        numberOfVideos: config.videoCount,
        onUpdate: (data) => {
          if (data?.status) {
            card.videoEl.textContent = `Video status: ${data.status}`;
          }
        },
      });

      card.videoEl.textContent = videoResponse.file_url
        ? `Video: ${videoResponse.file_url}`
        : `Video task created: ${videoResponse.id}`;
      summaryEntry.video = videoResponse.file_url || `Task: ${videoResponse.id}`;
      renderSummary();

      setPillStatus(card.statusPill, "Complete", "success");
    } catch (error) {
      setPillStatus(card.statusPill, "Error", "error");
      card.videoEl.textContent = error.message;
      summaryEntry.video = `Error: ${error.message}`;
      renderSummary();
    }
  }

  setStatus("All scripts processed. Check each result card for details.");
};

runButton.addEventListener("click", () => {
  runPipeline();
});

resetButton.addEventListener("click", () => {
  resultsContainer.innerHTML = "";
  summaryEntries.length = 0;
  renderSummary();
  setStatus("Waiting for input.");
});

copySummaryButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(summaryEntries, null, 2));
    setStatus("Summary JSON copied to clipboard.");
  } catch (error) {
    setStatus("Unable to copy summary. Please copy manually.");
  }
});

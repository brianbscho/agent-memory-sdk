const $ = (selector) => document.querySelector(selector);
const conversation = $("#conversation");
const emptyState = $("#empty");
const history = [];
let model;

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

async function request(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Request failed.");
  }
  if (response.status !== 204) return response.json();
}

function postJSON(path, body) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function refreshSources() {
  const data = await request("/api/sources");
  model = data.model;
  $("#mode").textContent = model ? "Answers with " + model : "Local passage search";
  $("#documents").replaceChildren();
  $("#memories").replaceChildren();
  for (const item of data.sources) {
    const list = item.kind === "document" ? $("#documents") : $("#memories");
    list.append(element("li", item.source));
  }
}

const fileInput = $("#files");
const dropZone = $("#drop-zone");
async function upload(files) {
  if (fileInput.disabled || !files.length) return;
  fileInput.disabled = true;
  const failures = [];
  let indexed = 0;
  const status = $("#upload-status");
  try {
    for (const file of files) {
      status.textContent = "Indexing " + file.name + "…";
      try {
        await request("/api/sources?" + new URLSearchParams({ name: file.name }), { method: "POST", body: file });
        indexed++;
      } catch (error) {
        failures.push(file.name + " — " + error.message);
      }
    }
    await refreshSources();
    status.textContent = [indexed + " of " + files.length + " indexed.", ...failures].join("\n");
  } catch (error) {
    status.textContent = error.message;
  } finally {
    fileInput.value = "";
    fileInput.disabled = false;
  }
}
fileInput.onchange = () => upload([...fileInput.files]);
dropZone.ondragover = (event) => { event.preventDefault(); dropZone.classList.add("drag"); };
dropZone.ondragleave = () => dropZone.classList.remove("drag");
dropZone.ondrop = (event) => {
  event.preventDefault();
  dropZone.classList.remove("drag");
  upload([...event.dataTransfer.files]);
};

$("#note-form").onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    await postJSON("/api/memories", Object.fromEntries(new FormData(form)));
    await refreshSources();
    form.reset();
    $("#note-editor").open = false;
    $("#note-status").textContent = "Memory saved.";
  } catch (error) {
    $("#note-status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
};

function message(role, text) {
  const article = element("article", text);
  article.className = role;
  conversation.append(article);
  conversation.scrollTop = conversation.scrollHeight;
  return article;
}

$("#ask-form").onsubmit = async (event) => {
  event.preventDefault();
  const input = event.currentTarget.elements.question;
  const question = input.value.trim();
  if (!question || $("#ask-button").disabled) return;
  emptyState.remove();
  message("user", question);
  const reply = message("assistant", "Searching…");
  input.value = "";
  $("#ask-button").disabled = $("#new-chat").disabled = true;
  try {
    const { answer, evidence } = await postJSON("/api/ask", { question, history: history.slice(-4) });
    reply.textContent = answer;
    evidence.forEach((item, index) => {
      const details = document.createElement("details");
      const location = item.page ? " · p. " + item.page : "";
      const label = item.kind === "memory" ? "Memory · " + item.source : item.source;
      details.append(element("summary", "[" + (index + 1) + "] " + label + location), element("p", item.text));
      details.open = !model && index === 0;
      reply.append(details);
    });
    history.push({ role: "user", content: question }, { role: "assistant", content: answer });
  } catch (error) {
    reply.textContent = error.message;
    input.value = question;
  } finally {
    $("#ask-button").disabled = $("#new-chat").disabled = false;
    input.focus();
  }
};

$("#new-chat").onclick = () => {
  history.length = 0;
  conversation.replaceChildren(emptyState);
  $("#ask-form").elements.question.focus();
};

refreshSources().catch((error) => { $("#upload-status").textContent = error.message; });

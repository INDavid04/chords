const DEFAULT_API_ORIGIN = "http://localhost:3000";

const status_el = document.getElementById("status-el");
const result_el = document.getElementById("result-el");
const key_el = document.getElementById("key-el");
const prog_el = document.getElementById("prog-el");

const loginBtn = document.getElementById("login-btn");
const logoutBtn = document.getElementById("logout-btn");
const userEl = document.getElementById("user-el");

const editProgBtn = document.getElementById("edit-prog-btn");
const editProgForm = document.getElementById("edit-prog-form");
const editKeyInput = document.getElementById("edit-key");
const editProgNameInput = document.getElementById("edit-prog-name");
const editDegreesInput = document.getElementById("edit-degrees");

const toggleSaveSongBtn = document.getElementById("toggle-save-song-btn");
const saveSongForm = document.getElementById("save-song-form");
const saveTitleInput = document.getElementById("save-title");
const saveKeyInput = document.getElementById("save-key");
const saveChordsInput = document.getElementById("save-chords");
const saveLyricsInput = document.getElementById("save-lyrics");
const saveVisibilitySelect = document.getElementById("save-visibility");

const apiOriginInput = document.getElementById("api-origin-input");
const saveApiBtn = document.getElementById("save-api-btn");

let currentVideoId = null;
let currentTabTitle = "";
let currentAnalysis = null;

async function getStorage(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

async function setStorage(obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
}

async function getApiOrigin() {
    const { apiOrigin } = await getStorage(["apiOrigin"]);
    return apiOrigin || DEFAULT_API_ORIGIN;
}

async function getJwt() {
    const { jwt } = await getStorage(["jwt"]);
    return jwt || null;
}

function extractYoutubeId(rawUrl) {
    if (!rawUrl) return null;
    try {
        const u = new URL(rawUrl);
        if (u.hostname === "youtu.be") return u.pathname.slice(1);
        if (u.hostname.endsWith("youtube.com")) {
            if (u.pathname === "/watch") return u.searchParams.get("v");
            if (u.pathname.startsWith("/shorts") || u.pathname.startsWith("/embed")) {
                return u.pathname.split("/")[2];
            }
        }
    } catch {
        return null;
    }
    return null;
}

function showStatus(text) {
    status_el.textContent = text;
    status_el.classList.remove("hidden");
    result_el.classList.add("hidden");
}

function showAnalysis(data) {
    currentAnalysis = data;
    status_el.classList.add("hidden");
    result_el.classList.remove("hidden");
    key_el.textContent = `${data.progressionName || "Progresie"} in ${data.key || "?"}`;
    if (Array.isArray(data.progressionDegrees)) {
        prog_el.textContent = data.progressionDegrees.join(" - ");
    }
    editKeyInput.value = data.key || "";
    editProgNameInput.value = data.progressionName || "";
    editDegreesInput.value = Array.isArray(data.progressionDegrees) ? data.progressionDegrees.join(", ") : "";
    saveKeyInput.value = data.key || "";
    if (!saveTitleInput.value && currentTabTitle) {
        saveTitleInput.value = currentTabTitle.replace(/\s*-\s*YouTube$/i, "").trim();
    }
}

async function getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab || null;
}

async function refreshAuthUi() {
    const jwt = await getJwt();
    const apiOrigin = await getApiOrigin();
    apiOriginInput.value = apiOrigin;

    if (!jwt) {
        loginBtn.classList.remove("hidden");
        userEl.classList.add("hidden");
        logoutBtn.classList.add("hidden");
        showStatus("Autentifică-te cu Google pentru progresii unice per utilizator.");
        return false;
    }

    try {
        const res = await fetch(`${apiOrigin}/api/auth/me`, {
            headers: { Authorization: `Bearer ${jwt}` }
        });
        if (!res.ok) throw new Error("Session expired");
        const { user } = await res.json();
        loginBtn.classList.add("hidden");
        userEl.textContent = user.name || user.email;
        userEl.classList.remove("hidden");
        logoutBtn.classList.remove("hidden");
        return true;
    } catch {
        await setStorage({ jwt: null });
        loginBtn.classList.remove("hidden");
        userEl.classList.add("hidden");
        logoutBtn.classList.add("hidden");
        showStatus("Sesiune expirată. Autentifică-te din nou cu Google.");
        return false;
    }
}

async function handleTab(tab) {
    const isAuthed = await refreshAuthUi();
    if (!isAuthed) return;

    const videoId = extractYoutubeId(tab?.url);
    currentTabTitle = tab?.title || "";

    if (!videoId) {
        currentVideoId = null;
        showStatus("Deschide un videoclip YouTube.");
        return;
    }

    if (videoId === currentVideoId && !result_el.classList.contains("hidden")) {
        return;
    }

    currentVideoId = videoId;
    const apiOrigin = await getApiOrigin();
    const jwt = await getJwt();

    try {
        const cachedRes = await fetch(`${apiOrigin}/api/analyses/${encodeURIComponent(videoId)}`, {
            headers: { Authorization: `Bearer ${jwt}` }
        });

        if (cachedRes.ok) {
            const cachedData = await cachedRes.json();
            if (videoId === currentVideoId) showAnalysis(cachedData);
            return;
        }

        if (videoId === currentVideoId) {
            showStatus("Analyzing audio...");
        }

        const analyzeRes = await fetch(`${apiOrigin}/api/analyses`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${jwt}`
            },
            body: JSON.stringify({
                videoId,
                url: `https://www.youtube.com/watch?v=${videoId}`
            })
        });

        if (!analyzeRes.ok) {
            throw new Error(`Server error (${analyzeRes.status})`);
        }

        const freshData = await analyzeRes.json();
        if (videoId === currentVideoId) showAnalysis(freshData);
    } catch (err) {
        if (videoId === currentVideoId) {
            showStatus(`Eroare: ${err.message}`);
        }
    }
}

loginBtn.addEventListener("click", () => {
    chrome.identity.getAuthToken({ interactive: true }, async (accessToken) => {
        if (chrome.runtime.lastError || !accessToken) {
            showStatus(`Google login eșuat: ${chrome.runtime.lastError?.message || "necunoscut"}`);
            return;
        }
        try {
            const apiOrigin = await getApiOrigin();
            const res = await fetch(`${apiOrigin}/api/auth/google`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ accessToken })
            });
            if (!res.ok) throw new Error("Autentificarea pe server a eșuat.");
            const data = await res.json();
            await setStorage({ jwt: data.token });
            const tab = await getActiveTab();
            await handleTab(tab);
        } catch (err) {
            showStatus(err.message);
        }
    });
});

logoutBtn.addEventListener("click", async () => {
    await setStorage({ jwt: null });
    currentVideoId = null;
    await refreshAuthUi();
});

saveApiBtn.addEventListener("click", async () => {
    const nextUrl = apiOriginInput.value.trim().replace(/\/+$/, "");
    await setStorage({ apiOrigin: nextUrl || DEFAULT_API_ORIGIN });
    const tab = await getActiveTab();
    await handleTab(tab);
});

editProgBtn.addEventListener("click", () => {
    editProgForm.classList.toggle("hidden");
    saveSongForm.classList.add("hidden");
});

toggleSaveSongBtn.addEventListener("click", () => {
    saveSongForm.classList.toggle("hidden");
    editProgForm.classList.add("hidden");
});

editProgForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentVideoId) return;
    const apiOrigin = await getApiOrigin();
    const jwt = await getJwt();
    if (!jwt) return;

    const degrees = editDegreesInput.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

    const res = await fetch(`${apiOrigin}/api/analyses/${encodeURIComponent(currentVideoId)}`, {
        method: "PUT",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${jwt}`
        },
        body: JSON.stringify({
            youtubeUrl: `https://www.youtube.com/watch?v=${currentVideoId}`,
            key: editKeyInput.value.trim(),
            progressionName: editProgNameInput.value.trim(),
            progressionDegrees: degrees
        })
    });
    if (res.ok) {
        const updated = await res.json();
        editProgForm.classList.add("hidden");
        showAnalysis(updated);
    }
});

function parseChordsText(raw) {
    const lines = String(raw || "").split(/\r?\n/);
    const sections = [];
    let current = null;
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (/^[SRBCIO]$/i.test(trimmed)) {
            current = { section: trimmed.toUpperCase(), chords: "" };
            sections.push(current);
        } else {
            if (!current) {
                current = { section: "S", chords: "" };
                sections.push(current);
            }
            current.chords = current.chords ? `${current.chords}\n${trimmed}` : trimmed;
        }
    }
    return sections;
}

saveSongForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const apiOrigin = await getApiOrigin();
    const jwt = await getJwt();
    if (!jwt) return;

    const payload = {
        title: saveTitleInput.value.trim(),
        key: saveKeyInput.value.trim(),
        youtubeUrl: currentVideoId ? `https://www.youtube.com/watch?v=${currentVideoId}` : "",
        sections: parseChordsText(saveChordsInput.value),
        lyrics: saveLyricsInput.value.trim(),
        visibility: saveVisibilitySelect.value
    };

    const res = await fetch(`${apiOrigin}/api/user/songs`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${jwt}`
        },
        body: JSON.stringify(payload)
    });
    if (res.ok) {
        saveSongForm.classList.add("hidden");
        status_el.textContent = payload.visibility === "public"
            ? "Cântare salvată și publicată în Cosmos DB!"
            : "Cântare salvată privat!";
        status_el.classList.remove("hidden");
    }
});

const initialTab = await getActiveTab();
await handleTab(initialTab);

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (!changeInfo.url) return;
    const activeTab = await getActiveTab();
    if (activeTab && activeTab.id === tabId) {
        await handleTab(tab);
    }
});

chrome.tabs.onActivated.addListener(async () => {
    const activeTab = await getActiveTab();
    await handleTab(activeTab);
});

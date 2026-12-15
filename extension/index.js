const API_ORIGIN = "http://localhost:3000";

const status_el = document.getElementById("status-el");
const ext_piano_loader = document.getElementById("ext-piano-loader");
const result_el = document.getElementById("result-el");
const key_el = document.getElementById("key-el");
const prog_el = document.getElementById("prog-el");

let currentVideoId = null;
let authPromise = null;

function getStorage(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function setStorage(obj) {
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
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

function showStatus(text, { loading = false } = {}) {
    status_el.textContent = text;
    status_el.classList.remove("hidden");
    result_el.classList.add("hidden");
    if (ext_piano_loader) {
        ext_piano_loader.classList.toggle("hidden", !loading);
    }
}

function showAnalysis(data) {
    status_el.classList.add("hidden");
    if (ext_piano_loader) {
        ext_piano_loader.classList.add("hidden");
    }
    result_el.classList.remove("hidden");
    key_el.textContent = `${data.progressionName || "Progresie"} in ${data.key || "?"}`;
    if (Array.isArray(data.progressionDegrees)) {
        prog_el.textContent = data.progressionDegrees.join(" - ");
    }
}

async function getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab || null;
}

async function fetchGoogleClientId() {
    const res = await fetch(`${API_ORIGIN}/api/auth/config`);
    if (!res.ok) throw new Error("Nu s-a putut obține configurarea Google.");
    const { googleClientId } = await res.json();
    if (!googleClientId) throw new Error("GOOGLE_CLIENT_ID nu este configurat pe server.");
    return googleClientId;
}

function launchGoogleOAuth(clientId) {
    const redirectUri = chrome.identity.getRedirectURL();
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", clientId);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "token");
    authUrl.searchParams.set("scope", "openid email profile");
    authUrl.searchParams.set("prompt", "select_account");

    return new Promise((resolve, reject) => {
        chrome.identity.launchWebAuthFlow(
            { url: authUrl.toString(), interactive: true },
            (responseUrl) => {
                if (chrome.runtime.lastError || !responseUrl) {
                    return reject(new Error(chrome.runtime.lastError?.message || "Autentificare anulată."));
                }
                const hash = new URL(responseUrl).hash.slice(1);
                const params = new URLSearchParams(hash);
                const accessToken = params.get("access_token");
                if (!accessToken) {
                    return reject(new Error("Lipsește access_token din răspunsul Google."));
                }
                resolve(accessToken);
            }
        );
    });
}

async function ensureAuthenticated(forceRefresh = false) {
    if (authPromise) return authPromise;

    authPromise = (async () => {
        if (!forceRefresh) {
            const { jwt } = await getStorage(["jwt"]);
            if (jwt) return jwt;
        } else {
            await setStorage({ jwt: null });
        }

        showStatus("Conectare cu Google...");
        const clientId = await fetchGoogleClientId();
        const accessToken = await launchGoogleOAuth(clientId);

        const loginRes = await fetch(`${API_ORIGIN}/api/auth/google`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accessToken })
        });
        if (!loginRes.ok) {
            throw new Error("Autentificarea pe server a eșuat.");
        }

        const { token } = await loginRes.json();
        await setStorage({ jwt: token });
        return token;
    })().finally(() => {
        authPromise = null;
    });

    return authPromise;
}

async function fetchWithAuth(url, options = {}) {
    let jwt = await ensureAuthenticated(false);
    const withAuth = (token) => ({
        ...options,
        headers: {
            ...(options.headers || {}),
            Authorization: `Bearer ${token}`,
        },
    });

    let res = await fetch(url, withAuth(jwt));
    if (res.status === 401) {
        jwt = await ensureAuthenticated(true);
        res = await fetch(url, withAuth(jwt));
    }
    return res;
}

async function handleTab(tab) {
    const videoId = extractYoutubeId(tab?.url);
    if (!videoId) {
        currentVideoId = null;
        showStatus("Deschide un videoclip YouTube.");
        return;
    }

    if (videoId === currentVideoId && !result_el.classList.contains("hidden")) {
        return;
    }

    currentVideoId = videoId;

    try {
        const cachedRes = await fetchWithAuth(`${API_ORIGIN}/api/analyses/${encodeURIComponent(videoId)}`);

        if (cachedRes.ok) {
            const cachedData = await cachedRes.json();
            if (videoId === currentVideoId) showAnalysis(cachedData);
            return;
        }

        if (videoId === currentVideoId) {
            showStatus("Analyzing audio...", { loading: true });
        }

        const analyzeRes = await fetchWithAuth(`${API_ORIGIN}/api/analyses`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                videoId,
                url: `https://www.youtube.com/watch?v=${videoId}`
            })
        });

        if (!analyzeRes.ok) {
            let msg = `Server error (${analyzeRes.status})`;
            try {
                const errBody = await analyzeRes.json();
                if (errBody?.details || errBody?.error) {
                    msg = `${msg}: ${errBody.details || errBody.error}`;
                }
            } catch (_) {
                // Ignore non-JSON error responses
            }
            throw new Error(msg);
        }

        const freshData = await analyzeRes.json();
        if (videoId === currentVideoId) showAnalysis(freshData);
    } catch (err) {
        if (videoId === currentVideoId) {
            showStatus(`Eroare: ${err.message}`);
        }
    }
}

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
